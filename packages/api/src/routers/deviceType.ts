import { TRPCError } from '@trpc/server';
import { Prisma } from '@controlai-web/db';
import { z } from 'zod';
import { router, protectedProcedure, systemAdminProcedure } from '../trpc';
import { diffManifest } from '../lib/device-type-diff';
import { emitDeviceTypeChanged } from '../lib/event-bus';
import { writeAudit } from '../lib/audit-writer';

const listInput = z.object({
  category: z.string().optional(),
  tags: z.array(z.string()).optional(),
  search: z.string().optional(),
  skip: z.number().int().min(0).optional(),
  take: z.number().int().min(1).max(100).optional(),
});

let tagsCache: { data: string[]; at: number } | null = null;
const TAG_CACHE_TTL_MS = 30_000;

const breakCache = () => {
  if (tagsCache) tagsCache.at = 0;
};

function toDeviceTypeColumns(manifest: any) {
  const category = String(manifest?.category ?? '').toUpperCase() as 'SENSOR' | 'GATEWAY' | 'BROKER' | 'INGEST' | 'TSDB' | 'MONITORING';
  return {
    id: manifest?.id,
    category,
    displayName: manifest?.displayName ?? '',
    manufacturer: manifest?.manufacturer ?? '',
    model: manifest?.model ?? '',
    tags: Array.isArray(manifest?.tags) ? manifest.tags : [],
  };
}

const mutationInput = z.object({
  id: z.string(),
  manifest: z.any(),
  changeNote: z.string().optional(),
  confirmBreaking: z.boolean().optional(),
});

export const deviceTypeRouter = router({
  list: protectedProcedure.input(listInput).query(async ({ ctx, input }) => {
    return ctx.prisma.deviceType.findMany({
      where: {
        deletedAt: null,
        ...(input.category ? { category: input.category as never } : {}),
        ...(input.search
          ? {
              OR: [
                { id: { contains: input.search, mode: 'insensitive' } },
                { displayName: { contains: input.search, mode: 'insensitive' } },
              ],
            }
          : {}),
        ...(input.tags?.length ? { tags: { hasEvery: input.tags } } : {}),
      },
      skip: input.skip ?? 0,
      take: input.take ?? 50,
      orderBy: { updatedAt: 'desc' },
    });
  }),
  get: protectedProcedure.input(z.object({ id: z.string(), version: z.string().optional() })).query(async ({ ctx, input }) => {
    const version = input.version;
    const row = await ctx.prisma.deviceType.findUnique({ where: { id: input.id } });
    if (!row) throw new TRPCError({ code: 'NOT_FOUND' });
    const useVersion = version ?? row.currentVersion;
    const manifest = await ctx.prisma.deviceTypeVersion.findUnique({ where: { deviceTypeId_version: { deviceTypeId: input.id, version: useVersion } } });
    if (!manifest) throw new TRPCError({ code: 'NOT_FOUND' });
    return manifest;
  }),
  create: systemAdminProcedure.input(z.object({ manifest: z.any(), changeNote: z.string().optional() })).mutation(async ({ ctx, input }) => {
    const actorOrg = await ctx.prisma.organizationMember.findFirst({ where: { userId: ctx.userId }, select: { orgId: true } });
    if (!actorOrg) throw new TRPCError({ code: 'FORBIDDEN' });
    const created = await ctx.prisma.$transaction(async (tx) => {
      const dt = await tx.deviceType.create({ data: { ...toDeviceTypeColumns(input.manifest), source: 'CUSTOM', currentVersion: '1.0', createdByUserId: ctx.userId } });
      await tx.deviceTypeVersion.create({ data: { deviceTypeId: dt.id, version: '1.0', manifest: input.manifest as Prisma.InputJsonValue, isBreaking: false, changeNote: input.changeNote, createdByUserId: ctx.userId } });
      return dt;
    });
    await writeAudit(ctx.prisma, { orgId: actorOrg.orgId, userId: ctx.userId, action: 'device_type_created', targetId: created.id, targetType: 'device_type', metadata: { after: input.manifest } });
    breakCache();
    emitDeviceTypeChanged({ kind: 'device-type-changed', deviceTypeId: created.id, version: '1.0', action: 'created', actorUserId: ctx.userId, timestamp: new Date().toISOString() });
    return created;
  }),
  update: systemAdminProcedure.input(mutationInput).mutation(async ({ ctx, input }) => {
    const current = await ctx.prisma.deviceType.findUnique({ where: { id: input.id } });
    if (!current) throw new TRPCError({ code: 'NOT_FOUND' });
    const actorOrg = await ctx.prisma.organizationMember.findFirst({ where: { userId: ctx.userId }, select: { orgId: true } });
    if (!actorOrg) throw new TRPCError({ code: 'FORBIDDEN' });
    const currentManifest = await ctx.prisma.deviceTypeVersion.findUnique({ where: { deviceTypeId_version: { deviceTypeId: input.id, version: current.currentVersion } } });
    if (!currentManifest) throw new TRPCError({ code: 'NOT_FOUND' });
    const diff = diffManifest(currentManifest.manifest as any, input.manifest, current.currentVersion);
    if (diff.isBreaking && !input.confirmBreaking) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: 'BREAKING_CHANGE_REQUIRES_CONFIRM',
        cause: { code: 'BREAKING_CHANGE_REQUIRES_CONFIRM', breakingIssues: diff.issues },
      });
    }
    const updated = await ctx.prisma.$transaction(async (tx) => {
      await tx.deviceTypeVersion.create({ data: { deviceTypeId: input.id, version: diff.nextVersion, manifest: input.manifest as Prisma.InputJsonValue, isBreaking: diff.isBreaking, changeNote: input.changeNote, createdByUserId: ctx.userId } });
      const cols = toDeviceTypeColumns(input.manifest);
      const { id: _ignoreId, ...colsForUpdate } = cols;
      return tx.deviceType.update({ where: { id: input.id }, data: { ...colsForUpdate, source: 'ADMIN_EDITED', currentVersion: diff.nextVersion } });
    });
    await writeAudit(ctx.prisma, { orgId: actorOrg.orgId, userId: ctx.userId, action: 'device_type_updated', targetId: input.id, targetType: 'device_type', metadata: { before: currentManifest.manifest, after: input.manifest, diff } });
    breakCache();
    emitDeviceTypeChanged({ kind: 'device-type-changed', deviceTypeId: input.id, version: diff.nextVersion, action: 'updated', actorUserId: ctx.userId, timestamp: new Date().toISOString() });
    return updated;
  }),
  delete: systemAdminProcedure.input(z.object({ id: z.string() })).mutation(async ({ ctx, input }) => {
    const actorOrg = await ctx.prisma.organizationMember.findFirst({ where: { userId: ctx.userId }, select: { orgId: true } });
    if (!actorOrg) throw new TRPCError({ code: 'FORBIDDEN' });
    const [deviceCount, nodeConfigs] = await Promise.all([
      ctx.prisma.device.count({ where: { deviceTypeId: input.id } }),
      ctx.prisma.nodeConfig.findMany({ select: { id: true, nodes: true } }),
    ]);
    const nodeRefs = nodeConfigs
      .map((x) => ({
        nodeConfigId: x.id,
        nodeIds: (Array.isArray(x.nodes) ? x.nodes : []).filter((n: any) => n?.data?.deviceTypeId === input.id).map((n: any) => n.id),
      }))
      .filter((x) => x.nodeIds.length > 0);
    if (deviceCount > 0 || nodeRefs.length > 0) {
      throw new TRPCError({ code: 'BAD_REQUEST', message: 'TYPE_IN_USE', cause: { code: 'TYPE_IN_USE', deviceCount, nodeRefs } });
    }
    await ctx.prisma.deviceType.update({ where: { id: input.id }, data: { deletedAt: new Date() } });
    await writeAudit(ctx.prisma, { orgId: actorOrg.orgId, userId: ctx.userId, action: 'device_type_deleted', targetId: input.id, targetType: 'device_type', metadata: {} });
    breakCache();
    emitDeviceTypeChanged({ kind: 'device-type-changed', deviceTypeId: input.id, action: 'deleted', actorUserId: ctx.userId, timestamp: new Date().toISOString() });
    return { ok: true };
  }),
  restoreVersion: systemAdminProcedure.input(z.object({ id: z.string(), version: z.string() })).mutation(async ({ ctx, input }) => {
    const actorOrg = await ctx.prisma.organizationMember.findFirst({ where: { userId: ctx.userId }, select: { orgId: true } });
    if (!actorOrg) throw new TRPCError({ code: 'FORBIDDEN' });
    const current = await ctx.prisma.deviceType.findUnique({ where: { id: input.id } });
    if (!current) throw new TRPCError({ code: 'NOT_FOUND' });
    const from = await ctx.prisma.deviceTypeVersion.findUnique({ where: { deviceTypeId_version: { deviceTypeId: input.id, version: input.version } } });
    if (!from) throw new TRPCError({ code: 'NOT_FOUND' });
    const latest = await ctx.prisma.deviceTypeVersion.findUnique({ where: { deviceTypeId_version: { deviceTypeId: input.id, version: current.currentVersion } } });
    const diff = diffManifest(latest?.manifest as any, from.manifest as any, current.currentVersion);
    await ctx.prisma.$transaction(async (tx) => {
      await tx.deviceTypeVersion.create({ data: { deviceTypeId: input.id, version: diff.nextVersion, manifest: from.manifest as Prisma.InputJsonValue, isBreaking: diff.isBreaking, changeNote: `restored from ${input.version}`, createdByUserId: ctx.userId } });
      await tx.deviceType.update({ where: { id: input.id }, data: { ...(from.manifest as any), source: 'ADMIN_EDITED', currentVersion: diff.nextVersion, deletedAt: null } });
    });
    await writeAudit(ctx.prisma, { orgId: actorOrg.orgId, userId: ctx.userId, action: 'device_type_restored', targetId: input.id, targetType: 'device_type', metadata: { restoredFrom: input.version, restoredTo: diff.nextVersion } });
    breakCache();
    emitDeviceTypeChanged({ kind: 'device-type-changed', deviceTypeId: input.id, version: diff.nextVersion, action: 'restored', actorUserId: ctx.userId, timestamp: new Date().toISOString() });
    return { version: diff.nextVersion };
  }),
  listVersions: protectedProcedure.input(z.object({ id: z.string() })).query(({ ctx, input }) => {
    return ctx.prisma.deviceTypeVersion.findMany({ where: { deviceTypeId: input.id }, orderBy: { createdAt: 'desc' } });
  }),
  diffVersions: protectedProcedure.input(z.object({ id: z.string(), fromVersion: z.string(), toVersion: z.string() })).query(async ({ ctx, input }) => {
    const [from, to] = await Promise.all([
      ctx.prisma.deviceTypeVersion.findUnique({ where: { deviceTypeId_version: { deviceTypeId: input.id, version: input.fromVersion } } }),
      ctx.prisma.deviceTypeVersion.findUnique({ where: { deviceTypeId_version: { deviceTypeId: input.id, version: input.toVersion } } }),
    ]);
    if (!from || !to) throw new TRPCError({ code: 'NOT_FOUND' });
    return diffManifest(from.manifest as any, to.manifest as any, input.fromVersion);
  }),
  allKnownTags: protectedProcedure.query(async ({ ctx }) => {
    if (tagsCache && tagsCache.at > Date.now()) return tagsCache.data;
    const rows = await ctx.prisma.deviceType.findMany({ where: { deletedAt: null }, select: { tags: true } });
    const data = [...new Set(rows.flatMap((x) => x.tags))].sort();
    tagsCache = { data, at: Date.now() + TAG_CACHE_TTL_MS };
    return data;
  }),
  countReferences: protectedProcedure.input(z.object({ id: z.string() })).query(async ({ ctx, input }) => {
    const [deviceCount, nodeConfigs] = await Promise.all([
      ctx.prisma.device.count({ where: { deviceTypeId: input.id } }),
      ctx.prisma.nodeConfig.findMany({ select: { id: true, nodes: true } }),
    ]);
    const nodeRefs = nodeConfigs
      .map((x) => ({
        nodeConfigId: x.id,
        nodeIds: (Array.isArray(x.nodes) ? x.nodes : []).filter((n: any) => n?.data?.deviceTypeId === input.id).map((n: any) => n.id),
      }))
      .filter((x) => x.nodeIds.length > 0);
    return { deviceCount, nodeConfigCount: nodeRefs.length, nodeRefs };
  }),
});

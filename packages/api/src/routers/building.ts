import { TRPCError } from '@trpc/server';
import { z } from 'zod';
import {
  BuildingConfirmUploadInput,
  BuildingReplaceImageInput,
  BuildingRequestUploadInput,
} from '@controlai-web/shared-types';
import {
  buildBuildingObjectKey,
  headObject,
  presignPutObject,
  publicUrlFor,
} from '../lib/storage/s3';
import { orgProcedure, router } from '../trpc';

// Typed repository accessors that work with the Prisma mapping aliases used in
// this codebase (Site model is physically "SiteGroup" via @@map).
type AnyPrisma = Record<string, any>;

function siteRepo(prisma: AnyPrisma) {
  return (prisma['site'] ?? prisma['siteGroup']) as {
    findUnique: (args: any) => Promise<any>;
  };
}

function buildingRepo(prisma: AnyPrisma) {
  return prisma['building'] as {
    findMany: (args: any) => Promise<any[]>;
    findUnique: (args: any) => Promise<any>;
    create: (args: any) => Promise<any>;
    update: (args: any) => Promise<any>;
    delete: (args: any) => Promise<any>;
  };
}

/** Resolve orgId for a building via building→site→project.orgId. */
async function assertBuildingOrg(
  prisma: AnyPrisma,
  buildingId: string,
  callerOrgId: string,
): Promise<any> {
  const repo = buildingRepo(prisma);
  const building = await repo.findUnique({
    where: { id: buildingId },
    include: { site: { include: { project: true } } },
  });
  if (!building || building.site.project.orgId !== callerOrgId) {
    throw new TRPCError({ code: 'FORBIDDEN' });
  }
  return building;
}

export const buildingRouter = router({
  // ─── list ─────────────────────────────────────────────────────────────────
  list: orgProcedure
    .input(z.object({ orgId: z.string().cuid(), siteId: z.string().cuid() }))
    .query(async ({ ctx, input }) => {
      const site = await siteRepo(ctx.prisma as AnyPrisma).findUnique({
        where: { id: input.siteId },
        include: { project: true },
      });
      if (!site || site.project.orgId !== ctx.orgId!) {
        throw new TRPCError({ code: 'FORBIDDEN' });
      }
      return buildingRepo(ctx.prisma as AnyPrisma).findMany({
        where: { siteId: input.siteId },
        include: { floorPlans: true },
        orderBy: { createdAt: 'asc' },
      });
    }),

  // ─── get ──────────────────────────────────────────────────────────────────
  get: orgProcedure
    .input(z.object({ orgId: z.string().cuid(), buildingId: z.string().cuid() }))
    .query(async ({ ctx, input }) => {
      const building = await assertBuildingOrg(
        ctx.prisma as AnyPrisma,
        input.buildingId,
        ctx.orgId!,
      );
      // Re-fetch with floorPlans included
      return buildingRepo(ctx.prisma as AnyPrisma).findUnique({
        where: { id: input.buildingId },
        include: { floorPlans: { orderBy: [{ level: 'asc' }, { createdAt: 'asc' }] } },
      });
    }),

  // ─── create ───────────────────────────────────────────────────────────────
  create: orgProcedure
    .input(
      z.object({
        orgId: z.string().cuid(),
        siteId: z.string().cuid(),
        name: z.string().min(1),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const site = await siteRepo(ctx.prisma as AnyPrisma).findUnique({
        where: { id: input.siteId },
        include: { project: true },
      });
      if (!site || site.project.orgId !== ctx.orgId!) {
        throw new TRPCError({ code: 'FORBIDDEN' });
      }
      return buildingRepo(ctx.prisma as AnyPrisma).create({
        data: { siteId: input.siteId, name: input.name },
      });
    }),

  // ─── update ───────────────────────────────────────────────────────────────
  update: orgProcedure
    .input(
      z.object({
        orgId: z.string().cuid(),
        buildingId: z.string().cuid(),
        name: z.string().min(1).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      await assertBuildingOrg(ctx.prisma as AnyPrisma, input.buildingId, ctx.orgId!);
      return buildingRepo(ctx.prisma as AnyPrisma).update({
        where: { id: input.buildingId },
        data: { name: input.name },
      });
    }),

  // ─── delete ───────────────────────────────────────────────────────────────
  delete: orgProcedure
    .input(z.object({ orgId: z.string().cuid(), buildingId: z.string().cuid() }))
    .mutation(async ({ ctx, input }) => {
      await assertBuildingOrg(ctx.prisma as AnyPrisma, input.buildingId, ctx.orgId!);
      return buildingRepo(ctx.prisma as AnyPrisma).delete({
        where: { id: input.buildingId },
      });
    }),

  // ─── setLocation ──────────────────────────────────────────────────────────
  setLocation: orgProcedure
    .input(
      z
        .object({
          orgId: z.string().cuid(),
          buildingId: z.string().cuid(),
          latitude: z.number().min(-90).max(90).nullable(),
          longitude: z.number().min(-180).max(180).nullable(),
        })
        .superRefine((val, ctx) => {
          const latNull = val.latitude === null;
          const lngNull = val.longitude === null;
          if (latNull !== lngNull) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              message: 'latitude and longitude must both be set or both be null',
              path: latNull ? ['latitude'] : ['longitude'],
            });
          }
        }),
    )
    .mutation(async ({ ctx, input }) => {
      await assertBuildingOrg(ctx.prisma as AnyPrisma, input.buildingId, ctx.orgId!);
      return buildingRepo(ctx.prisma as AnyPrisma).update({
        where: { id: input.buildingId },
        data: { latitude: input.latitude, longitude: input.longitude },
      });
    }),

  // ─── requestUpload ────────────────────────────────────────────────────────
  requestUpload: orgProcedure
    .input(BuildingRequestUploadInput.extend({ orgId: z.string().cuid() }))
    .mutation(async ({ ctx, input }) => {
      const building = await assertBuildingOrg(
        ctx.prisma as AnyPrisma,
        input.buildingId,
        ctx.orgId!,
      );

      if (input.contentType !== 'image/png' && input.contentType !== 'image/jpeg') {
        throw new TRPCError({ code: 'BAD_REQUEST', message: 'unsupported content type' });
      }
      if (input.sizeBytes > 20 * 1024 * 1024) {
        throw new TRPCError({ code: 'BAD_REQUEST', message: 'file too large' });
      }

      const extension = input.contentType === 'image/png' ? 'png' : 'jpg';
      const objectKey = buildBuildingObjectKey({
        orgId: ctx.orgId!,
        buildingId: input.buildingId,
        extension,
      });
      const uploadUrl = await presignPutObject({
        objectKey,
        contentType: input.contentType,
        contentLength: input.sizeBytes,
        expiresIn: 300,
      });

      return { uploadUrl, objectKey, expiresInSeconds: 300 };
    }),

  // ─── confirmUpload ────────────────────────────────────────────────────────
  confirmUpload: orgProcedure
    .input(BuildingConfirmUploadInput.extend({ orgId: z.string().cuid() }))
    .mutation(async ({ ctx, input }) => {
      await assertBuildingOrg(ctx.prisma as AnyPrisma, input.buildingId, ctx.orgId!);

      const expectedPrefix = `uploads/staging/orgs/${ctx.orgId!}/buildings/${input.buildingId}/`;
      if (!input.objectKey.startsWith(expectedPrefix)) {
        throw new TRPCError({ code: 'BAD_REQUEST', message: 'object key building mismatch' });
      }

      const meta = await headObject(input.objectKey);
      if (meta === null) {
        throw new TRPCError({ code: 'NOT_FOUND', message: 'upload not found' });
      }

      const imageUrl = publicUrlFor(input.objectKey);
      return buildingRepo(ctx.prisma as AnyPrisma).update({
        where: { id: input.buildingId },
        data: { imageUrl, imageWidth: input.imageWidth, imageHeight: input.imageHeight },
      });
    }),

  // ─── replaceImage ─────────────────────────────────────────────────────────
  replaceImage: orgProcedure
    .input(BuildingReplaceImageInput.extend({ orgId: z.string().cuid() }))
    .mutation(async ({ ctx, input }) => {
      await assertBuildingOrg(ctx.prisma as AnyPrisma, input.buildingId, ctx.orgId!);

      const expectedPrefix = `uploads/staging/orgs/${ctx.orgId!}/buildings/${input.buildingId}/`;
      if (!input.objectKey.startsWith(expectedPrefix)) {
        throw new TRPCError({ code: 'BAD_REQUEST', message: 'object key building mismatch' });
      }

      const meta = await headObject(input.objectKey);
      if (meta === null) {
        throw new TRPCError({ code: 'NOT_FOUND', message: 'upload not found' });
      }

      const imageUrl = publicUrlFor(input.objectKey);
      return buildingRepo(ctx.prisma as AnyPrisma).update({
        where: { id: input.buildingId },
        data: { imageUrl, imageWidth: input.imageWidth, imageHeight: input.imageHeight },
      });
    }),
});

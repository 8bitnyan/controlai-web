import { IncomingDeviceStatus, type PrismaClient } from '@controlai-web/db';
import { TRPCError } from '@trpc/server';
import { z } from 'zod';
import { firmwareToDeviceTypeId } from '@controlai-web/shared-types';
import { descendantsOfPool } from '../lib/pool-descendants';
import { listUnregisteredDevicesInPool } from '../lib/list-unregistered-devices-in-pool';
import { ownerAdminProcedure, router } from '../trpc';

type PrismaLike = Pick<PrismaClient, 'incomingDevice' | 'device' | '$transaction' | 'broker' | 'auditLog'>;

async function assertSiteInPoolOrThrow(prisma: Pick<PrismaClient, 'broker'>, rootBrokerId: string, siteId: string) {
  const descendantBrokerIds = await descendantsOfPool(rootBrokerId, prisma);
  if (!descendantBrokerIds.includes(siteId)) {
    throw new TRPCError({ code: 'BAD_REQUEST', message: '선택한 현장은 이 브로커 풀에 속하지 않습니다' });
  }
}

export const incomingDeviceRouter = router({
  list: ownerAdminProcedure
    .input(
      z.object({
        orgId: z.string(),
        rootBrokerId: z.string(),
        status: z.array(z.nativeEnum(IncomingDeviceStatus)).optional(),
        take: z.number().int().positive().max(200).optional(),
        skip: z.number().int().nonnegative().optional(),
      }),
    )
    .query(async ({ ctx, input }) => {
      return ctx.prisma.incomingDevice.findMany({
        where: {
          rootBrokerId: input.rootBrokerId,
          status: { in: input.status ?? ['NEW'] },
        },
        orderBy: { lastSeenAt: 'desc' },
        ...(input.take !== undefined ? { take: input.take } : {}),
        ...(input.skip !== undefined ? { skip: input.skip } : {}),
      });
    }),

  listForSiteGroup: ownerAdminProcedure
    .input(
      z.object({
        orgId: z.string(),
        siteGroupId: z.string(),
        status: z.array(z.nativeEnum(IncomingDeviceStatus)).optional(),
        take: z.number().int().positive().max(200).optional(),
        skip: z.number().int().nonnegative().optional(),
      }),
    )
    .query(async ({ ctx, input }) => {
      // A SiteGroup (URL `siteId`) owns one or more Brokers. The mqtt-bridge
      // writes IncomingDevice.rootBrokerId as the pool root Broker.id
      // (resolved via getPoolId/resolveBrokerChain). Pool roots always live
      // in this SiteGroup, so any IncomingDevice whose rootBrokerId is one of
      // this SiteGroup's Broker ids belongs to it.
      const brokers = await ctx.prisma.broker.findMany({
        where: { siteId: input.siteGroupId },
        select: { id: true },
      });
      if (brokers.length === 0) return [];
      const brokerIds = brokers.map((b) => b.id);
      return ctx.prisma.incomingDevice.findMany({
        where: {
          rootBrokerId: { in: brokerIds },
          status: { in: input.status ?? ['NEW'] },
        },
        orderBy: { lastSeenAt: 'desc' },
        ...(input.take !== undefined ? { take: input.take } : {}),
        ...(input.skip !== undefined ? { skip: input.skip } : {}),
      });
    }),

  listLinkCandidates: ownerAdminProcedure
    .input(
      z.object({ orgId: z.string(), rootBrokerId: z.string(), siteId: z.string().optional(), deviceTypeId: z.string().optional() }),
    )
    .query(async ({ ctx, input }) =>
      listUnregisteredDevicesInPool(input.rootBrokerId, { siteId: input.siteId, deviceTypeId: input.deviceTypeId }, ctx.prisma),
    ),

  link: ownerAdminProcedure
    .input(z.object({ orgId: z.string(), incomingId: z.string(), deviceId: z.string() }))
    .mutation(async ({ ctx, input }) => {
      const incoming = await ctx.prisma.incomingDevice.findUnique({ where: { id: input.incomingId } });
      if (!incoming) throw new TRPCError({ code: 'NOT_FOUND', message: 'IncomingDevice not found' });

      const device = await ctx.prisma.device.findUnique({ where: { deviceKey: input.deviceId } });
      if (!device) throw new TRPCError({ code: 'NOT_FOUND', message: 'Device not found' });

      const descendantBrokerIds = await descendantsOfPool(incoming.rootBrokerId, ctx.prisma);
      if (!descendantBrokerIds.includes(device.brokerId ?? '')) {
        throw new TRPCError({ code: 'BAD_REQUEST', message: '다른 브로커 풀의 디바이스에는 연결할 수 없습니다' });
      }

      if (device.registrationState !== 'UNREGISTERED' || device.realUuid !== null) {
        throw new TRPCError({ code: 'BAD_REQUEST', message: '이미 등록된 디바이스에는 연결할 수 없습니다' });
      }

      return ctx.prisma.$transaction(async (tx) => {
        const updatedDevice = await tx.device.update({
          where: { deviceKey: device.deviceKey },
          data: { realUuid: incoming.hwid, registrationState: 'REGISTERED' },
        });

        const updatedIncoming = await tx.incomingDevice.update({
          where: { id: incoming.id },
          data: { status: 'LINKED', linkedDeviceId: updatedDevice.deviceKey },
        });

        return { device: updatedDevice, incomingDevice: updatedIncoming };
      });
    }),

  register: ownerAdminProcedure
    .input(z.object({ orgId: z.string(), incomingId: z.string(), siteId: z.string(), deviceTypeId: z.string(), name: z.string() }))
    .mutation(async ({ ctx, input }) => {
      const incoming = await ctx.prisma.incomingDevice.findUnique({ where: { id: input.incomingId } });
      if (!incoming) throw new TRPCError({ code: 'NOT_FOUND', message: 'IncomingDevice not found' });

      await assertSiteInPoolOrThrow(ctx.prisma, incoming.rootBrokerId, input.siteId);

      return ctx.prisma.$transaction(async (tx) => {
        const createdDevice = await tx.device.create({
          data: {
            siteId: input.siteId,
            brokerId: input.siteId,
            canvasNodeId: `incoming-${incoming.id}`,
            deviceTypeId: input.deviceTypeId,
            shadowUuid: input.name,
            realUuid: incoming.hwid,
            registrationState: 'REGISTERED',
          },
        });

        const updatedIncoming = await tx.incomingDevice.update({
          where: { id: incoming.id },
          data: { status: 'LINKED', linkedDeviceId: createdDevice.deviceKey },
        });

        return { device: createdDevice, incomingDevice: updatedIncoming };
      });
    }),

  dismiss: ownerAdminProcedure
    .input(z.object({ orgId: z.string(), incomingId: z.string() }))
    .mutation(async ({ ctx, input }) =>
      ctx.prisma.incomingDevice.update({ where: { id: input.incomingId }, data: { status: 'DISMISSED' } }),
    ),

  pin: ownerAdminProcedure
    .input(z.object({ orgId: z.string(), incomingId: z.string() }))
    .mutation(async ({ ctx, input }) =>
      ctx.prisma.incomingDevice.update({ where: { id: input.incomingId }, data: { status: 'PINNED' } }),
    ),

  resetForSiteGroup: ownerAdminProcedure
    .input(z.object({ orgId: z.string(), siteGroupId: z.string() }))
    .mutation(async ({ ctx, input }) => {
      // Delete every NEW (discovered, unbound) IncomingDevice row whose
      // rootBrokerId belongs to a Broker under this SiteGroup. LINKED /
      // PINNED / DISMISSED rows are preserved — only the live "discovered"
      // bucket users see in the Device Tree is cleared. The bridge will
      // recreate rows as boards re-announce themselves.
      const brokers = await ctx.prisma.broker.findMany({
        where: { siteId: input.siteGroupId },
        select: { id: true },
      });
      if (brokers.length === 0) return { deleted: 0 };
      const result = await ctx.prisma.incomingDevice.deleteMany({
        where: {
          rootBrokerId: { in: brokers.map((b) => b.id) },
          status: 'NEW',
        },
      });
      return { deleted: result.count };
    }),

  /**
   * List discovered IncomingDevice rows (status NEW) that strictly match the
   * firmware type of the given UNREGISTERED canvas node. Used by the canvas
   * node detail dialog to offer an "Assign device" section.
   */
  listMatchesForNode: ownerAdminProcedure
    .input(z.object({ orgId: z.string(), siteGroupId: z.string(), deviceKey: z.string() }))
    .query(async ({ ctx, input }) => {
      const device = await ctx.prisma.device.findUnique({ where: { deviceKey: input.deviceKey } });
      if (!device) throw new TRPCError({ code: 'NOT_FOUND', message: 'Device not found' });

      if (device.registrationState !== 'UNREGISTERED') return [];

      // Collect all broker IDs under this SiteGroup (same pool scoping as listForSiteGroup)
      const brokers = await ctx.prisma.broker.findMany({
        where: { siteId: input.siteGroupId },
        select: { id: true },
      });
      if (brokers.length === 0) return [];
      const brokerIds = brokers.map((b) => b.id);

      const allNew = await ctx.prisma.incomingDevice.findMany({
        where: {
          rootBrokerId: { in: brokerIds },
          status: 'NEW',
        },
        orderBy: { lastSeenAt: 'desc' },
      });

      // Strict firmware-type match: snippet.type must resolve to device.deviceTypeId
      const matches = allNew.filter((row) => {
        const snippet = row.lastPayloadSnippet as Record<string, unknown> | null | undefined;
        const code = typeof snippet?.type === 'string' ? snippet.type : null;
        return code !== null && firmwareToDeviceTypeId(code) === device.deviceTypeId;
      });

      return matches.map((row) => {
        const snippet = row.lastPayloadSnippet as Record<string, unknown> | null | undefined;
        const firmwareTypeCode = typeof snippet?.type === 'string' ? snippet.type : null;
        return {
          id: row.id,
          hwid: row.hwid,
          firmwareTypeCode,
          lastSeenAt: row.lastSeenAt,
          lastTopic: row.lastTopic,
        };
      });
    }),

  /**
   * Bind a discovered IncomingDevice to an UNREGISTERED canvas node's Device
   * row in a single transaction. Guards enforce: device is UNREGISTERED, incoming
   * is NEW, incoming pool root is in device's site group, firmware types match.
   */
  assignToNode: ownerAdminProcedure
    .input(z.object({ orgId: z.string(), deviceKey: z.string(), incomingId: z.string() }))
    .mutation(async ({ ctx, input }) => {
      const device = await ctx.prisma.device.findUnique({ where: { deviceKey: input.deviceKey } });
      if (!device) throw new TRPCError({ code: 'NOT_FOUND', message: 'Device not found' });

      if (device.registrationState !== 'UNREGISTERED' || device.realUuid !== null) {
        throw new TRPCError({ code: 'BAD_REQUEST', message: '이미 등록된 디바이스에는 연결할 수 없습니다' });
      }

      const incoming = await ctx.prisma.incomingDevice.findUnique({ where: { id: input.incomingId } });
      if (!incoming) throw new TRPCError({ code: 'NOT_FOUND', message: 'IncomingDevice not found' });

      if (incoming.status !== 'NEW') {
        throw new TRPCError({ code: 'BAD_REQUEST', message: '이미 연결된 디바이스는 할당할 수 없습니다' });
      }

      // Pool root must be under the device's site group
      const brokers = await ctx.prisma.broker.findMany({
        where: { siteId: device.siteId },
        select: { id: true },
      });
      const brokerIds = brokers.map((b) => b.id);
      // Check that incoming.rootBrokerId is one of the brokers in the site group,
      // or is a descendant of any of them.
      const poolDescendantIds = await Promise.all(brokerIds.map((id) => descendantsOfPool(id, ctx.prisma)));
      const allPoolIds = new Set(brokerIds.concat(poolDescendantIds.flat()));
      if (!allPoolIds.has(incoming.rootBrokerId)) {
        throw new TRPCError({ code: 'BAD_REQUEST', message: '다른 브로커 풀의 디바이스에는 연결할 수 없습니다' });
      }

      // Strict firmware-type match
      const snippet = incoming.lastPayloadSnippet as Record<string, unknown> | null | undefined;
      const code = typeof snippet?.type === 'string' ? snippet.type : null;
      if (!code || firmwareToDeviceTypeId(code) !== device.deviceTypeId) {
        throw new TRPCError({ code: 'BAD_REQUEST', message: '펌웨어 타입이 일치하지 않아 할당할 수 없습니다' });
      }

      const now = new Date();
      const userId = ctx.session.user.id;

      const result = await ctx.prisma.$transaction(async (tx) => {
        const updatedDevice = await tx.device.update({
          where: { deviceKey: device.deviceKey },
          data: {
            realUuid: incoming.hwid,
            registrationState: 'REGISTERED',
            registeredAt: now,
            registeredByUserId: userId,
          },
        });

        const updatedIncoming = await tx.incomingDevice.update({
          where: { id: incoming.id },
          data: { status: 'LINKED', linkedDeviceId: device.deviceKey },
        });

        return { device: updatedDevice, incomingDevice: updatedIncoming };
      });

      // Audit log (fire-and-forget — failures must not block the mutation response)
      ctx.prisma.auditLog.create({
        data: {
          orgId: input.orgId,
          userId,
          action: 'device.assign-discovered',
          targetId: device.deviceKey,
          targetType: 'device',
          metadata: { incomingId: incoming.id, hwid: incoming.hwid, deviceTypeId: device.deviceTypeId },
        },
      }).catch((err: unknown) => console.error('[assignToNode] audit write failed', err));

      return result;
    }),

  sweep: ownerAdminProcedure
    .input(z.object({ orgId: z.string(), olderThanDays: z.number().int().positive().optional() }))
    .mutation(async ({ ctx, input }) => {
      const cutoff = new Date(Date.now() - (input.olderThanDays ?? 30) * 24 * 60 * 60 * 1000);
      const result = await ctx.prisma.incomingDevice.deleteMany({
        where: { status: { in: ['NEW', 'DISMISSED'] }, lastSeenAt: { lt: cutoff } },
      });
      return { deleted: result.count };
    }),
});

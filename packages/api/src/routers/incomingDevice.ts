import { IncomingDeviceStatus, type PrismaClient } from '@controlai-web/db';
import { TRPCError } from '@trpc/server';
import { z } from 'zod';
import { descendantsOfPool } from '../lib/pool-descendants';
import { listUnregisteredDevicesInPool } from '../lib/list-unregistered-devices-in-pool';
import { ownerAdminProcedure, orgProcedure, router } from '../trpc';
import { listUnclaimedBoards } from './admin';
import { writeAudit } from '../lib/audit-writer';

type PrismaLike = Pick<PrismaClient, 'incomingDevice' | 'device' | '$transaction' | 'broker' | 'controlaiInstance'>;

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

  listClaimCandidates: orgProcedure
    .input(z.object({ orgId: z.string(), siteGroupId: z.string() }))
    .query(async ({ ctx, input }) => {
      // Resolve pool-root broker ids for this siteGroup
      const brokers = await ctx.prisma.broker.findMany({
        where: { siteId: input.siteGroupId },
        select: { id: true },
      });
      const brokerIds = brokers.map((b) => b.id);

      // Org half: NEW IncomingDevice rows seen by this siteGroup's brokers
      const orgRows = brokerIds.length > 0
        ? await ctx.prisma.incomingDevice.findMany({
            where: { rootBrokerId: { in: brokerIds }, status: 'NEW' },
            orderBy: { lastSeenAt: 'desc' },
          })
        : [];

      // Factory half: unclaimed boards from the daemon (already try/catch→[] inside)
      const instance = await ctx.prisma.controlaiInstance.findFirst({
        where: { orgId: input.orgId, legacy: false },
        select: { baseURL: true, bearerTokenEnc: true },
        orderBy: { createdAt: 'asc' },
      });
      const factoryRows = instance ? await listUnclaimedBoards(instance) : [];

      // Build candidate map — prefer org-discovered on hwid collision
      type ClaimCandidate = {
        hwid: string;
        source: 'org-discovered' | 'factory-unclaimed';
        firmwareTypeCode: string | undefined;
        lastSeenAt: Date | string | null;
        lastTopic: string | undefined;
        hasPayload: boolean;
        /** Raw lastPayloadSnippet — present only for org-discovered candidates with a stored payload */
        payload: unknown | null;
      };

      const candidates = new Map<string, ClaimCandidate>();

      for (const row of orgRows) {
        const snippet = row.lastPayloadSnippet as Record<string, unknown> | null;
        candidates.set(row.hwid, {
          hwid: row.hwid,
          source: 'org-discovered',
          firmwareTypeCode: typeof snippet?.type === 'string' ? snippet.type : undefined,
          lastSeenAt: row.lastSeenAt,
          lastTopic: row.lastTopic ?? undefined,
          hasPayload: row.lastPayloadSnippet !== null,
          payload: row.lastPayloadSnippet,
        });
      }

      for (const row of factoryRows) {
        if (!candidates.has(row.realUuid)) {
          candidates.set(row.realUuid, {
            hwid: row.realUuid,
            source: 'factory-unclaimed',
            firmwareTypeCode: undefined,
            lastSeenAt: row.lastSeenAt,
            lastTopic: undefined,
            hasPayload: false,
            payload: null,
          });
        }
      }

      return Array.from(candidates.values());
    }),

  bindCandidateToNode: orgProcedure
    .input(z.object({ orgId: z.string(), siteGroupId: z.string(), deviceKey: z.string(), hwid: z.string() }))
    .mutation(async ({ ctx, input }) => {
      const device = await ctx.prisma.device.findUnique({ where: { deviceKey: input.deviceKey } });
      if (!device) throw new TRPCError({ code: 'NOT_FOUND', message: 'Device not found' });

      if (device.registrationState !== 'UNREGISTERED' || device.realUuid !== null) {
        throw new TRPCError({ code: 'CONFLICT', message: '이미 등록된 디바이스에는 연결할 수 없습니다' });
      }

      // Resolve broker ids for org-scope validation and IncomingDevice lookup
      const brokers = await ctx.prisma.broker.findMany({
        where: { siteId: input.siteGroupId },
        select: { id: true },
      });
      const brokerIds = brokers.map((b) => b.id);

      // Find the matching IncomingDevice within this siteGroup's pool
      const incomingRows = brokerIds.length > 0
        ? await ctx.prisma.incomingDevice.findMany({
            where: { rootBrokerId: { in: brokerIds }, hwid: input.hwid },
          })
        : [];
      const incoming = incomingRows[0] ?? null;

      return ctx.prisma.$transaction(async (tx) => {
        const updatedDevice = await tx.device.update({
          where: { deviceKey: device.deviceKey },
          data: {
            realUuid: input.hwid,
            registrationState: 'REGISTERED',
            registeredAt: new Date(),
            registeredByUserId: ctx.userId,
          },
        });

        if (incoming) {
          await tx.incomingDevice.update({
            where: { id: incoming.id },
            data: { status: 'LINKED', linkedDeviceId: updatedDevice.deviceKey },
          });
        }

        return { device: updatedDevice };
      });
    }),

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

  resetOrphanedBinding: orgProcedure
    .input(z.object({ orgId: z.string(), siteGroupId: z.string(), deviceKey: z.string() }))
    .mutation(async ({ ctx, input }) => {
      const device = await ctx.prisma.device.findUnique({ where: { deviceKey: input.deviceKey } });
      if (!device) throw new TRPCError({ code: 'NOT_FOUND', message: 'Device not found' });

      if (device.registrationState !== 'ORPHANED') {
        throw new TRPCError({ code: 'BAD_REQUEST', message: 'ORPHANED 상태의 디바이스만 초기화할 수 있습니다' });
      }

      const brokers = await ctx.prisma.broker.findMany({
        where: { siteId: input.siteGroupId },
        select: { id: true },
      });
      const brokerIds = brokers.map((b) => b.id);

      const incoming = brokerIds.length > 0
        ? await ctx.prisma.incomingDevice.findFirst({
            where: { linkedDeviceId: input.deviceKey, rootBrokerId: { in: brokerIds } },
          })
        : null;

      await ctx.prisma.$transaction(async (tx) => {
        if (incoming) {
          await tx.incomingDevice.update({
            where: { id: incoming.id },
            data: { status: 'NEW', linkedDeviceId: null },
          });
        }
      });

      return { released: incoming !== null, incomingId: incoming?.id ?? null };
    }),

  unbindNode: orgProcedure
    .input(z.object({ orgId: z.string(), siteGroupId: z.string(), deviceKey: z.string() }))
    .mutation(async ({ ctx, input }) => {
      const device = await ctx.prisma.device.findUnique({ where: { deviceKey: input.deviceKey } });
      if (!device) throw new TRPCError({ code: 'NOT_FOUND', message: 'Device not found' });

      if (device.registrationState !== 'REGISTERED') {
        throw new TRPCError({ code: 'BAD_REQUEST', message: 'REGISTERED 상태의 디바이스만 등록 해제할 수 있습니다' });
      }

      const priorRealUuid = device.realUuid;

      // Resolve broker ids for the site group's pool
      const brokers = await ctx.prisma.broker.findMany({
        where: { siteId: input.siteGroupId },
        select: { id: true },
      });
      const brokerIds = brokers.map((b) => b.id);

      // Find the LINKED IncomingDevice within this siteGroup's pool
      const incoming = brokerIds.length > 0
        ? await ctx.prisma.incomingDevice.findFirst({
            where: { linkedDeviceId: input.deviceKey, rootBrokerId: { in: brokerIds }, status: 'LINKED' },
          })
        : null;

      const updatedDevice = await ctx.prisma.$transaction(async (tx) => {
        const updated = await tx.device.update({
          where: { deviceKey: input.deviceKey },
          data: {
            realUuid: null,
            registrationState: 'UNREGISTERED',
            registeredAt: null,
            registeredByUserId: null,
            simulationDesired: true,
          },
        });

        if (incoming) {
          await tx.incomingDevice.update({
            where: { id: incoming.id },
            data: { status: 'NEW', linkedDeviceId: null },
          });
        }

        return updated;
      });

      void writeAudit(ctx.prisma, {
        orgId: input.orgId,
        userId: ctx.userId,
        action: 'device.unregister',
        targetId: input.deviceKey,
        targetType: 'Device',
        metadata: {
          priorRealUuid,
          deviceKey: input.deviceKey,
          releasedIncomingId: incoming?.id ?? null,
        },
      });

      return {
        device: updatedDevice,
        released: incoming !== null,
        incomingId: incoming?.id ?? null,
      };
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

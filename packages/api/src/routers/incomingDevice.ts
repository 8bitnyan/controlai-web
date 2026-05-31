import { IncomingDeviceStatus, type PrismaClient } from '@controlai-web/db';
import { TRPCError } from '@trpc/server';
import { z } from 'zod';
import { descendantsOfPool } from '../lib/pool-descendants';
import { listUnregisteredDevicesInPool } from '../lib/list-unregistered-devices-in-pool';
import { ownerAdminProcedure, router } from '../trpc';

type PrismaLike = Pick<PrismaClient, 'incomingDevice' | 'device' | '$transaction'> & Pick<PrismaClient, 'broker'>;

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

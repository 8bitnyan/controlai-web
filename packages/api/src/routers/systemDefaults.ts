import { BrokerKind, IngestDirection, RetentionPeriod, ThroughputTier } from '@controlai-web/shared-types';
import { TRPCError } from '@trpc/server';
import { z } from 'zod';
import { bootstrapSystemRootBroker } from '../lib/bootstrap-system-root-broker';
import { resolveBrokerChain } from '../lib/resolve-broker-chain';
import { protectedProcedure, router } from '../trpc';

const ADMIN_ONLY_MESSAGE = '이 기능은 관리자 조직만 접근할 수 있습니다.';

async function requireSystemAdminOrg(ctx: any) {
  const activeOrg = await ctx.prisma.organization.findFirst({
    where: {
      members: { some: { userId: ctx.userId } },
    },
    select: { id: true, isSystemAdmin: true },
    orderBy: { createdAt: 'asc' },
  });

  if (!activeOrg?.isSystemAdmin) {
    throw new TRPCError({ code: 'FORBIDDEN', message: ADMIN_ONLY_MESSAGE });
  }

  return activeOrg;
}

export const systemDefaultsRouter = router({
  get: protectedProcedure.query(async ({ ctx }) => {
    const root = await ctx.prisma.broker.findFirst({ where: { isSystemRoot: true }, select: { id: true } });
    if (!root) {
      return {
        brokerKind: 'MOSQUITTO',
        ingestDirection: 'BI',
        throughputTier: 'MID',
        retentionPeriod: 'D1',
        name: 'System Root Broker',
        endpointURL: null,
        mqttCert: null,
        mqttKey: null,
        tlsServername: null,
        controlaiTenantId: null,
        controlaiSiteId: null,
      };
    }

    const [resolved, broker] = await Promise.all([
      resolveBrokerChain(root.id, ctx.prisma),
      ctx.prisma.broker.findUnique({
        where: { id: root.id },
        select: {
          brokerKind: true,
          ingestDirection: true,
          throughputTier: true,
          retentionPeriod: true,
          name: true,
          mqttCert: true,
          mqttKey: true,
          tlsServername: true,
          controlaiTenantId: true,
          controlaiSiteId: true,
        },
      }),
    ]);

    if (!broker) throw new TRPCError({ code: 'NOT_FOUND' });

    return {
      brokerKind: resolved?.brokerKind ?? broker.brokerKind,
      ingestDirection: resolved?.ingestDirection ?? broker.ingestDirection,
      throughputTier: resolved?.throughputTier ?? broker.throughputTier,
      retentionPeriod: resolved?.retentionPeriod ?? broker.retentionPeriod,
      name: broker.name,
      endpointURL: resolved?.endpoint ?? null,
      mqttCert: broker.mqttCert,
      mqttKey: broker.mqttKey,
      tlsServername: broker.tlsServername,
      controlaiTenantId: broker.controlaiTenantId,
      controlaiSiteId: broker.controlaiSiteId,
    };
  }),

  update: protectedProcedure
    .input(
      z.object({
        brokerKind: z.nativeEnum(BrokerKind),
        ingestDirection: z.nativeEnum(IngestDirection),
        throughputTier: z.nativeEnum(ThroughputTier),
        retentionPeriod: z.nativeEnum(RetentionPeriod),
        name: z.string().min(1),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      await requireSystemAdminOrg(ctx);

      const root = await ctx.prisma.broker.findFirst({ where: { isSystemRoot: true }, select: { id: true } });
      if (!root) throw new TRPCError({ code: 'NOT_FOUND' });

      const updated = await ctx.prisma.broker.update({
        where: { id: root.id },
        data: {
          brokerKind: input.brokerKind,
          ingestDirection: input.ingestDirection,
          throughputTier: input.throughputTier,
          retentionPeriod: input.retentionPeriod,
          name: input.name,
        },
        select: {
          id: true,
          name: true,
          brokerKind: true,
          ingestDirection: true,
          throughputTier: true,
          retentionPeriod: true,
        },
      });
      return updated;
    }),

  bootstrap: protectedProcedure.mutation(async ({ ctx }) => {
    const activeOrg = await requireSystemAdminOrg(ctx);
    return bootstrapSystemRootBroker(ctx.prisma, activeOrg.id);
  }),
});

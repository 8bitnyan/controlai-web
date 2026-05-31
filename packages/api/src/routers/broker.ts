import { TRPCError } from '@trpc/server';
import { z } from 'zod';
import { router, orgProcedure, ownerAdminProcedure } from '../trpc';
import { writeAudit } from '../lib/audit-writer';
import {
  ListSitesSchema,
  CreateBrokerSchema,
  UpdateBrokerSchema,
  DeleteBrokerSchema,
} from '@controlai-web/shared-types';
import { getPoolId } from '../lib/get-pool-id';
import { resolveBrokerChain } from '../lib/resolve-broker-chain';
import { resolveSiteBrokers } from '../lib/resolve-site-brokers';

export const brokerRouter = router({
  list: orgProcedure
    .input(ListSitesSchema)
    .query(async ({ ctx, input }) => {
      const siteId = input.siteGroupId;
      const siteGroup = await ctx.prisma.site.findUnique({
        where: { id: input.siteGroupId },
        include: { project: true },
      });
      if (!siteGroup || siteGroup.project.orgId !== ctx.orgId!) {
        throw new TRPCError({ code: 'FORBIDDEN' });
      }

      const ownBrokerCount = await ctx.prisma.broker.count({ where: { siteId } });
      const resolvedBrokers = await resolveSiteBrokers(siteId, ctx.prisma);
      const inherited = Boolean(siteGroup.parentSiteId && ownBrokerCount === 0 && resolvedBrokers.length > 0);

      return resolvedBrokers.map((broker) => ({ ...broker, inherited }));
    }),

  get: orgProcedure
    .input(z.object({ brokerId: z.string() }))
    .query(async ({ ctx, input }) => {
      const broker = await ctx.prisma.broker.findUnique({
        where: { id: input.brokerId },
        include: { site: { include: { project: true } } },
      });
      if (!broker || broker.site.project.orgId !== ctx.orgId!) {
        throw new TRPCError({ code: 'FORBIDDEN' });
      }

      const resolved = await resolveBrokerChain(input.brokerId, ctx.prisma);
      if (!resolved) {
        throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR' });
      }
      return resolved;
    }),

  getPoolId: orgProcedure
    .input(z.object({ orgId: z.string(), brokerId: z.string() }))
    .query(async ({ ctx, input }) => await getPoolId(input.brokerId, ctx.prisma)),

  bind: ownerAdminProcedure
    .input(z.object({ siteId: z.string().cuid(), canvasNodeId: z.string().min(1) }))
    .mutation(async ({ ctx, input }) => {
      const site = await ctx.prisma.broker.findUnique({
        where: { id: input.siteId },
        include: { site: { include: { project: true } } },
      });
      if (!site || site.site.project.orgId !== ctx.orgId!) {
        throw new TRPCError({ code: 'FORBIDDEN' });
      }

      return ctx.prisma.broker.update({
        where: { id: input.siteId },
        data: { canvasNodeId: input.canvasNodeId },
      });
    }),

  unbind: ownerAdminProcedure
    .input(z.object({ siteId: z.string().cuid() }))
    .mutation(async ({ ctx, input }) => {
      const site = await ctx.prisma.broker.findUnique({
        where: { id: input.siteId },
        include: { site: { include: { project: true } } },
      });
      if (!site || site.site.project.orgId !== ctx.orgId!) {
        throw new TRPCError({ code: 'FORBIDDEN' });
      }

      return ctx.prisma.broker.update({
        where: { id: input.siteId },
        data: { canvasNodeId: null },
      });
    }),

  create: ownerAdminProcedure
    .input(CreateBrokerSchema.extend({ parentBrokerId: z.string().nullable().optional(), isDefault: z.boolean().optional() }))
    .mutation(async ({ ctx, input }) => {
      const siteId = input.siteGroupId;
      const siteGroup = await ctx.prisma.site.findUnique({
        where: { id: input.siteGroupId },
        include: { project: true },
      });
      if (!siteGroup || siteGroup.project.orgId !== ctx.orgId!) {
        throw new TRPCError({ code: 'FORBIDDEN' });
      }

      const callerOrg = await ctx.prisma.organization.findUnique({
        where: { id: ctx.orgId! },
        select: { isSystemAdmin: true },
      });

      let parentBrokerId = input.parentBrokerId;
      if (callerOrg && !callerOrg.isSystemAdmin && parentBrokerId == null) {
        const root = await ctx.prisma.broker.findFirst({ where: { isSystemRoot: true } });
        if (!root) {
          throw new TRPCError({
            code: 'PRECONDITION_FAILED',
            message:
              'Admin daemon not configured. Set DEFAULT_DAEMON_BASE_URL and DEFAULT_DAEMON_BEARER_TOKEN environment variables and restart the server.',
          });
        }
        parentBrokerId = root.id;
      }

      const site = await ctx.prisma.broker.create({
        data: {
          siteId,
          name: input.name,
          parentBrokerId,
          isDefault: input.isDefault ?? false,
          brokerKind: input.brokerKind ?? null,
          ingestDirection: input.ingestDirection ?? null,
          throughputTier: input.throughputTier ?? null,
          retentionPeriod: input.retentionPeriod ?? null,
          // controlaiTenantId and controlaiSiteId are null — populated by Apply
        },
      });

      void writeAudit(ctx.prisma, {
        orgId: siteGroup.project.orgId,
        userId: ctx.userId,
        action: 'site.create',
        targetId: site.id,
        targetType: 'Site',
        metadata: { name: input.name },
      });

      return site;
    }),

  update: ownerAdminProcedure
    .input(UpdateBrokerSchema.extend({ parentBrokerId: z.string().nullable().optional() }))
    .mutation(async ({ ctx, input }) => {
      const site = await ctx.prisma.broker.findUnique({
        where: { id: input.siteId },
        include: { site: { include: { project: true } } },
      });
      if (!site || site.site.project.orgId !== ctx.orgId!) {
        throw new TRPCError({ code: 'FORBIDDEN' });
      }

      if (input.parentBrokerId !== undefined) {
        if (input.parentBrokerId === input.siteId) {
          throw new TRPCError({ code: 'BAD_REQUEST', message: '순환 참조는 허용되지 않습니다' });
        }
        let depth = 0;
        let cursor = input.parentBrokerId;
        while (cursor) {
          const parent = await ctx.prisma.broker.findUnique({
            where: { id: cursor },
            select: { id: true, parentBrokerId: true },
          });
          if (!parent) break;
          if (parent.id === input.siteId) {
            throw new TRPCError({ code: 'BAD_REQUEST', message: '순환 참조는 허용되지 않습니다' });
          }
          depth += 1;
          if (depth >= 2) {
            throw new TRPCError({ code: 'BAD_REQUEST', message: '계층 깊이 제한을 초과했습니다' });
          }
          cursor = parent.parentBrokerId;
        }
      }

      try {
        return await ctx.prisma.broker.update({
          where: { id: input.siteId },
          data: {
            name: input.name,
            brokerKind: input.brokerKind,
            ingestDirection: input.ingestDirection,
            throughputTier: input.throughputTier,
            retentionPeriod: input.retentionPeriod,
            parentBrokerId: input.parentBrokerId,
          },
        });
      } catch {
        throw new TRPCError({ code: 'BAD_REQUEST', message: '계층 깊이 제한을 초과했습니다' });
      }
    }),

  fork: ownerAdminProcedure
    .input(z.object({ brokerId: z.string(), orgId: z.string() }))
    .mutation(async ({ ctx, input }): Promise<{ broker: { id: string; parentBrokerId: string | null }; requiresApply: boolean }> => {
      const broker = await ctx.prisma.broker.findUnique({
        where: { id: input.brokerId },
        include: { site: { include: { project: true } } },
      });
      if (!broker || broker.site.project.orgId !== ctx.orgId! || input.orgId !== ctx.orgId) {
        throw new TRPCError({ code: 'FORBIDDEN' });
      }
      if (broker.isSystemRoot || broker.parentBrokerId === null) {
        throw new TRPCError({ code: 'FORBIDDEN' });
      }

      return ctx.prisma.$transaction(async (tx) => {
        const resolved = await resolveBrokerChain(input.brokerId, tx as never);
        if (!resolved) {
          throw new TRPCError({ code: 'NOT_FOUND' });
        }
        if (!resolved.mqttCert || !resolved.mqttKey || !resolved.tlsServername || !resolved.controlaiTenantId || !resolved.controlaiSiteId) {
          throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR' });
        }

        // TODO: trigger Apply pipeline to provision a new daemon-side identity for the forked broker
        const updatedBroker = await tx.broker.update({
          where: { id: input.brokerId },
          data: {
            mqttCert: resolved.mqttCert,
            mqttKey: resolved.mqttKey,
            tlsServername: resolved.tlsServername,
            controlaiTenantId: resolved.controlaiTenantId,
            controlaiSiteId: resolved.controlaiSiteId,
            parentBrokerId: null,
          },
        });

        return { broker: { id: updatedBroker.id, parentBrokerId: updatedBroker.parentBrokerId }, requiresApply: true };
      });
    }),

  delete: ownerAdminProcedure
    .input(DeleteBrokerSchema)
    .mutation(async ({ ctx, input }) => {
      const site = await ctx.prisma.broker.findUnique({
        where: { id: input.siteId },
        include: { site: { include: { project: true } } },
      });
      if (!site || site.site.project.orgId !== ctx.orgId!) {
        throw new TRPCError({ code: 'FORBIDDEN' });
      }
      if (site.isSystemRoot) {
        throw new TRPCError({ code: 'FORBIDDEN' });
      }

      if (site.controlaiTenantId) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message:
            'Site is provisioned — delete via Apply or manually decommission the daemon tenant first',
        });
      }

      await ctx.prisma.broker.delete({ where: { id: input.siteId } });

      void writeAudit(ctx.prisma, {
        orgId: site.site.project.orgId,
        userId: ctx.userId,
        action: 'site.delete',
        targetId: site.id,
        targetType: 'Site',
      });

      return { success: true };
    }),
});

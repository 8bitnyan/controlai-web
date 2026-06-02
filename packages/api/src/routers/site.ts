import { TRPCError } from '@trpc/server';
import { router, orgProcedure, ownerAdminProcedure } from '../trpc';
import { writeAudit } from '../lib/audit-writer';
import {
  ListProjectSitesSchema,
  CreateProjectSiteSchema,
  UpdateProjectSiteSchema,
  DeleteProjectSiteSchema,
} from '@controlai-web/shared-types';

export const siteRouter = router({
  list: orgProcedure
    .input(ListProjectSitesSchema)
    .query(async ({ ctx, input }) => {
      const project = await ctx.prisma.project.findFirst({
        where: { id: input.projectId, orgId: input.orgId },
      });
      if (!project) {
        throw new TRPCError({ code: 'FORBIDDEN' });
      }

      const sites = await ctx.prisma.site.findMany({
        where: { projectId: input.projectId, project: { orgId: input.orgId } },
        orderBy: { createdAt: 'asc' },
      });

      return sites.map((site) => ({ ...site, siteGroupId: site.id }));
    }),

  create: ownerAdminProcedure
    .input(CreateProjectSiteSchema)
    .mutation(async ({ ctx, input }) => {
      const site = await ctx.prisma.$transaction(async (tx) => {
        const project = await tx.project.findFirst({
          where: { id: input.projectId, orgId: input.orgId },
        });
        if (!project) {
          throw new TRPCError({ code: 'FORBIDDEN' });
        }

        if (input.parentSiteId) {
          const parentSite = await tx.site.findUnique({ where: { id: input.parentSiteId } });
          if (!parentSite || parentSite.projectId !== input.projectId) {
            throw new TRPCError({ code: 'BAD_REQUEST' });
          }
        }

        const newSite = await tx.site.create({
          data: {
            projectId: input.projectId,
            parentSiteId: input.parentSiteId ?? null,
            name: input.name,
            latitude: input.latitude ?? null,
            longitude: input.longitude ?? null,
            address: input.address ?? null,
          },
        });

        if (!input.parentSiteId) {
          const rootBroker = await tx.broker.findFirst({ where: { isSystemRoot: true } });
          if (rootBroker) {
            await tx.broker.create({
              data: {
                siteId: newSite.id,
                parentBrokerId: rootBroker.id,
                isDefault: true,
                isSystemRoot: false,
                name: '기본 브로커',
                brokerKind: rootBroker.brokerKind,
                ingestDirection: rootBroker.ingestDirection,
                throughputTier: rootBroker.throughputTier,
                retentionPeriod: rootBroker.retentionPeriod,
              },
            });
          } else {
            console.warn('[site.create] system root broker not found; skipping auto-broker creation', {
              siteId: newSite.id,
            });
          }
        }

        return newSite;
      });

      void writeAudit(ctx.prisma, {
        orgId: ctx.orgId!,
        userId: ctx.userId,
        action: 'siteGroup.create',
        targetId: site.id,
        targetType: 'SiteGroup',
        metadata: { name: input.name },
      });

      return { ...site, siteGroupId: site.id };
    }),

  update: ownerAdminProcedure
    .input(UpdateProjectSiteSchema)
    .mutation(async ({ ctx, input }) => {
      const { siteGroupId: id, name, parentSiteId, latitude, longitude, address } = input;

      const site = await ctx.prisma.site.findUnique({
        where: { id },
        include: { project: true },
      });
      if (!site || site.project.orgId !== ctx.orgId!) {
        throw new TRPCError({ code: 'FORBIDDEN' });
      }

      if (parentSiteId !== undefined) {
        if (parentSiteId === id) {
          throw new TRPCError({ code: 'BAD_REQUEST', message: '순환 참조는 허용되지 않습니다' });
        }

        let currentParentId = parentSiteId;
        let depth = currentParentId ? 1 : 0;

        while (currentParentId) {
          const parent = await ctx.prisma.site.findUnique({ where: { id: currentParentId } });
          if (!parent || parent.projectId !== site.projectId) {
            throw new TRPCError({ code: 'BAD_REQUEST' });
          }
          if (parent.id === id) {
            throw new TRPCError({ code: 'BAD_REQUEST', message: '순환 참조는 허용되지 않습니다' });
          }
          depth += 1;
          currentParentId = parent.parentSiteId;
        }

        if (depth >= 3) {
          throw new TRPCError({ code: 'BAD_REQUEST', message: '계층 깊이 제한을 초과했습니다' });
        }
      }

      try {
        const geoData = {
          ...(latitude !== undefined ? { latitude } : {}),
          ...(longitude !== undefined ? { longitude } : {}),
          ...(address !== undefined ? { address } : {}),
        };

        const updated = await ctx.prisma.site.update({
          where: { id },
          data: {
            name,
            ...(parentSiteId !== undefined ? { parentSiteId } : {}),
            ...geoData,
          },
        });

        return { ...updated, siteGroupId: updated.id };
      } catch (error) {
        if (error instanceof Error) {
          const message = error.message;
          if (message.includes('순환 참조는 허용되지 않습니다') || message.includes('계층 깊이 제한을 초과했습니다')) {
            throw new TRPCError({ code: 'BAD_REQUEST', message });
          }
        }

        const prismaError = error as { code?: string; message?: string };
        if (prismaError.code === 'P2010' && prismaError.message) {
          throw new TRPCError({ code: 'BAD_REQUEST', message: prismaError.message });
        }

        throw error;
      }
    }),

  delete: ownerAdminProcedure
    .input(DeleteProjectSiteSchema)
    .mutation(async ({ ctx, input }) => {
      const { siteGroupId: id } = input;

      const site = await ctx.prisma.site.findUnique({
        where: { id },
        include: { project: true },
      });
      if (!site || site.project.orgId !== ctx.orgId!) {
        throw new TRPCError({ code: 'FORBIDDEN' });
      }

      await ctx.prisma.site.delete({ where: { id } });

      void writeAudit(ctx.prisma, {
        orgId: site.project.orgId,
        userId: ctx.userId,
        action: 'siteGroup.delete',
        targetId: site.id,
        targetType: 'SiteGroup',
      });

      return { success: true };
    }),
});

import { TRPCError } from '@trpc/server';
import { router, orgProcedure, ownerAdminProcedure } from '../trpc';
import { writeAudit } from '../lib/audit-writer';
import { resolveInstanceForOrg } from '../lib/resolve-instance-for-org';
import {
  ListProjectsSchema,
  CreateProjectSchema,
  UpdateProjectSchema,
  DeleteProjectSchema,
} from '@controlai-web/shared-types';

export const projectRouter = router({
  list: orgProcedure
    .input(ListProjectsSchema)
    .query(async ({ ctx, input }) => {
      return ctx.prisma.project.findMany({
        where: { orgId: input.orgId },
        include: {
          instance: {
            select: { id: true, name: true, status: true },
          },
          _count: { select: { sites: true } },
        },
        orderBy: { createdAt: 'desc' },
      });
    }),

  create: ownerAdminProcedure
    .input(CreateProjectSchema.extend({ instanceId: CreateProjectSchema.shape.instanceId.optional() }))
    .mutation(async ({ ctx, input }) => {
      let instanceId = input.instanceId;
      if (!instanceId) {
        const resolved = await resolveInstanceForOrg(input.orgId, ctx.prisma);
        if (!resolved) {
          throw new TRPCError({
            code: 'PRECONDITION_FAILED',
            message:
              'Admin daemon not configured. Set DEFAULT_DAEMON_BASE_URL and DEFAULT_DAEMON_BEARER_TOKEN environment variables and restart the server.',
          });
        }
        instanceId = resolved.id;
      }

      const instance = await ctx.prisma.controlaiInstance.findUnique({
        where: { id: instanceId },
        include: { org: { select: { id: true, isSystemAdmin: true } } },
      });
      if (!instance) {
        throw new TRPCError({ code: 'NOT_FOUND', message: 'Instance not found' });
      }
      if (instance.orgId !== input.orgId && instance.org?.isSystemAdmin !== true) {
        throw new TRPCError({
          code: 'FORBIDDEN',
          message: 'Instance does not belong to this organization',
        });
      }

      if (input.parentProjectId) {
        const parent = await ctx.prisma.project.findFirst({
          where: { id: input.parentProjectId, orgId: input.orgId },
          select: { id: true, parentProjectId: true },
        });
        if (!parent) {
          throw new TRPCError({ code: 'BAD_REQUEST', message: '상위 프로젝트를 찾을 수 없습니다' });
        }

        let depth = 1;
        let cursor = parent.parentProjectId;
        while (cursor) {
          depth += 1;
          const next: { parentProjectId: string | null } | null = await ctx.prisma.project.findUnique({
            where: { id: cursor },
            select: { parentProjectId: true },
          });
          cursor = next?.parentProjectId ?? null;
        }
        if (depth >= 3) {
          throw new TRPCError({ code: 'BAD_REQUEST', message: '계층 깊이 제한을 초과했습니다' });
        }
      }

      const project = await ctx.prisma.project.create({
        data: {
          orgId: input.orgId,
          instanceId,
          parentProjectId: input.parentProjectId ?? null,
          name: input.name,
        },
      });

      void writeAudit(ctx.prisma, {
        orgId: input.orgId,
        userId: ctx.userId,
        action: 'project.create',
        targetId: project.id,
        targetType: 'Project',
        metadata: { name: input.name },
      });

      return project;
    }),

  update: ownerAdminProcedure
    .input(UpdateProjectSchema)
    .mutation(async ({ ctx, input }) => {
      // Verify project belongs to caller's org
      const project = await ctx.prisma.project.findFirst({
        where: { id: input.projectId, orgId: ctx.orgId! },
      });
      if (!project) {
        throw new TRPCError({ code: 'NOT_FOUND' });
      }

      if (input.parentProjectId !== undefined) {
        if (input.parentProjectId === input.projectId) {
          throw new TRPCError({ code: 'BAD_REQUEST', message: '순환 참조는 허용되지 않습니다' });
        }

        if (input.parentProjectId) {
          const parent = await ctx.prisma.project.findFirst({
            where: { id: input.parentProjectId, orgId: ctx.orgId! },
            select: { id: true, parentProjectId: true },
          });
          if (!parent) {
            throw new TRPCError({ code: 'BAD_REQUEST', message: '상위 프로젝트를 찾을 수 없습니다' });
          }

          let depth = 1;
          let cursor: string | null = parent.id;
          while (cursor) {
            if (cursor === input.projectId) {
              throw new TRPCError({ code: 'BAD_REQUEST', message: '순환 참조는 허용되지 않습니다' });
            }
            const next: { parentProjectId: string | null } | null = await ctx.prisma.project.findUnique({
              where: { id: cursor },
              select: { parentProjectId: true },
            });
            cursor = next?.parentProjectId ?? null;
            if (cursor) {
              depth += 1;
            }
          }
          if (depth >= 3) {
            throw new TRPCError({ code: 'BAD_REQUEST', message: '계층 깊이 제한을 초과했습니다' });
          }
        }
      }

      let updated;
      try {
        updated = await ctx.prisma.project.update({
          where: { id: input.projectId },
          data: {
            name: input.name,
            ...(input.parentProjectId !== undefined ? { parentProjectId: input.parentProjectId } : {}),
          },
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : '';
        if (message.includes('순환 참조는 허용되지 않습니다')) {
          throw new TRPCError({ code: 'BAD_REQUEST', message: '순환 참조는 허용되지 않습니다' });
        }
        if (message.includes('계층 깊이 제한을 초과했습니다')) {
          throw new TRPCError({ code: 'BAD_REQUEST', message: '계층 깊이 제한을 초과했습니다' });
        }
        throw error;
      }

      void writeAudit(ctx.prisma, {
        orgId: project.orgId,
        userId: ctx.userId,
        action: 'project.update',
        targetId: project.id,
        targetType: 'Project',
      });

      return updated;
    }),

  delete: ownerAdminProcedure
    .input(DeleteProjectSchema)
    .mutation(async ({ ctx, input }) => {
      const project = await ctx.prisma.project.findFirst({
        where: { id: input.projectId, orgId: ctx.orgId! },
      });
      if (!project) {
        throw new TRPCError({ code: 'NOT_FOUND' });
      }

      await ctx.prisma.project.delete({ where: { id: input.projectId } });

      void writeAudit(ctx.prisma, {
        orgId: project.orgId,
        userId: ctx.userId,
        action: 'project.delete',
        targetId: project.id,
        targetType: 'Project',
      });

      return { success: true };
    }),
});

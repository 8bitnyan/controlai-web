import { TRPCError } from '@trpc/server';
import { z } from 'zod';
import type { Prisma } from '@controlai-web/db';
import { orgProcedure, router } from '../trpc';

async function assertProjectOrgAccess(ctx: any, projectId: string) {
  const project = await ctx.prisma.project.findUnique({
    where: { id: projectId },
    select: { id: true, orgId: true },
  });

  if (!project || project.orgId !== ctx.orgId) {
    throw new TRPCError({ code: 'FORBIDDEN' });
  }
}

export const projectDashboardRouter = router({
  get: orgProcedure
    .input(z.object({ orgId: z.string().cuid(), projectId: z.string().cuid() }))
    .query(async ({ ctx, input }) => {
      await assertProjectOrgAccess(ctx, input.projectId);

      const dashboard = await ctx.prisma.projectDashboard.findUnique({
        where: { projectId: input.projectId },
      });

      if (!dashboard) {
        return {
          projectId: input.projectId,
          layout: [],
        };
      }

      return dashboard;
    }),

  upsert: orgProcedure
    .input(
      z.object({
        orgId: z.string().cuid(),
        projectId: z.string().cuid(),
        layout: z.unknown(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      await assertProjectOrgAccess(ctx, input.projectId);

      return ctx.prisma.projectDashboard.upsert({
        where: { projectId: input.projectId },
        create: {
          projectId: input.projectId,
          layout: input.layout as Prisma.InputJsonValue,
        },
        update: {
          layout: input.layout as Prisma.InputJsonValue,
          updatedAt: new Date(),
        },
      });
    }),
});

import { TRPCError } from '@trpc/server';
import { z } from 'zod';
import { orgProcedure, router } from '../trpc';

const FloorPlanKindSchema = z.enum(['PLAN', 'SECTION', 'ELEVATION', 'OTHER']);

const floorPlanCreateInput = z.object({
  orgId: z.string().cuid(),
  siteId: z.string().cuid(),
  name: z.string().min(1),
  kind: FloorPlanKindSchema.optional(),
  imageUrl: z.string().url().optional(),
  imageWidth: z.number().int().positive().optional(),
  imageHeight: z.number().int().positive().optional(),
  realWorldUnit: z.string().min(1).optional(),
  realWorldScale: z.number().positive().optional(),
});

const floorPlanUpdateInput = z.object({
  orgId: z.string().cuid(),
  floorPlanId: z.string().cuid(),
  name: z.string().min(1).optional(),
  kind: FloorPlanKindSchema.optional(),
  imageUrl: z.string().url().optional(),
  imageWidth: z.number().int().positive().optional(),
  imageHeight: z.number().int().positive().optional(),
  realWorldUnit: z.string().min(1).optional(),
  realWorldScale: z.number().positive().optional(),
});

export const floorPlanRouter = router({
  list: orgProcedure
    .input(z.object({ orgId: z.string().cuid(), siteId: z.string().cuid() }))
    .query(async ({ ctx, input }) => {
      const siteRepo = ((ctx.prisma as unknown as { site?: { findUnique: Function }; siteGroup?: { findUnique: Function } }).site ??
        (ctx.prisma as unknown as { siteGroup?: { findUnique: Function } }).siteGroup);
      const floorPlanRepo = (ctx.prisma as unknown as { floorPlan: { findMany: Function } }).floorPlan;

      const site = await siteRepo?.findUnique({
        where: { id: input.siteId },
        include: { project: true },
      });
      if (!site || site.project.orgId !== ctx.orgId!) {
        throw new TRPCError({ code: 'FORBIDDEN' });
      }

      return floorPlanRepo.findMany({
        where: { siteId: input.siteId },
        orderBy: { createdAt: 'asc' },
      });
    }),

  create: orgProcedure
    .input(floorPlanCreateInput)
    .mutation(async ({ ctx, input }) => {
      const siteRepo = ((ctx.prisma as unknown as { site?: { findUnique: Function }; siteGroup?: { findUnique: Function } }).site ??
        (ctx.prisma as unknown as { siteGroup?: { findUnique: Function } }).siteGroup);
      const floorPlanRepo = (ctx.prisma as unknown as { floorPlan: { create: Function } }).floorPlan;

      const site = await siteRepo?.findUnique({
        where: { id: input.siteId },
        include: { project: true },
      });
      if (!site || site.project.orgId !== ctx.orgId!) {
        throw new TRPCError({ code: 'FORBIDDEN' });
      }

      return floorPlanRepo.create({
        data: {
          siteId: input.siteId,
          name: input.name,
          kind: input.kind,
          imageUrl: input.imageUrl,
          imageWidth: input.imageWidth,
          imageHeight: input.imageHeight,
          realWorldUnit: input.realWorldUnit,
          realWorldScale: input.realWorldScale,
        },
      });
    }),

  update: orgProcedure
    .input(floorPlanUpdateInput)
    .mutation(async ({ ctx, input }) => {
      const floorPlanRepo = (ctx.prisma as unknown as { floorPlan: { findUnique: Function; update: Function } }).floorPlan;

      const floorPlan = await floorPlanRepo.findUnique({
        where: { id: input.floorPlanId },
        include: { site: { include: { project: true } } },
      });
      if (!floorPlan || floorPlan.site.project.orgId !== ctx.orgId!) {
        throw new TRPCError({ code: 'FORBIDDEN' });
      }

      const { floorPlanId, orgId: _orgId, ...data } = input;
      return floorPlanRepo.update({
        where: { id: floorPlanId },
        data,
      });
    }),

  delete: orgProcedure
    .input(z.object({ orgId: z.string().cuid(), floorPlanId: z.string().cuid() }))
    .mutation(async ({ ctx, input }) => {
      const floorPlanRepo = (ctx.prisma as unknown as { floorPlan: { findUnique: Function; delete: Function } }).floorPlan;

      const floorPlan = await floorPlanRepo.findUnique({
        where: { id: input.floorPlanId },
        include: { site: { include: { project: true } } },
      });
      if (!floorPlan || floorPlan.site.project.orgId !== ctx.orgId!) {
        throw new TRPCError({ code: 'FORBIDDEN' });
      }

      return floorPlanRepo.delete({
        where: { id: input.floorPlanId },
      });
    }),
});

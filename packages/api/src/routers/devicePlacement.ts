import { TRPCError } from '@trpc/server';
import { z } from 'zod';
import { router, orgProcedure } from '../trpc';

const ListByFloorPlanInput = z.object({
  orgId: z.string().cuid(),
  floorPlanId: z.string().cuid(),
});

const ListByDeviceInput = z.object({
  orgId: z.string().cuid(),
  deviceKey: z.string().min(1),
});

const UpsertInput = z.object({
  orgId: z.string().cuid(),
  floorPlanId: z.string().cuid(),
  deviceKey: z.string().min(1),
  x: z.number(),
  y: z.number(),
  rotation: z.number().optional(),
  layer: z.number().int().optional(),
  notes: z.string().nullable().optional(),
});

const DeleteInput = z.object({
  orgId: z.string().cuid(),
  placementId: z.string().cuid().optional(),
  floorPlanId: z.string().cuid().optional(),
  deviceKey: z.string().min(1).optional(),
}).refine(
  (d) => d.placementId !== undefined || (d.floorPlanId !== undefined && d.deviceKey !== undefined),
  { message: 'Provide placementId, or both floorPlanId and deviceKey' },
);

async function assertFloorPlanInOrg(ctx: { prisma: any; orgId: string | null }, floorPlanId: string) {
  const floorPlan = await ctx.prisma.floorPlan.findFirst({
    where: { id: floorPlanId, site: { project: { orgId: ctx.orgId! } } },
    select: { id: true },
  });
  if (!floorPlan) throw new TRPCError({ code: 'FORBIDDEN' });
}

export const devicePlacementRouter = router({
  listByFloorPlan: orgProcedure.input(ListByFloorPlanInput).query(async ({ ctx, input }) => {
    await assertFloorPlanInOrg(ctx, input.floorPlanId);

    return ctx.prisma.devicePlacement.findMany({
      where: { floorPlanId: input.floorPlanId },
      orderBy: { createdAt: 'asc' },
    });
  }),

  listByDevice: orgProcedure.input(ListByDeviceInput).query(async ({ ctx, input }) => {
    return ctx.prisma.devicePlacement.findMany({
      where: {
        deviceKey: input.deviceKey,
        floorPlan: { site: { project: { orgId: ctx.orgId! } } },
      },
      orderBy: { createdAt: 'asc' },
    });
  }),

  upsert: orgProcedure.input(UpsertInput).mutation(async ({ ctx, input }) => {
    await assertFloorPlanInOrg(ctx, input.floorPlanId);

    return ctx.prisma.devicePlacement.upsert({
      where: {
        floorPlanId_deviceKey: {
          floorPlanId: input.floorPlanId,
          deviceKey: input.deviceKey,
        },
      },
      update: {
        x: input.x,
        y: input.y,
        ...(input.rotation !== undefined ? { rotation: input.rotation } : {}),
        ...(input.layer !== undefined ? { layer: input.layer } : {}),
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
      },
      create: {
        floorPlanId: input.floorPlanId,
        deviceKey: input.deviceKey,
        x: input.x,
        y: input.y,
        rotation: input.rotation ?? 0,
        layer: input.layer ?? 0,
        notes: input.notes ?? null,
      },
    });
  }),

  delete: orgProcedure.input(DeleteInput).mutation(async ({ ctx, input }) => {
    if (input.placementId) {
      // Delete by primary key
      const placement = await ctx.prisma.devicePlacement.findFirst({
        where: { id: input.placementId, floorPlan: { site: { project: { orgId: ctx.orgId! } } } },
        select: { id: true },
      });
      if (!placement) throw new TRPCError({ code: 'FORBIDDEN' });

      await ctx.prisma.devicePlacement.delete({ where: { id: input.placementId } });
    } else {
      // Delete by (floorPlanId, deviceKey) — used by the floor-plan editor Delete-key handler
      const floorPlanId = input.floorPlanId!;
      const deviceKey = input.deviceKey!;

      await assertFloorPlanInOrg(ctx, floorPlanId);

      await ctx.prisma.devicePlacement.deleteMany({
        where: { floorPlanId, deviceKey },
      });
    }
    return { success: true };
  }),
});

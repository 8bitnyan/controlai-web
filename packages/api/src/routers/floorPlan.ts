import { TRPCError } from '@trpc/server';
import { z } from 'zod';
import { orgProcedure, router } from '../trpc';
import {
  generatePresignedUploadUrl,
  headObject,
  getPublicUrl,
  FLOOR_PLAN_MAX_BYTES,
} from '../lib/storage/s3';
import { validateObjectKeyPrefix } from '@controlai-web/shared-types';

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

/** Verify that the site belongs to the caller's org. Returns the site. */
async function assertSiteInOrg(ctx: { prisma: any; orgId: string | null }, siteId: string) {
  const siteRepo = ((ctx.prisma as any).site ?? (ctx.prisma as any).siteGroup);
  const site = await siteRepo.findUnique({
    where: { id: siteId },
    include: { project: true },
  });
  if (!site || site.project.orgId !== ctx.orgId!) {
    throw new TRPCError({ code: 'FORBIDDEN' });
  }
  return site as { id: string; project: { orgId: string } };
}

export const floorPlanRouter = router({
  list: orgProcedure
    .input(z.object({ orgId: z.string().cuid(), siteId: z.string().cuid() }))
    .query(async ({ ctx, input }) => {
      await assertSiteInOrg(ctx, input.siteId);
      const floorPlanRepo = (ctx.prisma as any).floorPlan;
      return floorPlanRepo.findMany({
        where: { siteId: input.siteId },
        include: { _count: { select: { placements: true } } },
        orderBy: { createdAt: 'asc' },
      });
    }),

  get: orgProcedure
    .input(z.object({ orgId: z.string().cuid(), floorPlanId: z.string().cuid() }))
    .query(async ({ ctx, input }) => {
      const floorPlanRepo = (ctx.prisma as any).floorPlan;
      const floorPlan = await floorPlanRepo.findUnique({
        where: { id: input.floorPlanId },
        include: { site: { include: { project: true } } },
      });
      if (!floorPlan || floorPlan.site.project.orgId !== ctx.orgId!) {
        throw new TRPCError({ code: 'FORBIDDEN' });
      }
      return floorPlan;
    }),

  create: orgProcedure
    .input(floorPlanCreateInput)
    .mutation(async ({ ctx, input }) => {
      await assertSiteInOrg(ctx, input.siteId);
      const floorPlanRepo = (ctx.prisma as any).floorPlan;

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
      const floorPlanRepo = (ctx.prisma as any).floorPlan;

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
      const floorPlanRepo = (ctx.prisma as any).floorPlan;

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

  // ── Presigned-URL upload flow ─────────────────────────────────────────────

  /**
   * Step 1: request a presigned PUT URL for uploading a floor plan image directly to S3.
   * The browser should PUT the file bytes to `uploadUrl`, then call confirmUpload.
   */
  requestUpload: orgProcedure
    .input(
      z.object({
        orgId: z.string().cuid(),
        siteId: z.string().cuid(),
        contentType: z.enum(['image/png', 'image/jpeg']),
        sizeBytes: z.number().int().positive(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      // Validate content type and file size
      if (input.sizeBytes > FLOOR_PLAN_MAX_BYTES) {
        throw new TRPCError({ code: 'BAD_REQUEST', message: 'file too large' });
      }

      // Verify org access to site
      await assertSiteInOrg(ctx, input.siteId);

      // Generate presigned PUT URL
      const result = await generatePresignedUploadUrl({
        orgId: ctx.orgId!,
        siteId: input.siteId,
        contentType: input.contentType,
      });

      return result;
    }),

  /**
   * Step 2: confirm the upload completed and create the FloorPlan row.
   * Verifies the objectKey prefix and HEAD-checks S3 before persisting.
   */
  confirmUpload: orgProcedure
    .input(
      z.object({
        orgId: z.string().cuid(),
        siteId: z.string().cuid(),
        name: z.string().min(1).max(256),
        kind: FloorPlanKindSchema.optional(),
        objectKey: z.string().min(1),
        imageWidth: z.number().int().positive(),
        imageHeight: z.number().int().positive(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      // Verify site access
      await assertSiteInOrg(ctx, input.siteId);

      // Verify objectKey prefix matches this org + site (security gate)
      const keyMatchesOrg = validateObjectKeyPrefix(input.objectKey, ctx.orgId!, input.siteId);
      if (!keyMatchesOrg) {
        throw new TRPCError({ code: 'BAD_REQUEST', message: 'object key site mismatch' });
      }

      // HEAD-check that the upload actually landed in S3
      const exists = await headObject(input.objectKey);
      if (!exists) {
        throw new TRPCError({ code: 'NOT_FOUND', message: 'upload not found' });
      }

      const imageUrl = getPublicUrl(input.objectKey);
      const floorPlanRepo = (ctx.prisma as any).floorPlan;

      return floorPlanRepo.create({
        data: {
          siteId: input.siteId,
          name: input.name,
          kind: input.kind ?? 'PLAN',
          imageUrl,
          imageWidth: input.imageWidth,
          imageHeight: input.imageHeight,
        },
      });
    }),
});

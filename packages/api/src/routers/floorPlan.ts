import { TRPCError } from '@trpc/server';
import { z } from 'zod';
import {
  FloorPlanConfirmUploadInput,
  FloorPlanReplaceImageInput,
  FloorPlanRequestUploadInput,
} from '@controlai-web/shared-types';
import {
  buildFloorPlanObjectKey,
  headObject,
  presignPutObject,
  publicUrlFor,
} from '../lib/storage/s3';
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
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
  buildingId: z.string().cuid().optional(),
  level: z.number().int().optional(),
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
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
});

export const floorPlanRouter = router({
  list: orgProcedure
    .input(
      z.object({
        orgId: z.string().cuid(),
        siteId: z.string().cuid(),
        buildingId: z.string().cuid().optional(),
      }),
    )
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

      const where: Record<string, unknown> = { siteId: input.siteId };
      if (input.buildingId !== undefined) {
        where['buildingId'] = input.buildingId;
      }

      return floorPlanRepo.findMany({
        where,
        orderBy: { createdAt: 'asc' },
      });
    }),

  create: orgProcedure
    .input(floorPlanCreateInput)
    .mutation(async ({ ctx, input }) => {
      const siteRepo = ((ctx.prisma as unknown as { site?: { findUnique: Function }; siteGroup?: { findUnique: Function } }).site ??
        (ctx.prisma as unknown as { siteGroup?: { findUnique: Function } }).siteGroup);
      const floorPlanRepo = (ctx.prisma as unknown as { floorPlan: { create: Function } }).floorPlan;
      const buildingRepoRef = (ctx.prisma as unknown as { building?: { findUnique: Function } }).building;

      const site = await siteRepo?.findUnique({
        where: { id: input.siteId },
        include: { project: true },
      });
      if (!site || site.project.orgId !== ctx.orgId!) {
        throw new TRPCError({ code: 'FORBIDDEN' });
      }

      // Validate buildingId belongs to caller's org
      if (input.buildingId) {
        const building = await buildingRepoRef?.findUnique({
          where: { id: input.buildingId },
          include: { site: { include: { project: true } } },
        });
        if (!building || building.site.project.orgId !== ctx.orgId!) {
          throw new TRPCError({ code: 'FORBIDDEN' });
        }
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
          latitude: input.latitude,
          longitude: input.longitude,
          buildingId: input.buildingId ?? null,
          level: input.level ?? null,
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

  setLocation: orgProcedure
    .input(
      z
        .object({
          orgId: z.string().cuid(),
          floorPlanId: z.string().cuid(),
          latitude: z.number().min(-90).max(90).nullable(),
          longitude: z.number().min(-180).max(180).nullable(),
        })
        .superRefine((val, ctx) => {
          const latNull = val.latitude === null;
          const lngNull = val.longitude === null;
          if (latNull !== lngNull) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              message: 'latitude and longitude must both be set or both be null',
              path: latNull ? ['latitude'] : ['longitude'],
            });
          }
        }),
    )
    .mutation(async ({ ctx, input }) => {
      const floorPlanRepo = (ctx.prisma as unknown as { floorPlan: { findUnique: Function; update: Function } }).floorPlan;

      const floorPlan = await floorPlanRepo.findUnique({
        where: { id: input.floorPlanId },
        include: { site: { include: { project: true } } },
      });
      if (!floorPlan || floorPlan.site.project.orgId !== ctx.orgId!) {
        throw new TRPCError({ code: 'FORBIDDEN' });
      }

      return floorPlanRepo.update({
        where: { id: input.floorPlanId },
        data: { latitude: input.latitude, longitude: input.longitude },
      });
    }),

  setBuildingPin: orgProcedure
    .input(
      z
        .object({
          orgId: z.string().cuid(),
          floorPlanId: z.string().cuid(),
          pinX: z.number().min(0).max(100).nullable(),
          pinY: z.number().min(0).max(100).nullable(),
        })
        .superRefine((val, ctx) => {
          const xNull = val.pinX === null;
          const yNull = val.pinY === null;
          if (xNull !== yNull) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              message: 'pinX and pinY must both be set or both be null',
              path: xNull ? ['pinX'] : ['pinY'],
            });
          }
        }),
    )
    .mutation(async ({ ctx, input }) => {
      const floorPlanRepo = (ctx.prisma as unknown as { floorPlan: { findUnique: Function; update: Function } }).floorPlan;

      const floorPlan = await floorPlanRepo.findUnique({
        where: { id: input.floorPlanId },
        include: { site: { include: { project: true } } },
      });
      if (!floorPlan || floorPlan.site.project.orgId !== ctx.orgId!) {
        throw new TRPCError({ code: 'FORBIDDEN' });
      }

      return floorPlanRepo.update({
        where: { id: input.floorPlanId },
        data: { pinX: input.pinX, pinY: input.pinY },
      });
    }),

  requestUpload: orgProcedure
    .input(FloorPlanRequestUploadInput.extend({ orgId: z.string().cuid() }))
    .mutation(async ({ ctx, input }) => {
      const siteRepo = ((ctx.prisma as unknown as { site?: { findUnique: Function }; siteGroup?: { findUnique: Function } }).site ??
        (ctx.prisma as unknown as { siteGroup?: { findUnique: Function } }).siteGroup);

      const site = await siteRepo?.findUnique({
        where: { id: input.siteId },
        include: { project: true },
      });
      if (!site || site.project.orgId !== ctx.orgId!) {
        throw new TRPCError({ code: 'FORBIDDEN' });
      }

      if (input.contentType !== 'image/png' && input.contentType !== 'image/jpeg') {
        throw new TRPCError({ code: 'BAD_REQUEST', message: 'unsupported content type' });
      }
      if (input.sizeBytes > 20 * 1024 * 1024) {
        throw new TRPCError({ code: 'BAD_REQUEST', message: 'file too large' });
      }

      const extension = input.contentType === 'image/png' ? 'png' : 'jpg';
      const objectKey = buildFloorPlanObjectKey({ orgId: ctx.orgId!, siteId: input.siteId, extension });
      const uploadUrl = await presignPutObject({
        objectKey,
        contentType: input.contentType,
        contentLength: input.sizeBytes,
        expiresIn: 300,
      });

      return { uploadUrl, objectKey, expiresInSeconds: 300 };
    }),

  confirmUpload: orgProcedure
    .input(FloorPlanConfirmUploadInput.extend({ orgId: z.string().cuid() }))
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

      const expectedPrefix = `uploads/staging/orgs/${ctx.orgId!}/sites/${input.siteId}/`;
      if (!input.objectKey.startsWith(expectedPrefix)) {
        throw new TRPCError({ code: 'BAD_REQUEST', message: 'object key site mismatch' });
      }

      const meta = await headObject(input.objectKey);
      if (meta === null) {
        throw new TRPCError({ code: 'NOT_FOUND', message: 'upload not found' });
      }

      const imageUrl = publicUrlFor(input.objectKey);

      // Validate buildingId belongs to caller's org (if provided)
      if (input.buildingId) {
        const buildingRepo = (ctx.prisma as unknown as { building?: { findUnique: Function } }).building;
        const building = await buildingRepo?.findUnique({
          where: { id: input.buildingId },
          include: { site: { include: { project: true } } },
        });
        if (!building || building.site.project.orgId !== ctx.orgId!) {
          throw new TRPCError({ code: 'FORBIDDEN' });
        }
      }

      return floorPlanRepo.create({
        data: {
          siteId: input.siteId,
          name: input.name,
          kind: input.kind,
          imageUrl,
          imageWidth: input.imageWidth,
          imageHeight: input.imageHeight,
          buildingId: input.buildingId ?? null,
          level: input.level ?? null,
        },
      });
    }),

  replaceImage: orgProcedure
    .input(FloorPlanReplaceImageInput.extend({ orgId: z.string().cuid() }))
    .mutation(async ({ ctx, input }) => {
      const floorPlanRepo = (ctx.prisma as unknown as { floorPlan: { findUnique: Function; update: Function } }).floorPlan;

      const floorPlan = await floorPlanRepo.findUnique({
        where: { id: input.floorPlanId },
        include: { site: { include: { project: true } } },
      });
      if (!floorPlan || floorPlan.site.project.orgId !== ctx.orgId!) {
        throw new TRPCError({ code: 'FORBIDDEN' });
      }

      const expectedPrefix = `uploads/staging/orgs/${ctx.orgId!}/sites/${floorPlan.siteId}/`;
      if (!input.objectKey.startsWith(expectedPrefix)) {
        throw new TRPCError({ code: 'BAD_REQUEST', message: 'object key site mismatch' });
      }

      const meta = await headObject(input.objectKey);
      if (meta === null) {
        throw new TRPCError({ code: 'NOT_FOUND', message: 'upload not found' });
      }

      const imageUrl = publicUrlFor(input.objectKey);

      return floorPlanRepo.update({
        where: { id: input.floorPlanId },
        data: { imageUrl, imageWidth: input.imageWidth, imageHeight: input.imageHeight },
      });
    }),
});

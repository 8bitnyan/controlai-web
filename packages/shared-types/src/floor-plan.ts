import { z } from 'zod';

// ─── View Mode ────────────────────────────────────────────────────────────────

export const FLOOR_PLAN_VIEW_MODES = ['simple', 'detailed'] as const;

export type FloorPlanViewMode = (typeof FLOOR_PLAN_VIEW_MODES)[number];

export const FLOOR_PLAN_VIEW_MODE_DEFAULT: FloorPlanViewMode = 'simple';

// ─── Upload Protocol ──────────────────────────────────────────────────────────

export const FloorPlanRequestUploadInput = z.object({
  siteId: z.string().min(1),
  contentType: z.enum(['image/png', 'image/jpeg']),
  sizeBytes: z.number().int().positive().max(20 * 1024 * 1024),
});

export type FloorPlanRequestUploadInput = z.infer<typeof FloorPlanRequestUploadInput>;

export const FloorPlanRequestUploadResponse = z.object({
  uploadUrl: z.string().url(),
  objectKey: z.string(),
  expiresInSeconds: z.number().int().positive(),
});

export type FloorPlanRequestUploadResponse = z.infer<typeof FloorPlanRequestUploadResponse>;

export const FloorPlanConfirmUploadInput = z.object({
  siteId: z.string().min(1),
  name: z.string().min(1),
  kind: z.enum(['PLAN', 'SECTION', 'ELEVATION', 'OTHER']),
  objectKey: z.string(),
  imageWidth: z.number().int().positive(),
  imageHeight: z.number().int().positive(),
  buildingId: z.string().min(1).optional(),
  level: z.number().int().optional(),
});

export type FloorPlanConfirmUploadInput = z.infer<typeof FloorPlanConfirmUploadInput>;

export const FloorPlanReplaceImageInput = z.object({
  floorPlanId: z.string().min(1),
  objectKey: z.string(),
  imageWidth: z.number().int().positive(),
  imageHeight: z.number().int().positive(),
});

export type FloorPlanReplaceImageInput = z.infer<typeof FloorPlanReplaceImageInput>;

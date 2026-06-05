import { z } from 'zod';

// ─── Building Upload Protocol ─────────────────────────────────────────────────
// Mirrors the floor-plan upload shapes.

export const BuildingRequestUploadInput = z.object({
  buildingId: z.string().min(1),
  contentType: z.enum(['image/png', 'image/jpeg']),
  sizeBytes: z.number().int().positive().max(20 * 1024 * 1024),
});

export type BuildingRequestUploadInput = z.infer<typeof BuildingRequestUploadInput>;

export const BuildingRequestUploadResponse = z.object({
  uploadUrl: z.string().url(),
  objectKey: z.string(),
  expiresInSeconds: z.number().int().positive(),
});

export type BuildingRequestUploadResponse = z.infer<typeof BuildingRequestUploadResponse>;

export const BuildingConfirmUploadInput = z.object({
  buildingId: z.string().min(1),
  objectKey: z.string(),
  imageWidth: z.number().int().positive(),
  imageHeight: z.number().int().positive(),
});

export type BuildingConfirmUploadInput = z.infer<typeof BuildingConfirmUploadInput>;

export const BuildingReplaceImageInput = z.object({
  buildingId: z.string().min(1),
  objectKey: z.string(),
  imageWidth: z.number().int().positive(),
  imageHeight: z.number().int().positive(),
});

export type BuildingReplaceImageInput = z.infer<typeof BuildingReplaceImageInput>;

/**
 * Shared types for the Floor Plan + Device Placement UI.
 *
 * Coordinate semantics:
 *   x / y are stored as percentages of the floor plan image dimensions (0–100).
 *   The UI converts to/from pixel positions using the FloorPlan's imageWidth/imageHeight.
 */

// ─── View mode ────────────────────────────────────────────────────────────────

/** Per-user, per-floor-plan visualization mode persisted in localStorage. */
export type FloorPlanViewMode = 'simple' | 'detailed';

/** localStorage key for a given floor plan's view mode. */
export function floorPlanViewModeKey(floorPlanId: string): string {
  return `floorplan-view-mode:${floorPlanId}`;
}

// ─── Upload flow ──────────────────────────────────────────────────────────────

export interface RequestUploadInput {
  orgId: string;
  siteId: string;
  contentType: 'image/png' | 'image/jpeg';
  sizeBytes: number;
}

export interface RequestUploadOutput {
  uploadUrl: string;
  objectKey: string;
  expiresInSeconds: number;
}

export interface ConfirmUploadInput {
  orgId: string;
  siteId: string;
  name: string;
  kind?: 'PLAN' | 'SECTION' | 'ELEVATION' | 'OTHER';
  objectKey: string;
  imageWidth: number;
  imageHeight: number;
}

// ─── Percentage-coordinate helpers ────────────────────────────────────────────

/** Clamp a value to [0, 100]. */
export function clampPct(v: number): number {
  return Math.max(0, Math.min(100, v));
}

/**
 * Convert a pixel position to a percentage of the image dimension.
 * pixelVal: position in pixels within the rendered image
 * dimension: rendered image width or height in pixels
 */
export function pixelToPct(pixelVal: number, dimension: number): number {
  if (dimension <= 0) return 0;
  return clampPct((pixelVal / dimension) * 100);
}

/**
 * Convert a percentage coordinate back to pixels.
 * pct: stored percentage (0–100)
 * dimension: rendered image width or height in pixels
 */
export function pctToPixel(pct: number, dimension: number): number {
  return (pct / 100) * dimension;
}

// ─── Object-key validation ────────────────────────────────────────────────────

/**
 * Validate that an objectKey belongs to the expected org and site prefix.
 * Pattern: orgs/<orgId>/sites/<siteId>/floor-plans/<anything>
 */
export function validateObjectKeyPrefix(
  objectKey: string,
  orgId: string,
  siteId: string,
): boolean {
  const expectedPrefix = `orgs/${orgId}/sites/${siteId}/floor-plans/`;
  return objectKey.startsWith(expectedPrefix);
}

// ─── Max file size ─────────────────────────────────────────────────────────────

export const FLOOR_PLAN_MAX_BYTES = 20 * 1024 * 1024; // 20 MB
export const FLOOR_PLAN_ALLOWED_TYPES = ['image/png', 'image/jpeg'] as const;
export type FloorPlanContentType = (typeof FLOOR_PLAN_ALLOWED_TYPES)[number];

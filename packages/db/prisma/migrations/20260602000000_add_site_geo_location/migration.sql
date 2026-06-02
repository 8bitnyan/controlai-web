-- Add optional geographic location columns to the SiteGroup table.
-- Nullable → no backfill, existing rows unaffected, instant on an empty/small table.
-- Floats in decimal degrees match the Naver SDK LatLng format.

-- AlterTable
ALTER TABLE "SiteGroup"
  ADD COLUMN "latitude"  DOUBLE PRECISION,
  ADD COLUMN "longitude" DOUBLE PRECISION,
  ADD COLUMN "address"   TEXT;

-- AlterTable: add nullable building link + image-pin + level to FloorPlan
ALTER TABLE "FloorPlan"
    ADD COLUMN "buildingId" TEXT,
    ADD COLUMN "pinX"       DOUBLE PRECISION,
    ADD COLUMN "pinY"       DOUBLE PRECISION,
    ADD COLUMN "level"      INTEGER;

-- CreateIndex on buildingId for efficient floor-by-building queries
CREATE INDEX "FloorPlan_buildingId_idx" ON "FloorPlan"("buildingId");

-- AddForeignKey with SetNull so deleting a building orphans its floors
ALTER TABLE "FloorPlan" ADD CONSTRAINT "FloorPlan_buildingId_fkey"
    FOREIGN KEY ("buildingId") REFERENCES "Building"("id") ON DELETE SET NULL ON UPDATE CASCADE;

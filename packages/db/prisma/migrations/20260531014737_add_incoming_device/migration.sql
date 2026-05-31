/*
  Warnings:

  - The `kind` column on the `FloorPlan` table would be dropped and recreated. This will lead to data loss if there is data in the column.

*/
-- CreateEnum
CREATE TYPE "IncomingDeviceStatus" AS ENUM ('NEW', 'LINKED', 'DISMISSED', 'PINNED');

-- CreateEnum
CREATE TYPE "FloorPlanKind" AS ENUM ('PLAN', 'SECTION', 'ELEVATION', 'OTHER');

-- DropForeignKey
ALTER TABLE "DevicePlacement" DROP CONSTRAINT "DevicePlacement_deviceKey_fkey";

-- DropForeignKey
ALTER TABLE "DevicePlacement" DROP CONSTRAINT "DevicePlacement_floorPlanId_fkey";

-- DropForeignKey
ALTER TABLE "FloorPlan" DROP CONSTRAINT "FloorPlan_siteId_fkey";

-- DropForeignKey
ALTER TABLE "ProjectDashboard" DROP CONSTRAINT "ProjectDashboard_projectId_fkey";

-- AlterTable
ALTER TABLE "FloorPlan" DROP COLUMN "kind",
ADD COLUMN     "kind" "FloorPlanKind" NOT NULL DEFAULT 'PLAN';

-- AlterTable
ALTER TABLE "Gateway" ADD COLUMN     "brokerHost" TEXT,
ADD COLUMN     "brokerPort" INTEGER,
ADD COLUMN     "tlsServername" TEXT;

-- CreateTable
CREATE TABLE "IncomingDevice" (
    "id" TEXT NOT NULL,
    "rootBrokerId" TEXT NOT NULL,
    "hwid" TEXT NOT NULL,
    "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastTopic" TEXT,
    "lastPayloadSnippet" JSONB,
    "status" "IncomingDeviceStatus" NOT NULL DEFAULT 'NEW',
    "linkedDeviceId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IncomingDevice_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "IncomingDevice_linkedDeviceId_key" ON "IncomingDevice"("linkedDeviceId");

-- CreateIndex
CREATE INDEX "IncomingDevice_rootBrokerId_status_idx" ON "IncomingDevice"("rootBrokerId", "status");

-- CreateIndex
CREATE INDEX "IncomingDevice_lastSeenAt_idx" ON "IncomingDevice"("lastSeenAt");

-- CreateIndex
CREATE UNIQUE INDEX "IncomingDevice_rootBrokerId_hwid_key" ON "IncomingDevice"("rootBrokerId", "hwid");

-- AddForeignKey
ALTER TABLE "IncomingDevice" ADD CONSTRAINT "IncomingDevice_rootBrokerId_fkey" FOREIGN KEY ("rootBrokerId") REFERENCES "Site"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IncomingDevice" ADD CONSTRAINT "IncomingDevice_linkedDeviceId_fkey" FOREIGN KEY ("linkedDeviceId") REFERENCES "Device"("deviceKey") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FloorPlan" ADD CONSTRAINT "FloorPlan_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "SiteGroup"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DevicePlacement" ADD CONSTRAINT "DevicePlacement_floorPlanId_fkey" FOREIGN KEY ("floorPlanId") REFERENCES "FloorPlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DevicePlacement" ADD CONSTRAINT "DevicePlacement_deviceKey_fkey" FOREIGN KEY ("deviceKey") REFERENCES "Device"("deviceKey") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectDashboard" ADD CONSTRAINT "ProjectDashboard_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

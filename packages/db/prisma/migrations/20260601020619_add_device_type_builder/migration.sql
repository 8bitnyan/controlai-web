-- CreateEnum
CREATE TYPE "DeviceTypeSource" AS ENUM ('BUILTIN', 'ADMIN_EDITED', 'CUSTOM');

-- CreateEnum
CREATE TYPE "DeviceTypeCategory" AS ENUM ('SENSOR', 'GATEWAY', 'BROKER', 'INGEST', 'TSDB', 'MONITORING');

-- AlterTable
ALTER TABLE "Device" ADD COLUMN     "deviceTypePinnedVersion" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "isSystemAdmin" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "DeviceType" (
    "id" TEXT NOT NULL,
    "source" "DeviceTypeSource" NOT NULL,
    "category" "DeviceTypeCategory" NOT NULL,
    "displayName" TEXT NOT NULL,
    "manufacturer" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "tags" TEXT[],
    "currentVersion" TEXT NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DeviceType_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DeviceTypeVersion" (
    "deviceTypeId" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "manifest" JSONB NOT NULL,
    "isBreaking" BOOLEAN NOT NULL DEFAULT false,
    "changeNote" TEXT,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DeviceTypeVersion_pkey" PRIMARY KEY ("deviceTypeId","version")
);

-- CreateIndex
CREATE INDEX "DeviceType_tags_idx" ON "DeviceType" USING GIN ("tags");

-- CreateIndex
CREATE INDEX "DeviceType_category_deletedAt_idx" ON "DeviceType"("category", "deletedAt");

-- AddForeignKey
ALTER TABLE "DeviceType" ADD CONSTRAINT "DeviceType_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeviceTypeVersion" ADD CONSTRAINT "DeviceTypeVersion_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeviceTypeVersion" ADD CONSTRAINT "DeviceTypeVersion_deviceTypeId_fkey" FOREIGN KEY ("deviceTypeId") REFERENCES "DeviceType"("id") ON DELETE CASCADE ON UPDATE CASCADE;

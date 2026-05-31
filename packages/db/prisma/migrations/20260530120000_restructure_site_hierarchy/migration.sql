CREATE TABLE "FloorPlan" (
  id TEXT PRIMARY KEY,
  "siteId" TEXT NOT NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'PLAN',
  "imageUrl" TEXT,
  "imageWidth" INTEGER,
  "imageHeight" INTEGER,
  "realWorldUnit" TEXT NOT NULL DEFAULT 'PX',
  "realWorldScale" DOUBLE PRECISION,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "FloorPlan_siteId_fkey"
    FOREIGN KEY ("siteId") REFERENCES "SiteGroup"(id) ON DELETE CASCADE
);

CREATE INDEX "FloorPlan_siteId_idx" ON "FloorPlan"("siteId");

CREATE TABLE "DevicePlacement" (
  id TEXT PRIMARY KEY,
  "floorPlanId" TEXT NOT NULL,
  "deviceKey" TEXT NOT NULL,
  x DOUBLE PRECISION NOT NULL,
  y DOUBLE PRECISION NOT NULL,
  rotation DOUBLE PRECISION NOT NULL DEFAULT 0,
  layer INTEGER NOT NULL DEFAULT 0,
  notes TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "DevicePlacement_floorPlanId_fkey"
    FOREIGN KEY ("floorPlanId") REFERENCES "FloorPlan"(id) ON DELETE CASCADE,
  CONSTRAINT "DevicePlacement_deviceKey_fkey"
    FOREIGN KEY ("deviceKey") REFERENCES "Device"("deviceKey") ON DELETE CASCADE
);

CREATE UNIQUE INDEX "DevicePlacement_floorPlanId_deviceKey_key"
  ON "DevicePlacement"("floorPlanId", "deviceKey");

CREATE INDEX "DevicePlacement_deviceKey_idx" ON "DevicePlacement"("deviceKey");

CREATE TABLE "ProjectDashboard" (
  id TEXT PRIMARY KEY,
  "projectId" TEXT NOT NULL,
  layout JSONB NOT NULL DEFAULT '[]',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ProjectDashboard_projectId_fkey"
    FOREIGN KEY ("projectId") REFERENCES "Project"(id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX "ProjectDashboard_projectId_key" ON "ProjectDashboard"("projectId");

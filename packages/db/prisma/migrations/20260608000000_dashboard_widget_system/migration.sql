-- DropColumn Dashboard.layout (destructive — accepted per spec)
ALTER TABLE "Dashboard" DROP COLUMN "layout";

-- CreateTable DashboardTab
CREATE TABLE "DashboardTab" (
    "id" TEXT NOT NULL,
    "dashboardId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "order" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DashboardTab_pkey" PRIMARY KEY ("id")
);

-- CreateTable DashboardWidget
CREATE TABLE "DashboardWidget" (
    "id" TEXT NOT NULL,
    "tabId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "config" JSONB NOT NULL,
    "layout" JSONB NOT NULL,
    "order" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DashboardWidget_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DashboardTab_dashboardId_idx" ON "DashboardTab"("dashboardId");

-- CreateIndex
CREATE INDEX "DashboardWidget_tabId_idx" ON "DashboardWidget"("tabId");

-- AddForeignKey
ALTER TABLE "DashboardTab" ADD CONSTRAINT "DashboardTab_dashboardId_fkey" FOREIGN KEY ("dashboardId") REFERENCES "Dashboard"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DashboardWidget" ADD CONSTRAINT "DashboardWidget_tabId_fkey" FOREIGN KEY ("tabId") REFERENCES "DashboardTab"("id") ON DELETE CASCADE ON UPDATE CASCADE;

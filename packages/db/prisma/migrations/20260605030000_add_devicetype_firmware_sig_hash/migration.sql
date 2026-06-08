-- AlterTable
ALTER TABLE "DeviceType" ADD COLUMN "firmwareSigHash" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "DeviceType_firmwareSigHash_key" ON "DeviceType"("firmwareSigHash");

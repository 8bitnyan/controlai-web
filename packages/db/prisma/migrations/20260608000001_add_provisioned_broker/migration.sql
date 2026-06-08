-- AddProvisionedBroker
-- Additive migration: adds ProvisionStatus enum + ProvisionedBroker table.
-- No changes to existing Broker / Site models.

CREATE TYPE "ProvisionStatus" AS ENUM (
  'PROVISIONING',
  'RUNNING',
  'STOPPED',
  'UPDATING',
  'DEPROVISIONING',
  'DELETED',
  'FAILED'
);

CREATE TABLE "ProvisionedBroker" (
  "id"                  TEXT NOT NULL,
  "orgId"               TEXT NOT NULL,
  "projectId"           TEXT NOT NULL,
  "moduleId"            TEXT NOT NULL,
  "env"                 TEXT NOT NULL,
  "status"              "ProvisionStatus" NOT NULL DEFAULT 'PROVISIONING',
  "config"              JSONB NOT NULL,
  "ecsServiceName"      TEXT NOT NULL DEFAULT '',
  "ecsTaskArn"          TEXT NOT NULL DEFAULT '',
  "endpointHost"        TEXT,
  "mqttPort"            INTEGER,
  "mqttsPort"           INTEGER,
  "nlbTargetGroupArn"   TEXT,
  "secretArn"           TEXT,
  "provisionProgress"   JSONB,
  "lastSeenAt"          TIMESTAMP(3),
  "createdAt"           TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"           TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "ProvisionedBroker_pkey" PRIMARY KEY ("id")
);

-- Indexes
CREATE INDEX "ProvisionedBroker_orgId_idx"                       ON "ProvisionedBroker"("orgId");
CREATE INDEX "ProvisionedBroker_projectId_idx"                   ON "ProvisionedBroker"("projectId");
CREATE INDEX "ProvisionedBroker_orgId_projectId_moduleId_env_idx" ON "ProvisionedBroker"("orgId", "projectId", "moduleId", "env");
CREATE INDEX "ProvisionedBroker_status_idx"                      ON "ProvisionedBroker"("status");

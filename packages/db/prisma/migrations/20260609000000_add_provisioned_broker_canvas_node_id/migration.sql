-- AddProvisionedBrokerCanvasNodeId
-- Additive migration: adds canvasNodeId nullable column + composite index to ProvisionedBroker.
-- API-only brokers (no canvas node) retain a NULL canvasNodeId and behave normally.

ALTER TABLE "ProvisionedBroker" ADD COLUMN "canvasNodeId" TEXT;

-- Composite index: used by provisioning.broker.list({ canvasNodeId }) to resolve the bound broker
CREATE INDEX "ProvisionedBroker_orgId_projectId_canvasNodeId_idx"
  ON "ProvisionedBroker"("orgId", "projectId", "canvasNodeId");

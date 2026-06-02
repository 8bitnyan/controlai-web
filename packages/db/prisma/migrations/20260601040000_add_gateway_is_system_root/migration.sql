-- Add isSystemRoot column to Gateway and backfill the bootstrapped
-- "System Root Listener" row(s). The DB table "Site" is the Prisma `Broker`
-- model (schema rename: model Broker @@map("Site")), so the JOIN below reads
-- "the Gateway lives in a SiteGroup that hosts a Broker.isSystemRoot=true".

ALTER TABLE "Gateway"
  ADD COLUMN "isSystemRoot" BOOLEAN NOT NULL DEFAULT false;

-- Backfill: any gateway labeled exactly "System Root Listener" that sits in
-- the SiteGroup whose Broker hierarchy hosts the system root broker.
UPDATE "Gateway" g
SET    "isSystemRoot" = true
WHERE  g."label" = 'System Root Listener'
  AND  g."siteGroupId" IN (
         SELECT s."siteGroupId"
         FROM   "Site" s            -- Prisma `Broker` model
         WHERE  s."isSystemRoot" = true
       );

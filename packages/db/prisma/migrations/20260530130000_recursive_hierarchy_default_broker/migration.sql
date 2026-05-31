ALTER TABLE "Project" ADD COLUMN "parentProjectId" TEXT;
ALTER TABLE "SiteGroup" ADD COLUMN "parentSiteId" TEXT;
ALTER TABLE "Site" ADD COLUMN "parentBrokerId" TEXT;
ALTER TABLE "Organization" ADD COLUMN "isSystemAdmin" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Site" ADD COLUMN "isDefault" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Site" ADD COLUMN "isSystemRoot" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "Project"
  ADD CONSTRAINT "Project_parentProjectId_fkey"
  FOREIGN KEY ("parentProjectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "SiteGroup"
  ADD CONSTRAINT "SiteGroup_parentSiteId_fkey"
  FOREIGN KEY ("parentSiteId") REFERENCES "SiteGroup"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Site"
  ADD CONSTRAINT "Site_parentBrokerId_fkey"
  FOREIGN KEY ("parentBrokerId") REFERENCES "Site"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "Project_parentProjectId_idx" ON "Project"("parentProjectId");
CREATE INDEX "SiteGroup_parentSiteId_idx" ON "SiteGroup"("parentSiteId");
CREATE INDEX "Site_parentBrokerId_idx" ON "Site"("parentBrokerId");

CREATE UNIQUE INDEX "Organization_one_admin" ON "Organization"((1)) WHERE "isSystemAdmin" = true;
CREATE UNIQUE INDEX "Site_one_system_root" ON "Site"((1)) WHERE "isSystemRoot" = true;

CREATE FUNCTION enforce_depth_limit_project() RETURNS TRIGGER AS $$
DECLARE depth INT;
BEGIN
  IF NEW."parentProjectId" IS NULL THEN RETURN NEW; END IF;
  WITH RECURSIVE chain AS (
    SELECT id, "parentProjectId", 1 AS d FROM "Project" WHERE id = NEW."parentProjectId"
    UNION ALL
    SELECT p.id, p."parentProjectId", c.d + 1
      FROM "Project" p JOIN chain c ON p.id = c."parentProjectId"
  ) SELECT MAX(d) INTO depth FROM chain;
  IF depth >= 3 THEN
    RAISE EXCEPTION '계층 깊이 제한을 초과했습니다';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE FUNCTION enforce_depth_limit_site() RETURNS TRIGGER AS $$
DECLARE depth INT;
BEGIN
  IF NEW."parentSiteId" IS NULL THEN RETURN NEW; END IF;
  WITH RECURSIVE chain AS (
    SELECT id, "parentSiteId", 1 AS d FROM "SiteGroup" WHERE id = NEW."parentSiteId"
    UNION ALL
    SELECT s.id, s."parentSiteId", c.d + 1
      FROM "SiteGroup" s JOIN chain c ON s.id = c."parentSiteId"
  ) SELECT MAX(d) INTO depth FROM chain;
  IF depth >= 3 THEN
    RAISE EXCEPTION '계층 깊이 제한을 초과했습니다';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE FUNCTION enforce_depth_limit_broker() RETURNS TRIGGER AS $$
DECLARE depth INT;
BEGIN
  IF NEW."parentBrokerId" IS NULL THEN RETURN NEW; END IF;
  WITH RECURSIVE chain AS (
    SELECT id, "parentBrokerId", 1 AS d FROM "Site" WHERE id = NEW."parentBrokerId"
    UNION ALL
    SELECT b.id, b."parentBrokerId", c.d + 1
      FROM "Site" b JOIN chain c ON b.id = c."parentBrokerId"
  ) SELECT MAX(d) INTO depth FROM chain;
  IF depth >= 2 THEN
    RAISE EXCEPTION '계층 깊이 제한을 초과했습니다';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE FUNCTION prevent_cycle_project() RETURNS TRIGGER AS $$
DECLARE found_cycle BOOLEAN;
BEGIN
  IF NEW."parentProjectId" IS NULL THEN RETURN NEW; END IF;
  WITH RECURSIVE chain AS (
    SELECT id, "parentProjectId" FROM "Project" WHERE id = NEW."parentProjectId"
    UNION ALL
    SELECT p.id, p."parentProjectId"
      FROM "Project" p JOIN chain c ON p.id = c."parentProjectId"
  )
  SELECT EXISTS (SELECT 1 FROM chain WHERE id = NEW.id) INTO found_cycle;
  IF found_cycle THEN
    RAISE EXCEPTION '순환 참조는 허용되지 않습니다';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE FUNCTION prevent_cycle_site() RETURNS TRIGGER AS $$
DECLARE found_cycle BOOLEAN;
BEGIN
  IF NEW."parentSiteId" IS NULL THEN RETURN NEW; END IF;
  WITH RECURSIVE chain AS (
    SELECT id, "parentSiteId" FROM "SiteGroup" WHERE id = NEW."parentSiteId"
    UNION ALL
    SELECT s.id, s."parentSiteId"
      FROM "SiteGroup" s JOIN chain c ON s.id = c."parentSiteId"
  )
  SELECT EXISTS (SELECT 1 FROM chain WHERE id = NEW.id) INTO found_cycle;
  IF found_cycle THEN
    RAISE EXCEPTION '순환 참조는 허용되지 않습니다';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE FUNCTION prevent_cycle_broker() RETURNS TRIGGER AS $$
DECLARE found_cycle BOOLEAN;
BEGIN
  IF NEW."parentBrokerId" IS NULL THEN RETURN NEW; END IF;
  WITH RECURSIVE chain AS (
    SELECT id, "parentBrokerId" FROM "Site" WHERE id = NEW."parentBrokerId"
    UNION ALL
    SELECT b.id, b."parentBrokerId"
      FROM "Site" b JOIN chain c ON b.id = c."parentBrokerId"
  )
  SELECT EXISTS (SELECT 1 FROM chain WHERE id = NEW.id) INTO found_cycle;
  IF found_cycle THEN
    RAISE EXCEPTION '순환 참조는 허용되지 않습니다';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER project_depth_limit_trigger
BEFORE INSERT OR UPDATE OF "parentProjectId" ON "Project"
FOR EACH ROW EXECUTE FUNCTION enforce_depth_limit_project();

CREATE TRIGGER site_depth_limit_trigger
BEFORE INSERT OR UPDATE OF "parentSiteId" ON "SiteGroup"
FOR EACH ROW EXECUTE FUNCTION enforce_depth_limit_site();

CREATE TRIGGER broker_depth_limit_trigger
BEFORE INSERT OR UPDATE OF "parentBrokerId" ON "Site"
FOR EACH ROW EXECUTE FUNCTION enforce_depth_limit_broker();

CREATE TRIGGER project_cycle_prevention_trigger
BEFORE INSERT OR UPDATE OF "parentProjectId" ON "Project"
FOR EACH ROW EXECUTE FUNCTION prevent_cycle_project();

CREATE TRIGGER site_cycle_prevention_trigger
BEFORE INSERT OR UPDATE OF "parentSiteId" ON "SiteGroup"
FOR EACH ROW EXECUTE FUNCTION prevent_cycle_site();

CREATE TRIGGER broker_cycle_prevention_trigger
BEFORE INSERT OR UPDATE OF "parentBrokerId" ON "Site"
FOR EACH ROW EXECUTE FUNCTION prevent_cycle_broker();

UPDATE "Organization" SET "isSystemAdmin" = true
WHERE id = (SELECT id FROM "Organization" ORDER BY "createdAt" ASC LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "Organization" WHERE "isSystemAdmin" = true);

DO $$
DECLARE admin_org_id TEXT;
DECLARE admin_site_group_id TEXT;
DECLARE admin_broker_id TEXT;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "Site" WHERE "isSystemRoot" = true) THEN
    SELECT o.id, sg.id, b.id
      INTO admin_org_id, admin_site_group_id, admin_broker_id
    FROM "Site" b
    JOIN "SiteGroup" sg ON sg.id = b."siteGroupId"
    JOIN "Project" p ON p.id = sg."projectId"
    JOIN "Organization" o ON o.id = p."orgId"
    WHERE o."isSystemAdmin" = true
    ORDER BY (SELECT COUNT(*) FROM "Device" d WHERE d."siteId" = b.id) DESC, b."createdAt" ASC
    LIMIT 1;

    RAISE NOTICE 'Selected Organization.id: %', admin_org_id;
    RAISE NOTICE 'Selected SiteGroup.id: %', admin_site_group_id;
    RAISE NOTICE 'Selected Broker(Site).id: %', admin_broker_id;

    IF admin_broker_id IS NOT NULL THEN
      UPDATE "Site" SET "isSystemRoot" = true WHERE id = admin_broker_id;
    END IF;
  END IF;
END $$;

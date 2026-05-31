-- Fix prevent_cycle_* trigger functions: bare SELECT inside plpgsql is invalid
-- (Postgres 42601 "query has no destination for result data"). Rewrite using
-- SELECT EXISTS(...) INTO variable so the result is consumed properly.

CREATE OR REPLACE FUNCTION prevent_cycle_project() RETURNS TRIGGER AS $$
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

CREATE OR REPLACE FUNCTION prevent_cycle_site() RETURNS TRIGGER AS $$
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

CREATE OR REPLACE FUNCTION prevent_cycle_broker() RETURNS TRIGGER AS $$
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

# Design — Recursive Hierarchy + System Default Broker

## Context

Three things must hold for this change to be safe:

1. **Existing physical boards keep working.** They are pinned to a specific MQTT endpoint, `controlaiTenantId`, `controlaiSiteId`, and client cert that were baked in at provision time. Any change that mutates those values would orphan the board.
2. **No wire breakage.** JWT claims (`siteId`), MQTT topic format, tRPC input field names (`siteGroupId`) are frozen per `restructure-site-hierarchy` Decision 6.
3. **Migration must be reversible.** Operators rolling back this change must end up with the pre-migration broker behavior intact.

The driver for recursion is real-world facility hierarchy: `공장 → 동 → 라인`, `A동 → 3층 → 제어실`. Without recursion, users either flatten by naming convention (doesn't scale) or duplicate broker provisioning (defeats the "same physical board" model).

## Goals / Non-Goals

### Goals
- Bounded recursive trees on `Project` (depth 3), `Site` (depth 3), `Broker` (depth 2).
- Auto-create a child Broker on every `site.create` that inherits identity from the system root.
- A designated admin org owns the singleton system root Broker; editing it propagates meta-field defaults to all auto-created leaves.
- Sub-Sites transparently resolve to the parent's brokers unless explicitly forked.
- Migration adopts the currently-deployed daemon's broker config as the system root so existing boards stay connected.

### Non-Goals
- Multi-tier per-org templates.
- Deep nesting beyond the locked limits.
- UI for reparenting (move Site A under Site B) — deferred.
- Cross-org broker sharing (system root is the only org-crossing entity).
- Re-provisioning the daemon-side identity at edit time (kept under the Apply pipeline, unchanged).

## Decisions

### Decision 1 — Depth limits: Project 3, Site 3, Broker 2

**Choice:** Hard limits enforced at insert time, locked at the values chosen via user interaction.

**Rationale:** Project depth 3 covers `공장 → 동 → 라인`. Site depth 3 covers `A동 → 3층 → 제어실`. Broker depth 2 (root → leaf only) keeps identity resolution simple — one walk-up step, no transitive overrides on identity fields.

**Enforcement:** Postgres trigger function `enforce_depth_limit_<entity>(NEW)` that runs a recursive CTE walking the parent chain, comparing the resulting depth to the locked limit, raising an exception if exceeded. Supplemented by app-layer pre-insert validation in tRPC mutations for fast user-friendly error messages.

### Decision 2 — Broker model: root + leaf, identity locked to root

**Choice:** A Broker row is either:
- **Root** (`parentBrokerId = NULL`, `isSystemRoot = true`, owns all identity fields and meta-fields), OR
- **Leaf** (`parentBrokerId = <root.id>`, identity fields NULL, meta-fields explicitly set on the row; reads resolve identity via `resolveBrokerChain`)

**Identity fields (read from root, immutable on leaf):**
- `mqttCert`, `mqttKey`, `tlsServername`, `controlaiTenantId`, `controlaiSiteId`, and the endpoint URL derived via `ControlaiInstance.baseURL`

**Meta-fields (editable on leaf):**
- `brokerKind`, `ingestDirection`, `throughputTier`, `retentionPeriod`, `name`

**Rationale:** Aligns with user-locked answer. Physical boards stay anchored to root identity. Leaves act as per-Site "profile overrides" — different retention policy or throughput tier per facility zone without disturbing the wire identity.

**Alternative considered:** Full identity overridability with re-provisioning on edit. Rejected — too risky for the "physical board doesn't move" invariant.

**Forking escape hatch:** A leaf can be promoted to root via the `trpc.broker.fork` mutation. The mutation:
1. Resolves the leaf's effective identity from the chain
2. Copies those identity values onto the leaf row
3. Sets `parentBrokerId = NULL`
4. Triggers Apply to provision a NEW daemon-side identity (the leaf gets its own `controlaiSiteId` and cert)

After fork, the new ex-leaf is a standalone broker; the original root is unaffected.

### Decision 3 — Site inheritance: child inherits parent's broker chain

**Choice:** `resolveSiteBrokers(siteId)` walks:
1. If `Site[siteId].brokers` returns ≥1 broker, return that list.
2. Else if `Site[siteId].parentSiteId` is set, recurse with parentSiteId.
3. Else return empty list.

**Auto-broker rule on `site.create`:** Only **root sites** (no `parentSiteId`) get an auto-created leaf broker. Sub-sites are created with zero brokers and transparently inherit the parent's broker chain via the resolver. This avoids duplicate leaves under the same root for nested facility zones.

**Rationale:** Matches user-locked answer. Devices/gateways under a sub-site connect through the same physical broker as the parent — exactly the "shared infrastructure" intent.

**Override escape hatch:** Sub-site UI surfaces a `"브로커 분리 (이 현장에서 독립 사용)"` button that creates a leaf broker on the sub-site itself (inheriting from system root, not from the parent site). After this action, `resolveSiteBrokers` stops at the sub-site without walking up.

### Decision 4 — `Broker.isSystemRoot` as the singleton template marker

**Choice:** No separate `SystemDefaultBroker` table. The template IS a Broker row in the admin org's `Site` table flagged `isSystemRoot = true`. Singleton enforced by partial unique index.

**Why this is cleaner than a separate template table:**
- One source of truth for both "what defaults do new brokers inherit" and "what cert/endpoint do they connect through"
- Admin can provision the root once via Apply (using the existing pipeline) — that provisioning gives the root its real `mqttCert` / `controlaiTenantId` / etc.
- Subsequent edits in the admin UI touch only meta-fields; identity stays anchored
- Migration step that adopts the existing deployed daemon can simply flip the existing broker's `isSystemRoot` flag — zero data loss

**Where does the root broker physically sit?**

In the admin org's first project's first site. Migration creates these if absent. The root broker's `siteId` (Prisma name; physical column `siteGroupId`) points to that bootstrap site. The bootstrap site is a placeholder; no devices/gateways are expected to attach directly to it. New 현장 in OTHER orgs do not inherit from this site — they only inherit from the root **Broker** via `parentBrokerId`.

### Decision 5 — Read-time chain resolution

**Choice:** Every read path that materializes a broker for client consumption (tRPC `broker.list`, `broker.get`, `broker-registry.getBrokerConfig`) calls `resolveBrokerChain(brokerId)` and merges effective values:

```ts
type ResolvedBroker = {
  // identity (from root)
  endpoint: string;
  mqttCert: string;
  mqttKey: string;
  controlaiTenantId: string;
  controlaiSiteId: string;
  tlsServername: string;
  // meta (from leaf, falling back to root)
  brokerKind: BrokerKind;
  ingestDirection: IngestDirection;
  throughputTier: ThroughputTier;
  retentionPeriod: RetentionPeriod;
  // identity-of-self for caller-side keying
  id: string;
  siteId: string;
  isDefault: boolean;
  parentBrokerId: string | null;
};
```

`resolveBrokerChain` is implemented as a Postgres recursive CTE returning the chain top-to-bottom in a single round-trip. Cached per-request via `React.cache()` or a simple Map keyed on brokerId.

### Decision 6 — Recursive Project/Site reads materialize a tree

`trpc.project.list` and `trpc.site.list` return rows flat as today, but UI consumers reshape into a tree client-side via `parentProjectId` / `parentSiteId`. For depth-3 limits the tree is small enough that a single SELECT + client-side group-by is more efficient than a recursive CTE.

The contextual project sidebar from the prior iteration renders the site tree with indentation; one level of children per indent.

### Decision 7 — Cycle prevention

**Choice:** Two layers:
1. **Trigger** (`prevent_cycle_<entity>`): on INSERT or UPDATE of `parentXxxId`, walks the proposed chain and raises an exception if NEW.id appears anywhere upstream.
2. **App-layer** (in tRPC `project.update`, `site.update`, `broker.update`): same walk in JavaScript, returning a clean error code (`TRPCError({ code: 'BAD_REQUEST', message: '순환 참조는 허용되지 않습니다' })`).

Both layers reject independently.

### Decision 8 — Migration adopts the deployed daemon

**Choice:** Migration runs in this order:
1. Schema changes (columns + indexes + triggers)
2. `UPDATE Organization SET isSystemAdmin = true WHERE id = (oldest by createdAt) AND NOT EXISTS (admin)`
3. For the admin org: if `ControlaiInstance` exists, locate the most-recently-used Broker row for that org (e.g., the one with the most Devices attached, or simply the oldest non-orphan Broker). If found, flip `isSystemRoot = true` on that row. This **adopts** the deployed broker as the system root, preserving every existing board connection.
4. If the admin org has no brokers yet (fresh deployment), create a placeholder Site + Broker with `isSystemRoot = true` and meta-defaults. Identity fields stay NULL; the admin will run Apply later to provision.

The migration logs the chosen Organization ID, Site ID, and Broker ID for operator audit.

### Decision 9 — Bootstrap helpers run at request time

`bootstrapSystemAdminOrg()` and `bootstrapSystemRootBroker(orgId)` are idempotent and run from `(app)/layout.tsx` server component on every authenticated request. The existence checks short-circuit so the cost is one indexed SELECT per request. React `cache()` dedupes within a request.

### Decision 10 — UI changes summary

- **Brokers tab:**
  - "기본" badge for `isDefault === true` rows
  - "시스템 루트" badge for `isSystemRoot === true` rows
  - Parent chip `"← 부모: {parentName}"` for leaves with `parentBrokerId`
  - Action menu: `"부모에서 분리 (포크)"` mutation for leaves; disabled for root
  - Identity columns (cert / endpoint / tenantId) shown as inherited values resolved via `resolveBrokerChain`
- **Project list:** tree rendering, child projects indented under parents (the existing project list page becomes a tree view)
- **Site list (in contextual project sidebar):** tree rendering, child sites indented under parents
- **broker-form:**
  - Create mode pre-fills meta-fields from `trpc.systemDefaults.get`
  - Edit mode on a leaf shows identity fields as read-only with a "Inherited from system root" note and a "Fork to edit identity" link
  - Edit mode on a root shows all fields editable
- **System defaults page:**
  - Heading "시스템 기본 브로커"
  - Form with the 4 meta-field selects
  - Below: read-only identity panel (endpoint, tenant ID, cert thumbprint)
  - Button "사보이드 데몬에 재프로비저닝" routes to the existing Apply pipeline UI for this root broker

### Decision 11 — Korean copy

| Surface | English | Korean |
|---|---|---|
| Settings page heading | System Default Broker | 시스템 기본 브로커 |
| 403 message | This feature is restricted to system admin organisations. | 이 기능은 관리자 조직만 접근할 수 있습니다. |
| Sidebar item | System Defaults | 시스템 기본값 |
| Auto-broker name | Default Broker | 기본 브로커 |
| isDefault badge | default | 기본 |
| isSystemRoot badge | system root | 시스템 루트 |
| Parent chip prefix | parent: | 부모: |
| Fork action | Detach from parent | 부모에서 분리 (포크) |
| Sub-site broker fork | Use independent broker for this site | 브로커 분리 (이 현장에서 독립 사용) |
| Re-provision button | Re-provision against sandbox daemon | 사보이드 데몬에 재프로비저닝 |
| Cycle error | Circular reference not allowed | 순환 참조는 허용되지 않습니다 |
| Depth-limit error | Hierarchy depth limit exceeded | 계층 깊이 제한을 초과했습니다 |

### Decision 12 — Wire compatibility freeze

Throughout this change:
- `Broker.siteId` (Prisma field, physical column `siteGroupId`) unchanged
- tRPC input field `siteGroupId` unchanged
- JWT `siteId` claim unchanged
- MQTT topic format unchanged
- New tRPC procedures use English camelCase for new fields (`parentBrokerId`, `isSystemRoot`, `isDefault`); no compat constraints

## Risks / Trade-offs

| Risk | Mitigation |
|------|-----------|
| Migration adopts wrong broker as system root | Operator-readable log of chosen IDs; SQL flip available post-migration |
| Recursive resolution cost on hot paths (MQTT bridge) | Cap depth low (2), in-process LRU cache on `getBrokerConfig` keyed by brokerId |
| Cycle / depth-violation race between insert and trigger | Triggers fire inside the same transaction as the insert; race impossible |
| User deletes the root broker | tRPC `broker.delete` rejects rows with `isSystemRoot = true` (`FORBIDDEN`); UI hides delete action |
| Admin flips `isSystemRoot` between rows | Partial unique index ensures only one row carries the flag at any time; transition requires `UPDATE` setting old false + new true in one transaction |
| Sub-site's parent gets deleted | `parentSiteId` FK uses `ON DELETE SET NULL`; sub-sites become roots; `resolveSiteBrokers` returns empty until the user re-creates structure |
| Fork action races with sibling reads | Fork mutation wraps identity-copy + `parentBrokerId = NULL` in a transaction; readers either see pre-fork chain or post-fork standalone, never a half-state |

## Migration Plan

### Schema migration

```sql
-- Project recursion
ALTER TABLE "Project" ADD COLUMN "parentProjectId" TEXT REFERENCES "Project"(id) ON DELETE SET NULL;
CREATE INDEX "Project_parentProjectId_idx" ON "Project"("parentProjectId");

-- Site recursion (Prisma model Site maps to physical SiteGroup table)
ALTER TABLE "SiteGroup" ADD COLUMN "parentSiteId" TEXT REFERENCES "SiteGroup"(id) ON DELETE SET NULL;
CREATE INDEX "SiteGroup_parentSiteId_idx" ON "SiteGroup"("parentSiteId");

-- Broker recursion (Prisma model Broker maps to physical Site table)
ALTER TABLE "Site" ADD COLUMN "parentBrokerId" TEXT REFERENCES "Site"(id) ON DELETE SET NULL;
CREATE INDEX "Site_parentBrokerId_idx" ON "Site"("parentBrokerId");

-- Flags
ALTER TABLE "Organization" ADD COLUMN "isSystemAdmin" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Site" ADD COLUMN "isDefault" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Site" ADD COLUMN "isSystemRoot" BOOLEAN NOT NULL DEFAULT false;

-- Singleton invariants
CREATE UNIQUE INDEX "Organization_one_admin"
  ON "Organization"((1)) WHERE "isSystemAdmin" = true;
CREATE UNIQUE INDEX "Site_one_system_root"
  ON "Site"((1)) WHERE "isSystemRoot" = true;

-- Depth-limit triggers (one per entity; psuedocode shown)
CREATE FUNCTION enforce_depth_limit_project() RETURNS TRIGGER AS $$
DECLARE depth INT;
BEGIN
  IF NEW."parentProjectId" IS NULL THEN RETURN NEW; END IF;
  WITH RECURSIVE chain AS (
    SELECT id, "parentProjectId", 1 AS d FROM "Project" WHERE id = NEW."parentProjectId"
    UNION ALL
    SELECT p.id, p."parentProjectId", c.d + 1 FROM "Project" p JOIN chain c ON p.id = c."parentProjectId"
  ) SELECT MAX(d) INTO depth FROM chain;
  IF depth >= 3 THEN RAISE EXCEPTION '계층 깊이 제한을 초과했습니다 (Project max 3)'; END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
-- Repeat similarly for Site (max 3) and Broker (max 2)

-- Cycle-prevention triggers
-- Similar pattern: walk chain, raise if NEW.id appears upstream
```

### Data migration

```sql
-- Promote oldest org to admin if none
UPDATE "Organization" SET "isSystemAdmin" = true
WHERE id = (SELECT id FROM "Organization" ORDER BY "createdAt" ASC LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "Organization" WHERE "isSystemAdmin" = true);

-- Adopt existing deployed broker as system root (if admin org has one)
UPDATE "Site" SET "isSystemRoot" = true
WHERE id = (
  SELECT b.id FROM "Site" b
  JOIN "SiteGroup" sg ON sg.id = b."siteGroupId"
  JOIN "Project" p ON p.id = sg."projectId"
  JOIN "Organization" o ON o.id = p."orgId"
  WHERE o."isSystemAdmin" = true
  ORDER BY (SELECT COUNT(*) FROM "Device" d WHERE d."siteId" = b.id) DESC, b."createdAt" ASC
  LIMIT 1
)
AND NOT EXISTS (SELECT 1 FROM "Site" WHERE "isSystemRoot" = true);
```

### Rollback

```sql
-- Drop triggers, indexes, columns in reverse order.
-- Existing data retains broker behavior identical to pre-migration.
DROP TRIGGER ...; DROP FUNCTION ...;
DROP INDEX "Organization_one_admin"; DROP INDEX "Site_one_system_root";
ALTER TABLE "Site" DROP COLUMN "isSystemRoot", DROP COLUMN "isDefault", DROP COLUMN "parentBrokerId";
ALTER TABLE "Organization" DROP COLUMN "isSystemAdmin";
ALTER TABLE "SiteGroup" DROP COLUMN "parentSiteId";
ALTER TABLE "Project" DROP COLUMN "parentProjectId";
```

## Open Questions

None — all decisions locked via user interaction.

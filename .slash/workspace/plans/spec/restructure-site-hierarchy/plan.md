---
name: "Restructure Site Hierarchy"
overview: "Rename Prisma SiteGroup→Site and Site→Broker (physical tables preserved via @@map), introduce FloorPlan / DevicePlacement / ProjectDashboard, ripple through routers/apps/types/tests, and keep all wire-level contracts (MQTT topics, certs, /sitegroups/... URLs, SiteGroupInboundEvent, JWT siteGroupId claim) byte-identical via additive aliases. Zero data movement, zero downtime."
created: "2026-05-30T00:00:00Z"
last_updated: "2026-05-30T00:00:00Z"
isProject: false
type: spec
change_id: restructure-site-hierarchy
plan_status: draft
trigger: "slash apply openspec/changes/restructure-site-hierarchy/"
todos:
  # Section 1 — Schema
  - id: schema-1-1-header-comment
    content: "Add top-of-file @@map indirection comment to schema.prisma pointing at design.md Decision 1"
    status: pending
  - id: schema-1-2-rename-sitegroup-to-site
    content: "Rename Prisma model SiteGroup→Site; @@map(\"SiteGroup\"); update Project.siteGroups back-rel to sites"
    status: pending
  - id: schema-1-3-rename-site-to-broker
    content: "Rename Prisma model Site→Broker; @@map(\"Site\"); rename FK siteGroupId→siteId @map(\"siteGroupId\"); relation siteGroup→site"
    status: pending
  - id: schema-1-4-device-rename
    content: "Device: siteGroupId→siteId @map(\"siteGroupId\"), and siteId→brokerId @map(\"siteId\"); update relations; Site?→Broker?"
    status: pending
  - id: schema-1-5-gateway-rename
    content: "Gateway: siteGroupId→siteId @map(\"siteGroupId\"); update @@unique([siteId,canvasNodeId]); relation siteGroup→site"
    status: pending
  - id: schema-1-6-other-models-rename
    content: "NodeConfig / Dashboard / ApplyRun: siteGroupId→siteId @map(\"siteGroupId\"); relation siteGroup→site"
    status: pending
  - id: schema-1-7-add-floorplan-model
    content: "Add FloorPlan model per Decision 4 (siteId FK to Site, kind, imageUrl, real-world scale)"
    status: pending
  - id: schema-1-8-add-floorplankind-enum
    content: "Add FloorPlanKind enum (PLAN, SECTION, ELEVATION, OTHER)"
    status: pending
  - id: schema-1-9-add-deviceplacement-model
    content: "Add DevicePlacement M:N model with @@unique([floorPlanId, deviceKey])"
    status: pending
  - id: schema-1-10-add-projectdashboard-model
    content: "Add ProjectDashboard model with @unique projectId and layout Json"
    status: pending
  - id: schema-1-11-site-backrelations
    content: "Site: add brokers Broker[], floorPlans FloorPlan[], dashboard Dashboard?; drop obsolete sites Site[]"
    status: pending
  - id: schema-1-12-project-backrelation
    content: "Project: add dashboard ProjectDashboard? back-relation"
    status: pending

  # Section 2 — Migration
  - id: mig-2-1-create-migration-dir
    content: "Create packages/db/prisma/migrations/<timestamp>_restructure_site_hierarchy/ with migration.sql"
    status: pending
  - id: mig-2-2-handauthored-sql
    content: "Hand-author SQL: only CREATE TABLE/INDEX for FloorPlan, DevicePlacement, ProjectDashboard (per Decision 7). Zero ALTER TABLE."
    status: pending
  - id: mig-2-3-verify-empty-diff
    content: "Apply on scratch dev DB; run prisma migrate diff schema↔datamodel and confirm empty diff"
    status: pending
  - id: mig-2-4-verify-physical-columns
    content: "Verify on dev DB: information_schema shows Device.siteGroupId and Device.siteId physical column names unchanged"
    status: pending
  - id: mig-2-5-update-seed
    content: "Update packages/db/prisma/seed.ts to new Prisma names; rerun seed and confirm idempotency"
    status: pending

  # Section 3 — Shared-types
  - id: st-3-1-siteinbound-alias
    content: "telemetry.ts: keep SiteGroupInboundEvent verbatim; export type SiteInboundEvent = SiteGroupInboundEvent"
    status: pending
  - id: st-3-2-reexport-index
    content: "Re-export SiteInboundEvent from packages/shared-types/src/index.ts"
    status: pending
  - id: st-3-3-rename-zod-with-aliases
    content: "validation.ts: rename SiteGroup* schemas to Site*; rename Site* (broker) schemas to Broker*; keep old names as export aliases"
    status: pending
  - id: st-3-4-apply-ops-unchanged
    content: "apply.ts op.kind strings (createSite, updateSite, bindDeviceSite, bindDeviceSiteDescendants) stay STRING-identical (daemon contract)"
    status: pending

  # Section 4 — tRPC routers
  - id: rt-4-1-rename-sitegroup-router
    content: "Rename packages/api/src/routers/siteGroup.ts → site.ts; siteGroupRouter→siteRouter; ctx.prisma.siteGroup→ctx.prisma.site; procedure names unchanged"
    status: pending
  - id: rt-4-2-update-input-schemas
    content: "Update site router input schema references to renamed Zod schemas (or aliases)"
    status: pending
  - id: rt-4-3-rename-site-to-broker-router
    content: "Rename packages/api/src/routers/site.ts → broker.ts; siteRouter→brokerRouter; ctx.prisma.site→ctx.prisma.broker"
    status: pending
  - id: rt-4-4-create-floorplan-router
    content: "Create packages/api/src/routers/floorPlan.ts: list/create/update/delete (orgProcedure)"
    status: pending
  - id: rt-4-5-create-deviceplacement-router
    content: "Create packages/api/src/routers/devicePlacement.ts: listByFloorPlan/listByDevice/upsert/delete"
    status: pending
  - id: rt-4-6-create-projectdashboard-router
    content: "Create packages/api/src/routers/projectDashboard.ts: get/upsert"
    status: pending
  - id: rt-4-7-update-root-registration
    content: "root.ts: register site/broker/floorPlan/devicePlacement/projectDashboard; add siteGroup: siteRouter alias; DO NOT shadow new site with old (broker) site"
    status: pending
  - id: rt-4-8-verify-no-trpc-site-broker-calls
    content: "Verify no browser code calls trpc.site.* expecting broker CRUD (sites-client.tsx/site-form.tsx confirmed admin-only, migrated in 6.2)"
    status: pending
  - id: rt-4-9-stream-sitetoken-alias
    content: "stream.ts: keep siteGroupToken canonical; add siteToken alias procedure; JWT payload field siteGroupId stays identical"
    status: pending

  # Section 5 — Simulator (additive)
  - id: sim-5-1-add-sites-inbound-route
    content: "routes.ts: keep /sitegroups/:id/inbound; register additional /sites/:id/inbound alias → same handler"
    status: pending
  - id: sim-5-2-add-sites-simulation-route
    content: "routes/sitegroup-simulation.ts: register additional POST /sites/:siteId/simulation alias → same handler; DO NOT rename file"
    status: pending
  - id: sim-5-3-add-wirecompat-comments
    content: "Add // preserved for wire-compat comments above reconcileSiteGroup, parseInboundEvent siteGroupId param, rate-limiter bucket key, Prometheus labels, event-emitter key prefix"
    status: pending
  - id: sim-5-4-no-changes-manager-files
    content: "Confirm manager.ts, boot-reconcile.ts, lifecycle-listener.ts, cbor-codec.ts, types.ts keep siteGroup tokens unchanged"
    status: pending

  # Section 6 — apps/web
  - id: web-6-1-add-usesiteinbound-alias
    content: "hooks/use-sitegroup-inbound.ts: add export const useSiteInbound = useSiteGroupInbound (no file rename)"
    status: pending
  - id: web-6-2-update-sites-client-to-broker
    content: "components/sites/sites-client.tsx + components/domain/site-form.tsx: trpc.site.*→trpc.broker.* (admin broker CRUD)"
    status: pending
  - id: web-6-3-verify-trpc-sitegroup-calls
    content: "Search apps/web for trpc.siteGroup.* — leave as-is; alias preserves them (optional migration)"
    status: pending
  - id: web-6-4-verify-nextjs-routes
    content: "Confirm /orgs/[orgId]/projects/[projectId]/site-groups/[siteGroupId]/... still works (no folder rename in this change)"
    status: pending

  # Section 7 — Other apps
  - id: other-7-1-mqtt-bridge-broker-registry
    content: "apps/mqtt-bridge/src/broker-registry.ts: ctx.prisma.site.findUnique→ctx.prisma.broker.findUnique; jwt.ts siteId claim name unchanged"
    status: pending
  - id: other-7-2-stream-service-routes
    content: "apps/stream-service/src/routes.ts: prisma.site→prisma.broker; gateway.siteGroupId→siteId Prisma field; URL /sites/:siteId/stream unchanged"
    status: pending

  # Section 8 — Apply pipeline
  - id: apply-8-1-apply-planner
    content: "packages/api/src/lib/apply-planner.ts: site.*(broker)→broker.*; device.siteId→device.brokerId; device.siteGroupId→device.siteId"
    status: pending
  - id: apply-8-2-apply-executor
    content: "packages/api/src/lib/apply-executor.ts: same renames as 8.1; createSite op result stored on Broker.controlaiSiteId (not Prisma Site.id)"
    status: pending
  - id: apply-8-3-apply-router
    content: "packages/api/src/routers/apply.ts (~209 siteGroup refs): prisma.siteGroup→prisma.site; prisma.site(broker)→prisma.broker; preserve siteGroupId tRPC input name, alias to internal siteId at handler entry"
    status: pending
  - id: apply-8-4-device-router
    content: "packages/api/src/routers/device.ts: preserve siteGroupId tRPC input name; internal Prisma calls use new names"
    status: pending
  - id: apply-8-5-gateway-router
    content: "packages/api/src/routers/gateway.ts: gw.siteGroupId→gw.siteId; tenantId: gw.siteGroupId in cert revoke→gw.siteId"
    status: pending

  # Section 9 — Tests
  - id: test-9-1-update-existing-tests
    content: "Update apply-planner / apply-executor / apply / dashboard tests to new Prisma model names; fixture strings stay siteGroupId"
    status: pending
  - id: test-9-2-simulator-tests-unchanged
    content: "Verify apps/simulator/src/__tests__/*.test.ts pass with NO edits (HTTP routes / emitter keys / parser sigs preserved)"
    status: pending
  - id: test-9-3-add-new-router-tests
    content: "Add floorPlan.test.ts (CRUD + auth), devicePlacement.test.ts (upsert idempotency + @@unique + cascade), projectDashboard.test.ts (get→upsert round-trip)"
    status: pending

  # Section 10 — Documentation
  - id: doc-10-1-device-signal-discovery-callout
    content: "docs/device-signal-discovery.md: top callout that siteGroupId / /sitegroups/... / SiteGroupInboundEvent are PRESERVED wire names"
    status: pending
  - id: doc-10-2-topic-schema-migration
    content: "docs/topic-schema-migration.md: replace 'SiteGroup carries topicSchemaMode' with 'Site (현장; physical SiteGroup) carries topicSchemaMode'"
    status: pending
  - id: doc-10-3-openspec-project-glossary
    content: "Update openspec/project.md glossary (if it lists model names) to new terminology"
    status: pending

  # Section 11 — OpenSpec deltas
  - id: spec-11-1-site-hierarchy-delta
    content: "Verify openspec/changes/restructure-site-hierarchy/specs/site-hierarchy/spec.md authored (ADDED requirements)"
    status: pending
  - id: spec-11-2-organization-delta
    content: "Verify openspec/changes/restructure-site-hierarchy/specs/organization/spec.md authored (MODIFIED requirements)"
    status: pending
  - id: spec-11-3-openspec-validate-strict
    content: "Run openspec validate restructure-site-hierarchy --strict and fix all errors"
    status: pending

  # Section 12 — Coordination
  - id: coord-12-1-multi-broker-comment
    content: "Add comment in openspec/changes/add-multi-broker-multi-ingest-and-identity-rewrite/tasks.md about Site.driverId now meaning Broker"
    status: pending
  - id: coord-12-2-default-daemon-sandbox-check
    content: "Confirm openspec/changes/add-default-daemon-sandbox tasks contain no conflicting Prisma model refs; createSite op name preserved"
    status: pending

  # Section 13 — Acceptance
  - id: acc-13-1-typecheck
    content: "pnpm typecheck clean across all packages"
    status: pending
  - id: acc-13-2-test
    content: "pnpm test clean across all packages"
    status: pending
  - id: acc-13-3-manual-smoke
    content: "Dev smoke: existing site-group dashboard URL loads; /sitegroups/:id/inbound SSE works; siteGroupToken mints valid JWT; new FloorPlan+DevicePlacement+ProjectDashboard round-trip"
    status: pending
  - id: acc-13-4-openspec-validate-strict-final
    content: "openspec validate restructure-site-hierarchy --strict exits 0"
    status: pending
  - id: acc-13-5-archival-deferred
    content: "Note: archival move to openspec/changes/archive/<date>-restructure-site-hierarchy/ is a SEPARATE PR after deploy"
    status: pending
---

# Plan: Restructure Site Hierarchy

## Background & Research

This change is the single highest-leverage **rename refactor** the system has done: Prisma model names move (SiteGroup→Site, Site→Broker) while **physical table names stay identical** via `@@map`. That decision (Decision 1 in design.md) is what makes the entire migration zero-downtime, zero-data-movement, and 100% wire-compatible.

### Key sources (read these before touching code)
- `openspec/changes/restructure-site-hierarchy/proposal.md` — scope, wire-compat freezes
- `openspec/changes/restructure-site-hierarchy/design.md` — 7 decisions, esp. **Decision 1** (`@@map` indirection), **Decision 2** (`Device.brokerId @map("siteId")` column reuse), **Decision 6** (preserved tokens table), **Decision 7** (hand-authored migration)
- `openspec/changes/restructure-site-hierarchy/tasks.md` — 13 sections / 80 atomic tasks (this plan mirrors them 1:1)
- `openspec/changes/restructure-site-hierarchy/specs/site-hierarchy/spec.md` — ADDED requirements (already authored)
- `openspec/changes/restructure-site-hierarchy/specs/organization/spec.md` — MODIFIED requirements (already authored)
- Existing in-flight: `openspec/changes/add-multi-broker-multi-ingest-and-identity-rewrite/` (tasks reference `Site.driverId` — post-merge those refer to `Broker`)
- Existing in-flight: `openspec/changes/add-default-daemon-sandbox/` (uses `createSite` op string — preserved as daemon contract)

### Code blast radius (confirmed via spec)

| File | Touch type | Notes |
|---|---|---|
| `packages/db/prisma/schema.prisma` | Rewrite (single owner) | All section 1 lives here |
| `packages/db/prisma/migrations/<ts>_restructure_site_hierarchy/migration.sql` | NEW | Hand-authored, CREATE TABLE only |
| `packages/db/prisma/seed.ts` | Edit | Rename Prisma accessors |
| `packages/shared-types/src/{telemetry,validation,index,apply}.ts` | Edit | Aliases only; apply.ts strings UNCHANGED |
| `packages/api/src/routers/siteGroup.ts` → `site.ts` | RENAME | Procedure names preserved |
| `packages/api/src/routers/site.ts` → `broker.ts` | RENAME | Procedure names preserved |
| `packages/api/src/routers/{floorPlan,devicePlacement,projectDashboard}.ts` | NEW | 3 new routers |
| `packages/api/src/routers/{root,stream,apply,device,gateway}.ts` | Edit | apply.ts is the giant (~209 refs) |
| `packages/api/src/lib/{apply-planner,apply-executor}.ts` | Edit | Internal model rewrites |
| `apps/simulator/src/{routes,routes/sitegroup-simulation}.ts` | Edit (additive) | Add /sites/* alias routes; NO file rename |
| `apps/mqtt-bridge/src/{broker-registry,jwt}.ts` | Edit | Prisma accessor only; JWT siteId claim NAME unchanged |
| `apps/stream-service/src/routes.ts` | Edit | Prisma accessor only |
| `apps/web/hooks/use-sitegroup-inbound.ts` | Edit (additive) | Add useSiteInbound alias |
| `apps/web/components/sites/sites-client.tsx`, `apps/web/components/domain/site-form.tsx` | Edit | trpc.site.*→trpc.broker.* |
| `packages/api/src/__tests__/{apply-planner,apply-executor,apply,dashboard}.test.ts` | Edit | Prisma model accessor renames |
| `packages/api/src/routers/__tests__/{floorPlan,devicePlacement,projectDashboard}.test.ts` | NEW | Three new test files |
| `docs/{device-signal-discovery,topic-schema-migration}.md` | Edit | Doc clarifications only |
| `openspec/changes/restructure-site-hierarchy/` | Validate | Deltas already authored |
| `openspec/changes/add-multi-broker-multi-ingest-and-identity-rewrite/tasks.md` | Edit (comment) | Single coordination comment |

### Critical risk areas (re-emphasize)

1. **`@@map` correctness** — every renamed model MUST carry the `@@map("OldTableName")` annotation; every renamed FK column MUST carry `@map("oldColumnName")`. Skip one and `prisma migrate diff` will demand `ALTER TABLE` SQL we do NOT want.
2. **`Device.brokerId @map("siteId")` + `Device.siteId @map("siteGroupId")` column reuse** — this is the cleverest part of Decision 2. The Prisma client now exposes two FK fields that map to two physical columns that EXIST today. Zero backfill. Easy to misorder: double-check the mapping by reading `information_schema.columns` post-migration (task `mig-2-4-verify-physical-columns`).
3. **`prisma migrate diff` must emit empty** after migration applied (task `mig-2-3-verify-empty-diff`). If non-empty, the migration SQL is wrong or schema declarations diverge from real DB.
4. **Wire-compat aliases coverage** — the Decision 6 table lists 9 preserved identifiers across HTTP, tRPC, JWT, wire JSON, internal event/metric/function names. The simulator section (5.3) explicitly forbids renaming `reconcileSiteGroup`, the `siteGroupInbound:` event prefix, the Prometheus `siteGroupId` label, and the rate-limiter bucket key. **Adding** new aliases (`/sites/...`, `siteToken`, `SiteInboundEvent`, `useSiteInbound`) is mandatory; **removing or renaming** existing wire names is forbidden in this change.
5. **`apply.ts` ~209 references** — single biggest file. Section 8.3 owns it exclusively. The handler must alias tRPC input `siteGroupId` → internal `siteId` at the top of each procedure so the rest of the body uses the new Prisma names without churn at the wire surface.
6. **tRPC namespace `site` collision** — the root.ts has TWO concepts that wanted to be `site`: the new 현장 router (formerly siteGroup) and the OLD broker router (formerly site). Decision: new `site` wins; old broker router is ONLY accessible as `broker`. Task 4.7 must NOT add `site: brokerRouter` alias. Task 4.8 verifies no browser code depends on old `trpc.site.*` for broker CRUD.
7. **`apply.ts` op.kind strings (`createSite`, `bindDeviceSite`, etc.)** are NOT Prisma names — they're daemon API contract strings. DO NOT rename them. Section 3.4 calls this out explicitly.
8. **JWT payload field `siteGroupId`** — wire contract. The new `siteToken` procedure mints the SAME JWT shape (same `siteGroupId` claim name). Section 4.9 and the test in 13.3.

### Notable code snippets (paste-in references for coder agents)

Top-of-file schema comment template (task 1.1):
```prisma
// =============================================================================
// IMPORTANT: Prisma model names vs physical table names
// =============================================================================
// Model `Site`   → physical table `SiteGroup` (via @@map)  ← the 현장 / subproject
// Model `Broker` → physical table `Site`      (via @@map)  ← the broker tenant
// FK column `Device.siteGroupId`  is exposed as Prisma field `Device.siteId`
// FK column `Device.siteId`       is exposed as Prisma field `Device.brokerId`
// See: openspec/changes/restructure-site-hierarchy/design.md (Decision 1, 2)
// =============================================================================
```

Renamed models (task 1.2, 1.3, 1.4):
```prisma
model Site {              // was SiteGroup
  id String @id @default(cuid())
  // ... existing fields ...
  brokers    Broker[]
  floorPlans FloorPlan[]
  dashboard  Dashboard?
  @@map("SiteGroup")
}

model Broker {            // was Site
  id     String @id @default(cuid())
  siteId String @map("siteGroupId")
  // ... broker/cert/tenant fields unchanged ...
  site   Site   @relation(fields: [siteId], references: [id], onDelete: Cascade)
  @@map("Site")
}

model Device {
  deviceKey String  @id @default(cuid())
  siteId    String  @map("siteGroupId")  // → Site (현장)
  brokerId  String? @map("siteId")        // → Broker (reuses existing column!)
  site      Site    @relation(fields: [siteId], references: [id], onDelete: Cascade)
  broker    Broker? @relation(fields: [brokerId], references: [id], onDelete: SetNull)
  // ...
}
```

New tables (task 1.7-1.10, mirror design.md):
```prisma
model FloorPlan {
  id             String        @id @default(cuid())
  siteId         String        // FRESH column — no @map; FK to Site
  name           String
  kind           FloorPlanKind @default(PLAN)
  imageUrl       String?
  imageWidth     Int?
  imageHeight    Int?
  realWorldUnit  String        @default("PX")  // 'PX'|'M'|'MM'|'CM'
  realWorldScale Float?
  createdAt      DateTime      @default(now())
  updatedAt      DateTime      @updatedAt
  site           Site          @relation(fields: [siteId], references: [id], onDelete: Cascade)
  placements     DevicePlacement[]
  @@index([siteId])
}

enum FloorPlanKind { PLAN  SECTION  ELEVATION  OTHER }

model DevicePlacement {
  id          String   @id @default(cuid())
  floorPlanId String
  deviceKey   String
  x           Float
  y           Float
  rotation    Float    @default(0)
  layer       Int      @default(0)
  notes       String?
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt
  floorPlan   FloorPlan @relation(fields: [floorPlanId], references: [id], onDelete: Cascade)
  device      Device    @relation(fields: [deviceKey], references: [deviceKey], onDelete: Cascade)
  @@unique([floorPlanId, deviceKey])
  @@index([deviceKey])
}

model ProjectDashboard {
  id        String   @id @default(cuid())
  projectId String   @unique
  layout    Json     @default("[]")
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt
  project   Project  @relation(fields: [projectId], references: [id], onDelete: Cascade)
}
```

Migration SQL skeleton (task 2.2) — see design.md Decision 7 for the full hand-authored SQL. Use `siteId` (NOT the placeholder `siteGroupId_FOR_FLOORPLAN`) as the FloorPlan FK column name since it's a fresh table.

Root router registration shape (task 4.7):
```ts
export const appRouter = createTRPCRouter({
  // ... unchanged routers ...
  site:             siteRouter,             // was siteGroup
  broker:           brokerRouter,           // was site
  floorPlan:        floorPlanRouter,        // NEW
  devicePlacement:  devicePlacementRouter,  // NEW
  projectDashboard: projectDashboardRouter, // NEW
  siteGroup:        siteRouter,             // ALIAS — back-compat
  // NOTE: do NOT add `site: brokerRouter` — would shadow new site router
});
```

## Testing Plan

**Test-first per TDD policy.** Section 9 tasks must complete in this order:

- [ ] `test-9-3-add-new-router-tests`: scaffold floorPlan / devicePlacement / projectDashboard test files with failing assertions BEFORE writing the routers in Wave 2. (Tests will compile-fail until routers exist; that's the point.)
- [ ] `test-9-1-update-existing-tests`: update apply-planner / apply-executor / apply / dashboard tests to new Prisma model names. Run BEFORE Wave 2 begins so they fail in a predictable way, then go green as routers land.
- [ ] `test-9-2-simulator-tests-unchanged`: simulator tests stay byte-identical. Confirm they pass at end of Wave 1 (post-schema, pre-router) AND at end of Wave 4. If they fail at Wave 1 something in section 5 (additive routes) regressed.
- [ ] `acc-13-1-typecheck`: `pnpm typecheck` clean across all packages
- [ ] `acc-13-2-test`: `pnpm test` clean across all packages
- [ ] `acc-13-3-manual-smoke`: dev smoke — site-group dashboard URL loads; SSE works; siteGroupToken mints valid JWT; new FloorPlan + DevicePlacement + ProjectDashboard round-trip
- [ ] `acc-13-4-openspec-validate-strict-final`: `openspec validate restructure-site-hierarchy --strict` exits 0

## Implementation Plan

Implementation tasks mirror the 80-atomic-task list (frontmatter `todos[]`). Tick boxes here as work lands; flip `todos[].status` in the frontmatter in lockstep.

### Section 1 — Schema (schema.prisma — single owner)
- [ ] `schema-1-1-header-comment`
- [ ] `schema-1-2-rename-sitegroup-to-site`
- [ ] `schema-1-3-rename-site-to-broker`
- [ ] `schema-1-4-device-rename`
- [ ] `schema-1-5-gateway-rename`
- [ ] `schema-1-6-other-models-rename`
- [ ] `schema-1-7-add-floorplan-model`
- [ ] `schema-1-8-add-floorplankind-enum`
- [ ] `schema-1-9-add-deviceplacement-model`
- [ ] `schema-1-10-add-projectdashboard-model`
- [ ] `schema-1-11-site-backrelations`
- [ ] `schema-1-12-project-backrelation`

### Section 2 — Migration
- [ ] `mig-2-1-create-migration-dir`
- [ ] `mig-2-2-handauthored-sql`
- [ ] `mig-2-3-verify-empty-diff`
- [ ] `mig-2-4-verify-physical-columns`
- [ ] `mig-2-5-update-seed`

### Section 3 — Shared-types
- [ ] `st-3-1-siteinbound-alias`
- [ ] `st-3-2-reexport-index`
- [ ] `st-3-3-rename-zod-with-aliases`
- [ ] `st-3-4-apply-ops-unchanged`

### Section 4 — tRPC routers
- [ ] `rt-4-1-rename-sitegroup-router`
- [ ] `rt-4-2-update-input-schemas`
- [ ] `rt-4-3-rename-site-to-broker-router`
- [ ] `rt-4-4-create-floorplan-router`
- [ ] `rt-4-5-create-deviceplacement-router`
- [ ] `rt-4-6-create-projectdashboard-router`
- [ ] `rt-4-7-update-root-registration`
- [ ] `rt-4-8-verify-no-trpc-site-broker-calls`
- [ ] `rt-4-9-stream-sitetoken-alias`

### Section 5 — Simulator (additive only)
- [ ] `sim-5-1-add-sites-inbound-route`
- [ ] `sim-5-2-add-sites-simulation-route`
- [ ] `sim-5-3-add-wirecompat-comments`
- [ ] `sim-5-4-no-changes-manager-files`

### Section 6 — apps/web
- [ ] `web-6-1-add-usesiteinbound-alias`
- [ ] `web-6-2-update-sites-client-to-broker`
- [ ] `web-6-3-verify-trpc-sitegroup-calls`
- [ ] `web-6-4-verify-nextjs-routes`

### Section 7 — Other apps
- [ ] `other-7-1-mqtt-bridge-broker-registry`
- [ ] `other-7-2-stream-service-routes`

### Section 8 — Apply pipeline
- [ ] `apply-8-1-apply-planner`
- [ ] `apply-8-2-apply-executor`
- [ ] `apply-8-3-apply-router`
- [ ] `apply-8-4-device-router`
- [ ] `apply-8-5-gateway-router`

### Section 9 — Tests
- [ ] `test-9-1-update-existing-tests`
- [ ] `test-9-2-simulator-tests-unchanged`
- [ ] `test-9-3-add-new-router-tests`

### Section 10 — Documentation
- [ ] `doc-10-1-device-signal-discovery-callout`
- [ ] `doc-10-2-topic-schema-migration`
- [ ] `doc-10-3-openspec-project-glossary`

### Section 11 — OpenSpec deltas
- [ ] `spec-11-1-site-hierarchy-delta`
- [ ] `spec-11-2-organization-delta`
- [ ] `spec-11-3-openspec-validate-strict`

### Section 12 — Coordination
- [ ] `coord-12-1-multi-broker-comment`
- [ ] `coord-12-2-default-daemon-sandbox-check`

### Section 13 — Acceptance
- [ ] `acc-13-1-typecheck`
- [ ] `acc-13-2-test`
- [ ] `acc-13-3-manual-smoke`
- [ ] `acc-13-4-openspec-validate-strict-final`
- [ ] `acc-13-5-archival-deferred`

## Delegation Notes

### Topological dependency graph (across the 13 task sections)

```
                    ┌──────────────────────────────────────────┐
                    │   Wave 0: foundational, blocking         │
                    └──────────────────────────────────────────┘
                              ┌──────────────┐
                              │  S1 Schema   │  (single coder, single file)
                              └──────┬───────┘
                                     │
       ┌──────────────────┬──────────┼──────────┬──────────────────┐
       │                  │          │          │                  │
       ▼                  ▼          ▼          ▼                  ▼
  ┌────────┐        ┌──────────┐  ┌────────┐  ┌────────┐    ┌──────────┐
  │ S2 Mig │        │ S3 Types │  │ S5 Sim │  │ S10 Doc│    │ S12 Coord│
  │ +seed  │        │ (aliases)│  │ (alias)│  │ (text) │    │ (comments)│
  └───┬────┘        └────┬─────┘  └────────┘  └────────┘    └──────────┘
      │                  │
      │                  ▼     ◄── Wave 2 starts here (after S3 ready for S4) ──
      │             ┌─────────────────────────────────────────────────┐
      │             │ S4 tRPC routers  + S7 Other apps + S8 Apply ppln │
      │             │ (all file-disjoint, parallelizable per file)     │
      │             └────────────────────┬─────────────────────────────┘
      │                                  │
      └───────────────────┐              │
                          ▼              ▼
                    ┌─────────────────────────┐
                    │ S4.7 root.ts + S4.8 vfy │  (serialization point)
                    └────────────┬────────────┘
                                 │
                                 ▼
                    ┌─────────────────────────┐
                    │ S6 apps/web (uses 4.3)  │
                    └────────────┬────────────┘
                                 │
                                 ▼
                    ┌─────────────────────────┐
                    │ S9 Tests (write 9.3 EARLY for TDD; 9.1 follows 4+8) │
                    └────────────┬────────────┘
                                 │
                                 ▼
                    ┌─────────────────────────┐
                    │ S11 + S13 Acceptance    │
                    └─────────────────────────┘
```

### Batch 1 (Wave 0 — single foundational coder)
- [ ] Coder A: **Section 1 entire** — owns `packages/db/prisma/schema.prisma` exclusively → files: `packages/db/prisma/schema.prisma`

### Batch 2 (Wave 1 — parallel, runs after Batch 1 lands)
- [ ] Coder B: **Section 2 Migration + 2.5 seed** → files: `packages/db/prisma/migrations/<ts>_restructure_site_hierarchy/migration.sql`, `packages/db/prisma/seed.ts`
- [ ] Coder C: **Section 3 Shared-types** → files: `packages/shared-types/src/telemetry.ts`, `packages/shared-types/src/validation.ts`, `packages/shared-types/src/index.ts`, `packages/shared-types/src/apply.ts` (no-op verification)
- [ ] Coder D: **Section 5 Simulator additive** → files: `apps/simulator/src/routes.ts`, `apps/simulator/src/routes/sitegroup-simulation.ts` (+ comment-only edits to manager.ts, boot-reconcile.ts, lifecycle-listener.ts, cbor-codec.ts, types.ts per 5.3)
- [ ] Coder E: **Section 10 Documentation** → files: `docs/device-signal-discovery.md`, `docs/topic-schema-migration.md`, `openspec/project.md`
- [ ] Coder F: **Section 12 Coordination comments** → files: `openspec/changes/add-multi-broker-multi-ingest-and-identity-rewrite/tasks.md` (read-only check on `openspec/changes/add-default-daemon-sandbox/`)
- [ ] Coder G: **Section 9.3 NEW test scaffolds (TDD-first)** → files: `packages/api/src/routers/__tests__/floorPlan.test.ts`, `devicePlacement.test.ts`, `projectDashboard.test.ts`

### Batch 3 (Wave 2 — parallel router + app + apply work; runs after Batch 1+2)
Strict file-disjoint boundaries — never assign the same file twice.
- [ ] Coder H: **Section 4.1 + 4.2** → files: `packages/api/src/routers/siteGroup.ts` → rename to `packages/api/src/routers/site.ts`
- [ ] Coder I: **Section 4.3** → files: `packages/api/src/routers/site.ts` → rename to `packages/api/src/routers/broker.ts`
- [ ] Coder J: **Section 4.4** → files: `packages/api/src/routers/floorPlan.ts` (NEW)
- [ ] Coder K: **Section 4.5** → files: `packages/api/src/routers/devicePlacement.ts` (NEW)
- [ ] Coder L: **Section 4.6** → files: `packages/api/src/routers/projectDashboard.ts` (NEW)
- [ ] Coder M: **Section 4.9** → files: `packages/api/src/routers/stream.ts`
- [ ] Coder N: **Section 8.1** → files: `packages/api/src/lib/apply-planner.ts`
- [ ] Coder O: **Section 8.2** → files: `packages/api/src/lib/apply-executor.ts`
- [ ] Coder P: **Section 8.3 (LARGE ~209 refs)** → files: `packages/api/src/routers/apply.ts` (sole owner)
- [ ] Coder Q: **Section 8.4** → files: `packages/api/src/routers/device.ts`
- [ ] Coder R: **Section 8.5** → files: `packages/api/src/routers/gateway.ts`
- [ ] Coder S: **Section 7.1** → files: `apps/mqtt-bridge/src/broker-registry.ts`, `apps/mqtt-bridge/src/jwt.ts`
- [ ] Coder T: **Section 7.2** → files: `apps/stream-service/src/routes.ts`
- [ ] Coder U: **Section 9.1 update existing tests** → files: `packages/api/src/__tests__/apply-planner.test.ts`, `apply-executor.test.ts`, `apply.test.ts`, `dashboard.test.ts`

### Batch 4 (Wave 3 — serialization point; runs after Batch 3)
- [ ] Coder V: **Section 4.7 + 4.8 root registration** → files: `packages/api/src/root.ts` (sole owner — depends on all routers from Batch 3)

### Batch 5 (Wave 4 — apps/web; runs after Batch 4)
- [ ] Coder W: **Section 6.1** → files: `apps/web/hooks/use-sitegroup-inbound.ts`
- [ ] Coder X: **Section 6.2** → files: `apps/web/components/sites/sites-client.tsx`, `apps/web/components/domain/site-form.tsx`
- [ ] Coder Y: **Section 6.3 + 6.4 verifications** → read-only grep across `apps/web/`

### Batch 6 (Wave 5 — final verification, serial)
- [ ] Coder Z: **Section 9.2 simulator tests pass unchanged**, **Section 11.3 openspec validate**, **Section 13.1 typecheck**, **Section 13.2 test**, **Section 13.3 manual smoke**, **Section 13.4 openspec validate final**, **Section 13.5 acknowledge archival deferred**

### Dependencies (why this order)

1. **Schema (1) is the foundation.** Every Prisma client invocation in sections 4/6/7/8/9 calls renamed accessors. Schema must land before any of them compile.
2. **Migration (2) depends on Schema (1)** — the `prisma migrate diff` check (2.3) requires the schema declarations to compare against.
3. **Shared-types (3) is structurally independent** of Schema but logically pairs with Section 4 (routers use the renamed Zod schemas). Run in Wave 1 to unblock Wave 2.
4. **Simulator (5), Docs (10), Coordination (12)** are wire-additive only — they don't touch Prisma names. Pure parallel.
5. **Routers (4.1-4.6, 4.9), Other apps (7), Apply pipeline (8)** all consume new Prisma names. After Schema (1) lands they're file-disjoint and fully parallel.
6. **Root.ts (4.7)** imports all routers — serialization point at end of Wave 2.
7. **apps/web (6.2)** depends on the broker router rename (4.3) existing — Wave 3.
8. **Tests (9)** — TDD policy: write new router tests (9.3) in Wave 1 EARLY (failing), let them go green as routers land in Wave 2. Existing test updates (9.1) ride alongside Wave 2 file-disjoint. Simulator tests (9.2) verified twice (post-Wave 1 sanity, post-Wave 5 acceptance).
9. **Section 11 OpenSpec validate (11.3)** is final because the spec deltas are already authored — only the validation needs the implementation to demonstrate alignment.
10. **Section 13 Acceptance** is the last wave — typecheck/test/smoke/validate.

### Risk areas (callouts for coders)

1. **`@@map` coverage check.** After Coder A finishes Section 1, before unblocking Wave 1, manually inspect schema.prisma to confirm EVERY renamed model has `@@map(...)` and EVERY renamed FK column has `@map(...)`. The cost of a missing annotation = an `ALTER TABLE` in the migration = a non-empty `prisma migrate diff` = wire-breakage risk.
2. **Migration empty-diff verification (2.3) is the gate.** If `prisma migrate diff` emits ANY SQL, do NOT proceed to Wave 2. Diagnose the schema-vs-DB mismatch first.
3. **Device column reuse (Decision 2)** — the trickiest line in the schema. `Device.brokerId @map("siteId")` and `Device.siteId @map("siteGroupId")` MUST be correct. Verify with `information_schema.columns` post-migration (task 2.4).
4. **`apply.ts` (Coder P) is large** — give this coder exclusive ownership; do NOT let any other coder touch this file in Wave 2. Coordinate via the file boundary.
5. **`apply.ts` op.kind string preservation** — Coder P must NOT rename `createSite`, `updateSite`, `bindDeviceSite`, `bindDeviceSiteDescendants` string literals. They're daemon API contract strings, not Prisma names. Coder C (Section 3.4) flags this in shared-types/apply.ts.
6. **tRPC namespace `site` collision** — Coder V (Section 4.7) must NOT add `site: brokerRouter` alias. Old broker CRUD is accessible only as `trpc.broker.*` after this change. Coder X (Section 6.2) handles the corresponding web migration.
7. **JWT payload field `siteGroupId`** stays — Coder M (Section 4.9) builds `siteToken` as an alias that mints the EXACT same JWT shape. Test in 13.3.
8. **Simulator additive-only constraint** — Coder D (Section 5) must NOT rename ANY existing identifier in simulator. Only ADD `/sites/...` routes and `// preserved for wire-compat` comments. Verified by Section 9.2 (tests pass unchanged).
9. **Backward-compat alias coverage.** At end of Wave 5, before declaring done, audit:
   - tRPC: `appRouter.siteGroup` works → maps to siteRouter
   - HTTP: `GET /sitegroups/:id/inbound` and `POST /sitegroups/:siteGroupId/simulation` work (primary)
   - HTTP: `GET /sites/:id/inbound` and `POST /sites/:siteId/simulation` work (new alias)
   - Types: `SiteGroupInboundEvent` (canonical) + `SiteInboundEvent` (alias) both exported
   - Hooks: `useSiteGroupInbound` (canonical) + `useSiteInbound` (alias) both exported
   - Zod: old `*SiteGroup*Schema` names and old `*Site*Schema` names both still importable
10. **Coordination with in-flight changes.** Coder F (12.1) adds the comment to `add-multi-broker-multi-ingest-and-identity-rewrite/tasks.md`. Coder F (12.2) read-only verifies `add-default-daemon-sandbox` has no Prisma model-name refs that break. Do NOT edit unmerged change tasks beyond the one comment.

## Done Criteria

- [ ] All `todos[]` in frontmatter are `status: done` and matching body checkboxes are `[x]`
- [ ] `pnpm typecheck` clean across all packages (`acc-13-1`)
- [ ] `pnpm test` clean across all packages, including new floorPlan/devicePlacement/projectDashboard router tests (`acc-13-2`)
- [ ] `prisma migrate diff` returns empty after migration applied (`mig-2-3`)
- [ ] `information_schema.columns` confirms `Device.siteGroupId` and `Device.siteId` physical column names unchanged (`mig-2-4`)
- [ ] Dev smoke: existing site-group dashboard URL loads; `/sitegroups/:id/inbound` SSE works; `siteGroupToken` mints valid JWT; new FloorPlan + DevicePlacement + ProjectDashboard round-trip via new tRPC routers (`acc-13-3`)
- [ ] Backward-compat alias audit (per Risk Area #9 above) all green
- [ ] `openspec validate restructure-site-hierarchy --strict` exits 0 (`acc-13-4`)
- [ ] OpenSpec change is **NOT** archived in this PR — archival is a separate PR after deploy (`acc-13-5`)

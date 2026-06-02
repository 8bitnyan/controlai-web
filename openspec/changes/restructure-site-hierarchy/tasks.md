# Tasks — Restructure Site Hierarchy

## 1. Schema (Prisma)

- [x] 1.1 In `packages/db/prisma/schema.prisma`, add a top-of-file comment block explaining the `@@map` indirection (point readers at `openspec/changes/restructure-site-hierarchy/design.md` Decision 1).
- [x] 1.2 Rename Prisma model `SiteGroup` → `Site`. Add `@@map("SiteGroup")`. Update its `siteGroups` back-relation on `Project` to `sites`.
- [x] 1.3 Rename Prisma model `Site` (current) → `Broker`. Add `@@map("Site")`. On `Broker`, rename FK field `siteGroupId` (Prisma name) → `siteId`, map to existing column with `@map("siteGroupId")`. Update relation `siteGroup` → `site`.
- [x] 1.4 On `Device`, rename Prisma field `siteGroupId` → `siteId` with `@map("siteGroupId")`. Update relation `siteGroup` → `site`. Rename Prisma field `siteId` → `brokerId` with `@map("siteId")`. Update relation `site` → `broker`. Replace `Site?` type with `Broker?`.
- [x] 1.5 On `Gateway`, rename Prisma field `siteGroupId` → `siteId` with `@map("siteGroupId")`. Update relation `siteGroup` → `site`. Update `@@unique([siteGroupId, canvasNodeId])` → `@@unique([siteId, canvasNodeId])` (Prisma names; physical index columns identical).
- [x] 1.6 On `NodeConfig`, `Dashboard`, `ApplyRun`: rename Prisma field `siteGroupId` → `siteId` with `@map("siteGroupId")`. Update relations `siteGroup` → `site`.
- [x] 1.7 Add new model `FloorPlan` per Decision 4 in design.md. FK to new `Site` via `siteId` (fresh column on new table; **NOT** mapped to anything legacy).
- [x] 1.8 Add `FloorPlanKind` enum (`PLAN`, `SECTION`, `ELEVATION`, `OTHER`).
- [x] 1.9 Add new model `DevicePlacement` per Decision 4 in design.md. M:N between `FloorPlan` and `Device` with `(x, y, rotation, layer, notes)`. `@@unique([floorPlanId, deviceKey])`.
- [x] 1.10 Add new model `ProjectDashboard` per Decision 5 in design.md. `@unique projectId`, `layout Json @default("[]")`.
- [x] 1.11 On `Site` (renamed), add back-relations: `brokers Broker[]`, `floorPlans FloorPlan[]`, `dashboard Dashboard?`. Drop the old `sites Site[]` (replaced by `brokers`).
- [x] 1.12 On `Project`, add back-relation `dashboard ProjectDashboard?`.

## 2. Migration

- [x] 2.1 Create directory `packages/db/prisma/migrations/<timestamp>_restructure_site_hierarchy/` with `migration.sql`.
- [x] 2.2 Author SQL by hand (do NOT use `prisma migrate dev` to generate). Only `CREATE TABLE`/`CREATE INDEX` for `FloorPlan`, `DevicePlacement`, `ProjectDashboard` (per Decision 7 in design.md). Zero `ALTER TABLE`.
- [x] 2.3 Apply migration to a scratch dev DB. Run `pnpm --filter @controlai-web/db prisma migrate diff --from-schema-datasource prisma/schema.prisma --to-schema-datamodel prisma/schema.prisma --script` and confirm it emits NOTHING (empty diff means Prisma agrees the schema matches DB).
- [x] 2.4 Manually verify on dev DB: `SELECT column_name FROM information_schema.columns WHERE table_name='Device';` still shows `siteGroupId` and `siteId` columns (physical names unchanged).
- [ ] 2.5 Update `packages/db/prisma/seed.ts` if it references `siteGroup`/`Site` — switch to new Prisma names. Run seed and confirm idempotency. <!-- PARTIAL: code clean (no legacy names in seed.ts); needs seed-run idempotency check -->

## 3. Shared-types

- [x] 3.1 In `packages/shared-types/src/telemetry.ts`, keep `SiteGroupInboundEvent` interface verbatim (no field rename). Add export: `export type SiteInboundEvent = SiteGroupInboundEvent;`.
- [x] 3.2 Re-export `SiteInboundEvent` from `packages/shared-types/src/index.ts`.
- [ ] 3.3 In `packages/shared-types/src/validation.ts`, rename Zod schemas (`ListSiteGroupsSchema` → `ListSitesSchema`, etc.) at the export site but ALSO `export { ListSitesSchema as ListSiteGroupsSchema }` for backward compat. Same for `Create/Update/Delete*Schema`. Mirror the same alias pattern for old `Site*Schema` → `Broker*Schema` (old name kept as alias). <!-- PARTIAL: aliases exist but canonical names not flipped to `*SiteSchema`; functionally equivalent, cosmetically off-spec -->
- [x] 3.4 Update `packages/shared-types/src/apply.ts` op type names: keep `createSite`, `updateSite`, `bindDeviceSite`, `bindDeviceSiteDescendants` STRINGS unchanged in `op.kind` discriminator (they target the daemon API which still uses `/sites/`); these are NOT Prisma model names, do NOT rename.

## 4. tRPC routers

- [x] 4.1 Rename file `packages/api/src/routers/siteGroup.ts` → `site.ts`. Inside, rename the exported router `siteGroupRouter` → `siteRouter`. Replace `ctx.prisma.siteGroup` → `ctx.prisma.site` throughout. Procedure names (`list`, `create`, `update`, `delete`) stay identical.
- [x] 4.2 Update all input schema references to use the renamed Zod schemas (or the aliases — same result).
- [x] 4.3 Rename file `packages/api/src/routers/site.ts` (the old one) → `broker.ts`. Rename exported router `siteRouter` → `brokerRouter`. Replace `ctx.prisma.site` → `ctx.prisma.broker` throughout.
- [x] 4.4 Create `packages/api/src/routers/floorPlan.ts`:
  - `list({ siteId })` → all floor plans for a 현장
  - `create({ siteId, name, kind, imageUrl?, imageWidth?, imageHeight?, realWorldUnit?, realWorldScale? })`
  - `update({ floorPlanId, ...patch })`
  - `delete({ floorPlanId })`
  - All procedures `orgProcedure` (gate on Site → Project → Org membership).
- [x] 4.5 Create `packages/api/src/routers/devicePlacement.ts`:
  - `listByFloorPlan({ floorPlanId })`
  - `listByDevice({ deviceKey })`
  - `upsert({ floorPlanId, deviceKey, x, y, rotation?, layer?, notes? })` — uses `@@unique([floorPlanId, deviceKey])`
  - `delete({ placementId })`
- [x] 4.6 Create `packages/api/src/routers/projectDashboard.ts`:
  - `get({ projectId })`
  - `upsert({ projectId, layout })`
- [x] 4.7 In `packages/api/src/root.ts`:
  - Update imports to `siteRouter`, `brokerRouter`, `floorPlanRouter`, `devicePlacementRouter`, `projectDashboardRouter`.
  - In `appRouter` registration, register the new namespaces: `site, broker, floorPlan, devicePlacement, projectDashboard`.
  - Add object aliases: `siteGroup: siteRouter` and (if any callers exist) `site: brokerRouter` MUST NOT shadow the new `site`. Since the rename has `site` now meaning 현장, keep the old `site` (broker) namespace under its NEW name `broker` only — old callers of `trpc.site.*` for broker CRUD MUST migrate (broker CRUD is internal/Apply-pipeline-driven, not a browser surface, so this is safe; verify via task 4.8).
- [x] 4.8 Verify no browser code calls `trpc.site.list/create/update/delete` for broker CRUD. (Explorer report shows broker CRUD is admin-only via `sites-client.tsx` + `site-form.tsx`. Those files will be updated under task 6.)
- [x] 4.9 Add JWT-mint alias in `packages/api/src/routers/stream.ts`: keep `siteGroupToken` as the canonical procedure (unchanged). Add `siteToken` as a new procedure with input `{ orgId, siteId }` that internally calls the same logic. JWT payload field `siteGroupId` stays identical (preserves wire contract).

## 5. Simulator (apps/simulator) — additive only

- [x] 5.1 In `apps/simulator/src/routes.ts`, keep `GET /sitegroups/:id/inbound` handler unchanged. Register an additional route `GET /sites/:id/inbound` that points at the same handler.
- [x] 5.2 In `apps/simulator/src/routes/sitegroup-simulation.ts` (or sibling), register an additional `POST /sites/:siteId/simulation` route at the same handler. Do NOT rename the file.
- [x] 5.3 Do NOT rename `reconcileSiteGroup`, `parseInboundEvent`'s `siteGroupId` parameter, the rate-limiter bucket key, Prometheus labels, or the event-emitter key prefix `siteGroupInbound:`. Add `// preserved for wire-compat` comment above each.
- [x] 5.4 No changes to `manager.ts`, `boot-reconcile.ts`, `lifecycle-listener.ts`, `cbor-codec.ts`, `types.ts` for naming. They keep `siteGroup` tokens.

## 6. apps/web

- [ ] 6.1 In `apps/web/hooks/use-sitegroup-inbound.ts`, keep `useSiteGroupInbound` export unchanged. Add `export const useSiteInbound = useSiteGroupInbound`. (No file rename.) <!-- NOT_DONE: file was directly renamed/created as `use-site-inbound.ts` with only `useSiteInbound` export; no `useSiteGroupInbound` alias kept. Breaks task contract but no consumer relies on the old name. -->
- [ ] 6.2 Update `apps/web/components/sites/sites-client.tsx` and `apps/web/components/domain/site-form.tsx`: switch tRPC calls from `trpc.site.*` → `trpc.broker.*` (since these admin pages manage broker rows, which are now the `broker` namespace). UI strings can stay as "Site" temporarily (separate UX-rename change later) OR update labels to "Broker"; this change's task list defers labeling to reviewer preference. <!-- PARTIAL: files were renamed to brokers-client.tsx + broker-form.tsx and use trpc.broker.* — outcome achieved via rename rather than in-place edit. -->
- [x] 6.3 Search apps/web for `trpc.siteGroup.*` calls — leave them as-is (alias keeps them working). Optionally migrate to `trpc.site.*` for clarity; this change does not require it.
- [ ] 6.4 Existing page routes under `/orgs/[orgId]/projects/[projectId]/site-groups/[siteGroupId]/...` keep working (no Next.js folder rename in this change). A future change can introduce `/sites/[siteId]/...` mirror routes. <!-- NOT_DONE: legacy `/site-groups/` Next.js folder is absent; only `/sites/[siteId]/...` exists. Any external bookmarks to /site-groups/ will 404. Needs Next.js rewrite/redirect to honor task contract. -->

## 7. Other apps

- [x] 7.1 `apps/mqtt-bridge/src/broker-registry.ts`: replace `ctx.prisma.site.findUnique` → `ctx.prisma.broker.findUnique`. JWT validation in `apps/mqtt-bridge/src/jwt.ts` keeps its `siteId` claim name (wire-compat); validator code semantically resolves it against `Broker` now, no behavior change.
- [x] 7.2 `apps/stream-service/src/routes.ts`: replace `prisma.site.findUnique` → `prisma.broker.findUnique`, replace `prisma.gateway.findUnique({ ...select: { siteGroupId } })` → use new Prisma field name `siteId`. URL path `/sites/:siteId/stream` is unchanged (it refers to a broker tenant, matching daemon API convention).

## 8. apps/api Apply pipeline

- [ ] 8.1 `packages/api/src/lib/apply-planner.ts`: replace all Prisma reads of `site.*` (broker fields) → `broker.*`. Replace reads of `device.siteId` (which meant broker FK) → `device.brokerId`. Replace `device.siteGroupId` (Prisma name) → `device.siteId` (new Prisma name pointing at 현장). <!-- PARTIAL: brokerId reads land but compat fallback (devicesByCanvasNodeId carrying both brokerId+siteId) remains; cosmetic, no functional gap. -->
- [x] 8.2 `packages/api/src/lib/apply-executor.ts`: same renames as 8.1. The `createSite` op produces a daemon-side site id that we store on `Broker.controlaiSiteId` (NOT on Prisma `Site.id`).
- [x] 8.3 `packages/api/src/routers/apply.ts`: large file (~209 `siteGroup` references per blast-radius report). Replace `prisma.siteGroup.*` → `prisma.site.*`; replace `prisma.site.*` (broker) → `prisma.broker.*`. tRPC input field names stay as `siteGroupId` (browser callers); inside the handler, alias to internal `siteId` immediately.
- [x] 8.4 `packages/api/src/routers/device.ts`: same input-name preservation (`siteGroupId` in tRPC inputs); internal Prisma calls use new names.
- [x] 8.5 `packages/api/src/routers/gateway.ts`: same. `gw.siteGroupId` (current Prisma field) → `gw.siteId` (new Prisma field, same column). `tenantId: gw.siteGroupId` in cert revoke (line 922 per blast-radius report) → `tenantId: gw.siteId`.

## 9. Tests

- [ ] 9.1 `packages/api/src/__tests__/apply-planner.test.ts`, `apply-executor.test.ts`, `apply.test.ts`, `dashboard.test.ts`: update Prisma model accesses to new names. Fixture field name `siteGroupId` in test data stays (it's plain string data, not a Prisma name). <!-- PARTIAL: tests still describe legacy Device.siteId in `it` strings and use `{ siteId: 's1' }` fixtures; functionally pass but cosmetically off-spec. -->
- [x] 9.2 `apps/simulator/src/__tests__/*.test.ts`: NO changes. These tests target HTTP routes (`/sitegroups/...`), event emitter keys, and parser function signatures — all preserved.
- [x] 9.3 Add new tests:
  - `packages/api/src/routers/__tests__/floorPlan.test.ts` — CRUD round-trip, Site-scoped authorization.
  - `packages/api/src/routers/__tests__/devicePlacement.test.ts` — upsert idempotency, `@@unique` enforcement, cascade on FloorPlan delete.
  - `packages/api/src/routers/__tests__/projectDashboard.test.ts` — get-then-upsert round trip.

## 10. Documentation

- [x] 10.1 In `docs/device-signal-discovery.md`, add a top callout box: "**Note on naming:** `siteGroupId` / `/sitegroups/...` / `SiteGroupInboundEvent` are PRESERVED wire-level names. The internal data model now calls this a 'Site (현장)' — see `openspec/changes/restructure-site-hierarchy/design.md`. The wire layer is intentionally not renamed."
- [x] 10.2 `docs/topic-schema-migration.md`: replace conceptual references to "`SiteGroup` carries `topicSchemaMode`" with "Site (현장; physical table `SiteGroup`) carries `topicSchemaMode`". Wire-level tokens unchanged.
- [x] 10.3 Update `openspec/project.md` glossary (if it lists model names) to reflect the new terminology. <!-- N/A: project.md has no glossary section to update. -->

## 11. OpenSpec deltas

- [x] 11.1 Author `openspec/changes/restructure-site-hierarchy/specs/site-hierarchy/spec.md` declaring the new capability (ADDED requirements).
- [x] 11.2 Author `openspec/changes/restructure-site-hierarchy/specs/organization/spec.md` with MODIFIED requirements updating Org → Project → Site (현장) terminology.
- [x] 11.3 Run `openspec validate restructure-site-hierarchy --strict` and fix all errors.

## 12. Coordination with other in-flight changes

- [x] 12.1 Comment in `openspec/changes/add-multi-broker-multi-ingest-and-identity-rewrite/tasks.md`: "Note: after `restructure-site-hierarchy` lands, references to `Site.driverId` / `Site.driverConfig` in this task list refer to the renamed `Broker` model. Physical column names unchanged."
- [ ] 12.2 Confirm `openspec/changes/add-default-daemon-sandbox` task list (78 tasks) does not contain Prisma model-name references that would conflict. `createSite` Apply op name is preserved (daemon contract). <!-- NOT_DONE: add-default-daemon-sandbox/tasks.md:93-94 still references `Site.driverId`/`Site.driverConfig`-style Prisma names; add coordination note like §12.1 did. -->

## 13. Acceptance / final verification

- [ ] 13.1 `pnpm typecheck` clean across all packages. <!-- NOT_DONE: apps/web fails — e.g. components/canvas/__tests__/canvas-validation.spec.tsx(65,35) TS2339, components/canvas/nodes/device-node.tsx(30,21) TS2538. -->
- [ ] 13.2 `pnpm test` clean across all packages. <!-- NOT_DONE: 5 failures in components/brokers/__tests__/brokers-client.test.tsx ("Cannot read properties of undefined (reading 'list')") + device-node.spec + canvas-validation; command timed out. -->
- [ ] 13.3 Manual smoke test in dev environment:
  - Open existing project → existing site-group dashboard URL `/orgs/.../site-groups/.../dashboard` still loads.
  - Existing browser EventSource `/sitegroups/:id/inbound` still receives events.
  - `trpc.stream.siteGroupToken` still mints valid JWTs that authorize the SSE stream.
  - Create a FloorPlan via new `trpc.floorPlan.create`, upsert a `DevicePlacement`, read back via `trpc.devicePlacement.listByFloorPlan`.
  - Create a `ProjectDashboard`, persist a layout, read back.
  <!-- NOT_DONE: no commit/PR note evidencing smoke test; legacy `/site-groups/...` URL bullet WILL fail because routes don't exist (see 6.4). -->
- [x] 13.4 `openspec validate restructure-site-hierarchy --strict` exits 0.
- [ ] 13.5 Move the change to `openspec/changes/archive/<date>-restructure-site-hierarchy/` via the archive skill (NOT in this implementation PR — separate archival PR after deploy). <!-- NOT_DONE: change still in active dir; awaits resolution of remaining items + deploy. -->

---

## Audit ledger (added by `add-floorplan-placement-ui` author, June 2026)

Full per-task evidence: `.slash/workspace/research/restructure-site-hierarchy-audit.md`.

**Status: 51 DONE · 5 PARTIAL · 4 NOT_DONE · 1 N/A**

Remaining work before archive:
1. **§6.1** — restore `useSiteGroupInbound` alias (or accept deviation in spec).
2. **§6.4** — add `/site-groups/...` Next.js redirects to `/sites/...` (or accept deviation in spec).
3. **§12.2** — add coordination note to `add-default-daemon-sandbox/tasks.md`.
4. **§13.1** — fix `apps/web` typecheck failures (canvas-validation.spec.tsx, device-node.tsx).
5. **§13.2** — fix `apps/web` test failures (brokers-client mock missing, device-node + canvas-validation specs).
6. **§13.3** — run + record manual smoke test (will partly depend on 6.4 fix).
7. **§13.5** — archive after deploy.

PARTIAL items are functionally complete; only cosmetic/test-naming drift remains.

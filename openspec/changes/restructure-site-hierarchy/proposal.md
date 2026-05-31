# Restructure Site Hierarchy

## Why

The current data model entangles three distinct concepts in two confusingly-named tables, which the user's actual operational scenario (organization → project → 현장 → 도면/단면 → 장치 위치) cannot represent cleanly:

1. **`SiteGroup` (current)** is actually the **현장 / subproject** (e.g. "행복아파트 A단지 1동"). It owns the pipeline canvas, devices, gateways, dashboard.
2. **`Site` (current)** is doing **two unrelated jobs at once**:
   - (a) **broker / tenant container** — `brokerKind`, `controlaiTenantId`, `mqttCert`, `mqttKey`, `tlsServername`, `driverId`, `driverConfig`, `retentionPeriod`, `throughputTier`, `ingestDirection`, `ingestModeJson`
   - (b) **floor-plan placement view** — `name`, `canvasNodeId` (where devices get visually positioned by location, per scenario step 8–9)
3. **`Device.siteId`** simultaneously means "device belongs to this broker tenant" **and** "device is positioned on this floor plan". A device can only be on **one** Site row, so the user's requirement of placing the same physical sensor on **both** a floor plan AND a cross-section diagram is impossible today.
4. There is no model for a **project-wide dashboard** (scenario step 10 mentions "프로젝트 전체 대시보드") — `Dashboard` is `@unique` per `siteGroupId`.

The existing `add-multi-broker-multi-ingest-and-identity-rewrite` change already commits the system to **multiple brokers per 현장** (multi-broker, multi-ingest). That direction must be preserved: lifting broker fields up onto the 현장 itself would regress to single-broker. So broker config needs its own dedicated table.

## What Changes

**Database (Prisma) — semantic rename + extraction + new tables:**

- **RENAME** model `SiteGroup` → `Site` (the 현장 / subproject). All `siteGroupId` FK columns become `siteId`. Physical table name stays `SiteGroup` (via `@@map`) so existing migrations, raw-SQL indexes, and runtime queries by table name keep working.
- **RENAME** model `Site` (current) → `Broker`. Physical table name stays `Site` (via `@@map`) for the same reason. This holds (a) broker/tenant/cert/driver fields only; the `name` and `canvasNodeId` placement role moves out.
- **NEW** model `FloorPlan` — pure visual surface (도면 / 단면): `name`, `kind` (`PLAN | SECTION | ELEVATION`), `imageUrl`, `imageWidth`, `imageHeight`, `realWorldUnit` (`PX | M | MM | CM`), `realWorldScale`, owned by `Site` (현장).
- **NEW** model `DevicePlacement` — M:N join `(floorPlanId, deviceKey, x, y, rotation, layer)` with `@@unique([floorPlanId, deviceKey])`. One device can appear on multiple floor plans.
- **NEW** model `ProjectDashboard` — `@unique projectId`, `layout Json`. Project-wide관제 dashboard.
- **NEW** column `Device.brokerId` (nullable FK to `Broker`) — replaces the "routing" role of `Device.siteId`. Old `Device.siteId` column is kept as a backward-compat alias (same value as `brokerId`) for one release cycle, then dropped in a follow-up.
- **MIGRATION** path: pure rename + new tables, **no data loss**. Existing `Site` rows become `Broker` rows in-place (no row movement, table is just renamed in Prisma). Existing `Device.siteId` values backfill into `Device.brokerId`.

**Wire-level / runtime contracts — UNCHANGED (frozen for compatibility):**

- MQTT topic format `modules/<groupId>/+/+` — `Gateway.groupId` field unchanged.
- Gateway MQTT clientId — `Gateway.clientId` unchanged.
- All TLS certs: `Gateway.{rootCaPemEnc, clientCertPemEnc, clientKeyPemEnc}` and `Broker.{mqttCert, mqttKey, tlsServername}` — field positions, encryption, retrieval paths unchanged (`Broker` is `Site` table renamed).
- SSE endpoint URL — `GET /sitegroups/:id/inbound` and `POST /sitegroups/:siteGroupId/simulation` remain primary endpoints. New canonical aliases `GET /sites/:id/inbound` and `POST /sites/:siteId/simulation` are added that delegate to the same handlers. Both work indefinitely.
- JWT mint — `trpc.stream.siteGroupToken` remains primary. JWT payload field `siteGroupId` remains unchanged. New `trpc.stream.siteToken` is added as an alias minting the same JWT shape.
- Wire event type — `SiteGroupInboundEvent` (in `packages/shared-types/src/telemetry.ts`) keeps **all field names byte-identical**, including `siteGroupId`. A type alias `SiteInboundEvent = SiteGroupInboundEvent` is added for new code.
- Simulator internals — `reconcileSiteGroup(siteGroupId)`, `siteGroupInbound:${siteGroupId}` event-emitter keys, Prometheus label `siteGroupId`, per-SiteGroup token bucket — **all keep the `siteGroup` token in their names**. These are not external contracts, but renaming them brings zero value and high risk; defer to a future cleanup.
- `docs/device-signal-discovery.md` — content remains correct as-is (it documents URLs / wire shapes that are preserved).

**API / tRPC — additive, not breaking:**

- `siteGroupRouter` is **renamed to `siteRouter`** at the registration site (`appRouter.site`). A `siteGroup` alias is added at registration so old callers keep working: `appRouter.siteGroup = appRouter.site`. Procedure names (`list/create/update/delete`) are unchanged.
- New `floorPlanRouter` — CRUD for floor plans within a Site.
- New `devicePlacementRouter` — list/upsert/delete placements per floor plan, and per device.
- New `projectDashboardRouter` — `get / upsert` for project-wide dashboards.
- Existing `siteRouter` (the one that currently CRUDs the old `Site` / new `Broker`) is **renamed to `brokerRouter`**, with a `site` alias kept for backward compatibility. Procedure semantics unchanged.

**UI (apps/web) — Phase 2 (follow-up, not blocking this change):**

- New screens for FloorPlan management and DevicePlacement editor are out of scope for this change; spec only declares the data layer + API layer. The UI work is captured as a follow-up.
- Existing pages (`/orgs/[orgId]/projects/[projectId]/site-groups/[siteGroupId]/...`) URL prefixes remain valid. New canonical `/sites/[siteId]/...` URLs are added in a separate change.

## Impact

- **Affected specs (delta):**
  - `site-hierarchy` (NEW capability) — declares the Organization → Project → Site (현장) → {Broker, FloorPlan, Dashboard} → DevicePlacement structure and its invariants.
  - `organization` (MODIFIED) — references the new Site (현장) terminology in its scenarios.
  - `device-lifecycle` (no delta yet — terminology will be updated in a follow-up sync once UI catches up; this change only renames at the Prisma layer with full backward compat).
  - `gateway-board-provisioning` (no delta yet — same reason).
- **Affected code:**
  - `packages/db/prisma/schema.prisma` (model rename + new models)
  - `packages/db/prisma/migrations/<timestamp>_restructure_site_hierarchy/` (new migration)
  - `packages/api/src/routers/{siteGroup → site, site → broker}.ts` + new `floorPlan.ts`, `devicePlacement.ts`, `projectDashboard.ts`
  - `packages/api/src/root.ts` (router registration + aliases)
  - `packages/shared-types/src/validation.ts` (rename schemas + add aliases)
  - `packages/shared-types/src/telemetry.ts` (add `SiteInboundEvent` alias)
  - `apps/simulator/src/routes.ts` + `apps/simulator/src/routes/sitegroup-simulation.ts` (add new path aliases; existing handlers untouched)
  - `apps/web/hooks/use-sitegroup-inbound.ts` (add `useSiteInbound` re-export)
- **Affected pending changes (coordination):**
  - `add-multi-broker-multi-ingest-and-identity-rewrite` — its tasks reference `Site.driverId` etc.; those references stay correct since the physical table name is unchanged. The Prisma model name they'll see is `Broker` after this change merges, but unmerged-task wording can be updated as part of normal review.
  - `add-default-daemon-sandbox` — references `createSite` Apply op; op name and daemon API path `/v1/tenants/{tenantId}/sites/{siteId}` are external contracts to the daemon and **stay unchanged**.
- **Data:** zero row movement. Pure rename + nullable new columns + new empty tables.
- **Downtime:** none — backward-compat aliases make this deployable without coordinated client/server cut.

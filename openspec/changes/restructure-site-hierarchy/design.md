# Design — Restructure Site Hierarchy

## Context

The user described the real operational scenario (scenario step 1–13 in chat):

```mermaid
flowchart LR
  signup["1. 회원가입 + Org 가입"] --> proj["2. Project 생성<br/>'행복아파트'"]
  proj --> sub["3. 현장 생성<br/>'A단지 1동'"]
  sub --> canvas["4-7. 캔버스에 sensor-gw-broker-ingest-db<br/>배치 → 설정 → 시뮬레이션 → MQTT 수신"]
  canvas --> fp["8. 도면/단면 사이트 생성"]
  fp --> place["9. 장치를 도면 위에 위치 배치"]
  place --> dash["10. 현장 대시보드 + 프로젝트 전체 대시보드"]
  dash --> phys["11-12. 실제 보드 연결 → UUID 확인 → 등록"]
```

Mapping that to the current schema:

| Scenario level             | Current Prisma model           | New Prisma model            |
| -------------------------- | ------------------------------ | --------------------------- |
| 조직                       | `Organization`                   | `Organization` (unchanged)    |
| 프로젝트                   | `Project`                        | `Project` (unchanged)         |
| 현장 / subproject          | `SiteGroup`                      | `Site` (renamed)              |
| pipeline 캔버스            | `NodeConfig` (under `SiteGroup`)   | `NodeConfig` (under new `Site`) |
| broker 컨테이너 (multi-broker) | `Site` (current, w/ broker fields) | `Broker` (renamed, same fields) |
| 도면 / 단면                | ❌ none (jammed into `Site`)     | `FloorPlan` (new)             |
| 장치 위치 배치              | ❌ impossible (1:N FK)          | `DevicePlacement` (new join)  |
| 현장 대시보드               | `Dashboard` (`siteGroupId @unique`) | `Dashboard` (under new `Site`)  |
| 프로젝트 전체 대시보드      | ❌ none                         | `ProjectDashboard` (new)      |

The user added one hard constraint when authorizing the proposal:

> 지금 작동하는 docs/device-signal-discovery.md 는 여전히 작동하게 기존 endpoint, 인증서, group_id는 안바뀌게 해줘

Three runtime/wire contracts MUST stay byte-compatible:

1. MQTT wire layer (topics, certs, clientId, groupId) — entirely on `Gateway` and `Broker` (renamed `Site`), unaffected by the rename if we use `@@map` to preserve physical table names.
2. SSE endpoint URL `/sitegroups/:id/inbound` and simulation toggle `POST /sitegroups/:siteGroupId/simulation` — preserved by keeping the route registration; new alias routes are added but old routes are not retired.
3. Wire JSON event type `SiteGroupInboundEvent` — field names frozen.

## Goals / Non-Goals

**Goals**
- Make the data model match the user's mental model: clear "현장" (Site), clear "도면" (FloorPlan), explicit broker container (Broker), placement-as-relation (DevicePlacement).
- Preserve multi-broker per 현장 (already shipped direction in `add-multi-broker-multi-ingest-and-identity-rewrite`).
- Enable placing the same device on multiple floor plans (e.g. floor plan + cross-section).
- Add a project-level dashboard model.
- Land all of the above with **zero data loss, zero downtime, no breaking wire change**.
- Keep `docs/device-signal-discovery.md` 100% accurate without rewriting any of its content.

**Non-Goals**
- Renaming runtime internals (`reconcileSiteGroup`, simulator event-emitter keys, Prometheus labels, `siteGroupId` JWT payload field). These are internal but renaming them costs blast-radius without product value; defer.
- Building the FloorPlan UI editor, drag-drop placement, project dashboard UI. UI work is a separate downstream change.
- Migrating dashboard widget bindings from `{siteId, topic}` to `{deviceKey, metric}` — already covered by the archived `add-unregistered-device-lifecycle` change.
- Touching the daemon HTTP API (`/v1/tenants/{tenantId}/sites/{siteId}` etc.) — that's an external contract owned by the controlai daemon.
- Renaming `Gateway.siteGroupId` column to `siteId` at the DB layer in **this** change — `@@map` preserves the physical column name; Prisma exposes it as `siteId` at the model layer. (See "Migration strategy" below for exact mechanics.)

## Decisions

### Decision 1: Use Prisma `@@map` / `@map` to keep physical table & column names

**What:** All renamed models declare `@@map("OldTableName")` and renamed columns declare `@map("oldColumnName")`. Example:

```prisma
model Site {              // was SiteGroup
  id        String @id @default(cuid())
  // ... fields ...
  brokers   Broker[]
  floorPlans FloorPlan[]
  @@map("SiteGroup")      // physical table stays
}

model Broker {            // was Site
  id            String @id @default(cuid())
  siteId        String @map("siteGroupId")  // physical FK column stays
  brokerKind    String?
  // ... broker/cert/tenant fields ...
  @@map("Site")
}

model Device {
  deviceKey  String  @id @default(cuid())
  siteId     String  @map("siteGroupId")  // physical column stays
  brokerId   String? @map("siteId")       // ★ reuses existing siteId column!
  // ...
}
```

**Why:** This is the single highest-leverage decision in the whole change. It means:
- Zero column rename SQL — old column names remain.
- All existing raw-SQL migrations (e.g. partial unique indexes) stay valid.
- Runtime simulator code that bypasses Prisma (none here, but a safety margin) stays valid.
- `Device.siteId` (Prisma name) and `Device.brokerId` (Prisma name) can BOTH point at the existing `siteId` column without a data migration — because today `Device.siteId` semantically holds "which Broker tenant the device routes to", which is exactly what the new `brokerId` represents. The new Prisma `Device.siteId` (pointing at `Site`, i.e. 현장) maps to the existing `siteGroupId` column, which is exactly what it's always held.

So the Prisma rename is **purely a naming refactor at the ORM layer**; the DB on disk barely changes.

**Alternatives considered:**
- *Pure rename with `ALTER TABLE`:* clean, but every external query, index, raw-SQL fragment must be updated atomically. Too risky.
- *Two-phase: keep old models, add new models pointing at same tables:* would work but creates name shadowing and double-Prisma-client confusion.

### Decision 2: Single mapping `Device.brokerId @map("siteId")` reuses the existing FK column

```mermaid
flowchart LR
  subgraph Before["Before (DB columns)"]
    D1[Device row<br/>siteGroupId='sg1'<br/>siteId='s1']
  end
  subgraph After["After (DB columns, same row)"]
    D2[Device row<br/>siteGroupId='sg1'<br/>siteId='s1']
  end
  subgraph After2["Prisma surface"]
    P[Device<br/>siteId='sg1' (→Site)<br/>brokerId='s1' (→Broker)]
  end
  Before --> After --> P
```

**What:** `Device.brokerId` in the new Prisma model maps to the same physical `"siteId"` column. The new `Device.siteId` (→ Site / 현장) maps to the existing `"siteGroupId"` column. No data backfill needed; existing rows already hold the correct values in the correct columns.

**Why:** The user's scenario says broker routing and 현장 membership are two different concerns. The data has always tracked both (`siteGroupId` for the 현장, `siteId` for the broker tenant). The current Prisma model was lying by calling the broker-tenant FK `siteId`. The rename surfaces the truth.

**Risk:** The Prisma migration generator might want to drop+recreate. Mitigation: the migration is hand-authored, not generator-emitted. It contains zero `ALTER TABLE` for these columns; it only creates the new tables (`FloorPlan`, `DevicePlacement`, `ProjectDashboard`).

### Decision 3: Backward-compat alias routes / procedures / types

```mermaid
sequenceDiagram
  participant Browser
  participant Web (Next)
  participant API (tRPC)
  participant Sim (Hono)

  Browser->>Web: existing code calls trpc.siteGroup.list
  Web->>API: appRouter.siteGroup (alias of .site)
  API-->>Web: works ✓

  Browser->>Web: existing EventSource /sitegroups/sg1/inbound
  Web->>Sim: GET /sitegroups/:id/inbound (primary route, unchanged)
  Sim-->>Browser: SSE stream ✓

  Note over Browser,Sim: New code path

  Browser->>Web: new code calls trpc.site.list
  Web->>API: appRouter.site (primary)
  API-->>Web: works ✓
```

**What:** Three layers of alias:
- **tRPC router registration:** `appRouter.siteGroup = appRouter.site` (object alias). Both paths work; same handler.
- **HTTP routes:** Add `GET /sites/:id/inbound` + `POST /sites/:siteId/simulation` that share handlers with `/sitegroups/...`. Old routes are NOT removed.
- **Shared types:** `export type SiteInboundEvent = SiteGroupInboundEvent` (re-export). Old interface stays canonical.
- **Browser hook:** `export const useSiteInbound = useSiteGroupInbound` (re-export).

**Why:** User constraint mandates old URLs and types remain functional. Pure additive aliases satisfy this without dual-implementing anything.

**Sunset policy:** No automatic sunset. A follow-up change can deprecate the `siteGroup`-named aliases when consumer count proves it's safe; this change does not commit to a deprecation timeline.

### Decision 4: `DevicePlacement` is the only way to position a device on a floor plan

```prisma
model FloorPlan {
  id              String   @id @default(cuid())
  siteId          String   @map("siteGroupId_FOR_FLOORPLAN")  // see migration
  name            String
  kind            FloorPlanKind @default(PLAN)
  imageUrl        String?
  imageWidth      Int?
  imageHeight     Int?
  realWorldUnit   String   @default("PX")  // 'PX' | 'M' | 'MM' | 'CM'
  realWorldScale  Float?   // px per real-world unit
  createdAt       DateTime @default(now())
  updatedAt       DateTime @updatedAt
  site            Site     @relation(fields: [siteId], references: [id], onDelete: Cascade)
  placements      DevicePlacement[]

  @@index([siteId])
}

enum FloorPlanKind {
  PLAN
  SECTION
  ELEVATION
  OTHER
}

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
```

**Why:** Solves scenario step 9 ("같은 센서를 평면도 + 단면도 양쪽에 표시"). The old `Site.canvasNodeId` was a 1:1 visual binding; insufficient.

**`realWorldUnit` + `realWorldScale`:** Out of scope to use, but the columns are added now so future "drag-to-measure" features don't require another migration. Default `'PX'` means "pure pixel space, no real-world scale" — current behavior.

### Decision 5: `ProjectDashboard` is a separate table, not a discriminator on `Dashboard`

```prisma
model ProjectDashboard {
  id        String   @id @default(cuid())
  projectId String   @unique
  layout    Json     @default("[]")
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt
  project   Project  @relation(fields: [projectId], references: [id], onDelete: Cascade)
}
```

**Why:** `Dashboard` has `siteGroupId @unique`. Adding a nullable `projectId` to it would lose that uniqueness constraint integrity and require row-level CHECK constraints. Two separate tables are cleaner and indexable independently. Both can have widgets that reference the same `Device.deviceKey` / `metric` — that's already how widget binding works post-`add-unregistered-device-lifecycle`.

### Decision 6: Wire-level / runtime token preservation — `siteGroup` stays in names

All of these stay named with `siteGroup`:

| Surface                | Identifier                                  | Reason                                            |
| ---------------------- | ------------------------------------------- | ------------------------------------------------- |
| HTTP route             | `/sitegroups/:id/inbound`                     | Browser cached URLs; documented externally        |
| HTTP route             | `/sitegroups/:siteGroupId/simulation`         | Same                                              |
| tRPC procedure         | `trpc.stream.siteGroupToken`                  | Called from browser; JWT validators on simulator  |
| JWT payload field      | `siteGroupId`                                 | Signed tokens already in-flight                   |
| Wire event type        | `SiteGroupInboundEvent` (+ `siteGroupId` field) | Wire JSON shape; documented in device-signal-discovery.md |
| Event emitter key      | `siteGroupInbound:${id}`                      | Internal but no value renaming                    |
| Simulator function     | `reconcileSiteGroup(siteGroupId)`             | Internal; matches event key                       |
| Prometheus label       | `siteGroupId`                                 | Metric continuity for dashboards                  |
| Browser hook (primary) | `useSiteGroupInbound`                         | Existing callers                                  |

**Aliases added** (for new code only):
- `GET /sites/:id/inbound`, `POST /sites/:siteId/simulation` (same handlers)
- `trpc.stream.siteToken` (re-exports same procedure)
- `SiteInboundEvent` (type alias)
- `useSiteInbound` (function re-export)

### Decision 7: Migration is hand-authored, not generated

Prisma's generator would interpret this as "rename model + delete column + add column" — wrong. We author the migration SQL by hand:

```sql
-- 1. Create new tables (no rename SQL needed for Site→Broker / SiteGroup→Site,
--    because @@map keeps physical names identical)
CREATE TABLE "FloorPlan" (
  id TEXT PRIMARY KEY,
  "siteGroupId_FOR_FLOORPLAN" TEXT NOT NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'PLAN',
  "imageUrl" TEXT,
  "imageWidth" INTEGER,
  "imageHeight" INTEGER,
  "realWorldUnit" TEXT NOT NULL DEFAULT 'PX',
  "realWorldScale" DOUBLE PRECISION,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "FloorPlan_siteId_fkey"
    FOREIGN KEY ("siteGroupId_FOR_FLOORPLAN") REFERENCES "SiteGroup"(id) ON DELETE CASCADE
);
CREATE INDEX "FloorPlan_siteId_idx" ON "FloorPlan"("siteGroupId_FOR_FLOORPLAN");

CREATE TABLE "DevicePlacement" (
  id TEXT PRIMARY KEY,
  "floorPlanId" TEXT NOT NULL,
  "deviceKey" TEXT NOT NULL,
  x DOUBLE PRECISION NOT NULL,
  y DOUBLE PRECISION NOT NULL,
  rotation DOUBLE PRECISION NOT NULL DEFAULT 0,
  layer INTEGER NOT NULL DEFAULT 0,
  notes TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "DevicePlacement_floorPlanId_fkey"
    FOREIGN KEY ("floorPlanId") REFERENCES "FloorPlan"(id) ON DELETE CASCADE,
  CONSTRAINT "DevicePlacement_deviceKey_fkey"
    FOREIGN KEY ("deviceKey") REFERENCES "Device"("deviceKey") ON DELETE CASCADE
);
CREATE UNIQUE INDEX "DevicePlacement_floorPlanId_deviceKey_key"
  ON "DevicePlacement"("floorPlanId", "deviceKey");
CREATE INDEX "DevicePlacement_deviceKey_idx" ON "DevicePlacement"("deviceKey");

CREATE TABLE "ProjectDashboard" (
  id TEXT PRIMARY KEY,
  "projectId" TEXT NOT NULL,
  layout JSONB NOT NULL DEFAULT '[]',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ProjectDashboard_projectId_fkey"
    FOREIGN KEY ("projectId") REFERENCES "Project"(id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX "ProjectDashboard_projectId_key" ON "ProjectDashboard"("projectId");
```

The `siteGroupId_FOR_FLOORPLAN` placeholder name is for the FloorPlan→Site FK. Final decision: use `siteId` as the new column name on `FloorPlan` (it's a fresh table — no compat concern):

```sql
CREATE TABLE "FloorPlan" (
  ...
  "siteId" TEXT NOT NULL,  -- references SiteGroup.id (Prisma model: Site)
  ...
);
```

That's the **only** place a new "siteId" column name is introduced on disk. Everywhere else, on-disk names are unchanged.

## Risks / Trade-offs

| Risk                                                                                                   | Likelihood | Impact  | Mitigation                                                                                                    |
| ------------------------------------------------------------------------------------------------------ | ---------- | ------- | ------------------------------------------------------------------------------------------------------------- |
| Prisma generator complains about `@@map` rename diff                                                    | Medium     | Low     | Mark migration as applied manually; verify via `prisma migrate diff` returns empty.                            |
| Developer confusion: "Why does the `Site` table not match the `Site` Prisma model?"                     | High       | Medium  | Top comment in schema.prisma explains the `@@map` indirection; ADR in design.md references this section.       |
| Pending change `add-multi-broker-multi-ingest-and-identity-rewrite` uses old `Site` model name in tasks | High       | Low     | After this lands, its remaining tasks reference `Broker` instead. Backward-compat aliases mean code still compiles during transition. |
| Forgotten reference somewhere keeps using `Device.siteId` to mean "broker tenant"                        | Medium     | High    | TypeScript will catch it at compile-time after the rename. Add lint rule (future) to warn on `device.siteId` reads. |
| `docs/device-signal-discovery.md` becomes subtly wrong (e.g. someone updates it carelessly)             | Low        | Medium  | Add a top comment in the doc: "Wire-level identifiers (siteGroupId, /sitegroups/...) are PRESERVED for backward compat — do not rename." |
| Runtime tests use `siteGroupId` fixture names                                                           | Certain    | Low     | Fixtures stay valid; no action required. Tests pass without edits.                                            |

## Migration Plan

```mermaid
gantt
  dateFormat YYYY-MM-DD
  title Restructure Site Hierarchy — Phased Rollout
  section Phase 1 (this change)
    Schema rename + new tables  :a1, 2026-05-30, 2d
    Hand-authored migration     :a2, after a1, 1d
    Router rename + aliases     :a3, after a2, 2d
    Shared-type aliases         :a4, after a2, 1d
    HTTP route aliases          :a5, after a2, 1d
    Tests pass on rename        :a6, after a3, 2d
    Deploy                      :a7, after a6, 1d
  section Phase 2 (follow-up)
    FloorPlan UI editor         :b1, after a7, 5d
    DevicePlacement UI          :b2, after b1, 3d
    ProjectDashboard UI         :b3, after a7, 5d
  section Phase 3 (cleanup, far future)
    Deprecate siteGroup aliases :c1, after b2, 30d
```

**Phase 1 (this change):** Land schema + API. No UI work. All existing functionality keeps working through aliases.

**Phase 2 (separate change):** Build FloorPlan editor, drag-drop placement, project dashboard UI. Spec'd in a follow-up.

**Phase 3 (far future):** Once all consumers migrate to new names, consider dropping `siteGroup` aliases. This change does NOT commit to a date.

## Open Questions

1. **`FloorPlan.imageUrl` storage** — Phase 2 concern: where do uploaded floor-plan images live (S3, R2, instance-local FS)? Out of scope for this change; column is added as `String?` so Phase 2 can decide.
2. **Device assignment to a 현장 (Site) without a broker** — currently a Device's broker (old `siteId`) is required at apply-commit. After this change, `Device.brokerId` is nullable; should it be required? **Decision: keep nullable for Phase 1** (matches current DB nullability), tighten in Phase 2 if needed.
3. **`Gateway.siteGroupId` Prisma name** — kept as `siteId` in the Prisma model (mapped to existing column). Same treatment as Device.

---
name: "Recursive Hierarchy + System Default Broker"
overview: "Implementation plan for OpenSpec change `add-recursive-hierarchy-default-broker`. Adds bounded recursive self-references on Project (depth 3), Site (depth 3), Broker (depth 2), plus a singleton system-wide root Broker owned by a designated admin org. Every new root Site auto-creates a child Broker that inherits identity (cert/endpoint/controlaiTenantId/controlaiSiteId/tlsServername) from the root via walk-to-root resolution at read time. Sub-Sites transparently inherit the parent Site's broker chain. Migration ADOPTS the currently-deployed daemon's broker as the system root so existing physical boards keep their identity. Wire compatibility (JWT siteId, MQTT topic format, tRPC siteGroupId field, Prisma `Broker.siteId` name) is FROZEN per Decision 12."
created: "2026-05-30T00:00:00Z"
last_updated: "2026-05-30T00:00:00Z"
isProject: false
type: "spec"
change_id: "add-recursive-hierarchy-default-broker"
plan_status: "draft"
trigger: "slash apply openspec/changes/add-recursive-hierarchy-default-broker"
todos:
  # Section 1 — Prisma Schema + Migration (HARD GATE)
  - id: task-1-1
    content: "Add Project.parentProjectId self-FK with onDelete: SetNull"
    status: pending
  - id: task-1-2
    content: "Add Site.parentSiteId self-FK with onDelete: SetNull (Prisma model Site = physical SiteGroup table)"
    status: pending
  - id: task-1-3
    content: "Add Broker.parentBrokerId self-FK with onDelete: SetNull (Prisma model Broker = physical Site table)"
    status: pending
  - id: task-1-4
    content: "Add Organization.isSystemAdmin Boolean @default(false)"
    status: pending
  - id: task-1-5
    content: "Add Broker.isDefault Boolean @default(false)"
    status: pending
  - id: task-1-6
    content: "Add Broker.isSystemRoot Boolean @default(false)"
    status: pending
  - id: task-1-7
    content: "Add indexes on parentProjectId, parentSiteId, parentBrokerId"
    status: pending
  - id: task-1-8
    content: "Generate migration with --create-only"
    status: pending
  - id: task-1-9
    content: "Edit migration SQL: add partial unique indexes for Organization.isSystemAdmin and Broker.isSystemRoot"
    status: pending
  - id: task-1-10
    content: "Edit migration SQL: add depth-limit trigger functions (Project 3, Site 3, Broker 2) per design.md skeleton"
    status: pending
  - id: task-1-11
    content: "Edit migration SQL: add cycle-prevention trigger functions for all 3 entities"
    status: pending
  - id: task-1-12
    content: "Edit migration SQL: data step promoting oldest org to isSystemAdmin if none"
    status: pending
  - id: task-1-13
    content: "Edit migration SQL: data step adopting the deployed broker as system root for the admin org"
    status: pending
  - id: task-1-14
    content: "Apply migration: pnpm prisma migrate dev"
    status: pending
  - id: task-1-15
    content: "Run pnpm prisma generate"
    status: pending

  # Section 2 — Resolution Helpers
  - id: task-2-1
    content: "Create resolveBrokerChain helper using Postgres recursive CTE"
    status: pending
  - id: task-2-2
    content: "Add React.cache() wrapper for per-request dedup of resolveBrokerChain"
    status: pending
  - id: task-2-3
    content: "Create resolveSiteBrokers helper walking parentSiteId until ≥1 broker found"
    status: pending
  - id: task-2-4
    content: "Unit tests for resolveBrokerChain and resolveSiteBrokers"
    status: pending

  # Section 3 — Bootstrap Helpers
  - id: task-3-1
    content: "Create bootstrapSystemAdminOrg helper (idempotent)"
    status: pending
  - id: task-3-2
    content: "Create bootstrapSystemRootBroker helper (idempotent, placeholder Project+Site+Broker if absent)"
    status: pending
  - id: task-3-3
    content: "Wire both bootstraps into apps/web/app/(app)/layout.tsx server component with React.cache()"
    status: pending
  - id: task-3-4
    content: "Unit tests for bootstraps (empty / partial / fully-bootstrapped)"
    status: pending

  # Section 4 — systemDefaults Router
  - id: task-4-1
    content: "Create packages/api/src/routers/systemDefaults.ts"
    status: pending
  - id: task-4-2
    content: "Procedure get: return resolved root Broker meta-fields or MOSQUITTO/BI/MID/D1 fallbacks"
    status: pending
  - id: task-4-3
    content: "Procedure update: admin-only, mutate meta-fields only, NEVER touch identity"
    status: pending
  - id: task-4-4
    content: "Procedure bootstrap: admin-only, calls bootstrapSystemRootBroker"
    status: pending
  - id: task-4-5
    content: "Register systemDefaults router in packages/api/src/root.ts"
    status: pending
  - id: task-4-6
    content: "Tests for get / update / bootstrap procedures"
    status: pending

  # Section 5 — site.create Auto-Broker
  - id: task-5-1
    content: "Open packages/api/src/routers/site.ts"
    status: pending
  - id: task-5-2
    content: "Wrap create mutation in ctx.prisma.$transaction"
    status: pending
  - id: task-5-3
    content: "Add optional parentSiteId to create input schema"
    status: pending
  - id: task-5-4
    content: "If parentSiteId is null, look up isSystemRoot Broker and insert child Broker (parentBrokerId=root.id, isDefault=true, name='기본 브로커', meta cloned, identity NULL)"
    status: pending
  - id: task-5-5
    content: "If parentSiteId provided (sub-site), skip auto-broker (inherits via resolveSiteBrokers)"
    status: pending
  - id: task-5-6
    content: "Tests: root site triggers auto-broker, sub-site does not, transaction rollback on insert failure"
    status: pending

  # Section 6 — broker.list / broker.get Resolution
  - id: task-6-1
    content: "Open packages/api/src/routers/broker.ts"
    status: pending
  - id: task-6-2
    content: "In list procedure, call resolveBrokerChain per row to materialize identity"
    status: pending
  - id: task-6-3
    content: "In get procedure (or list-with-filter), same resolution"
    status: pending
  - id: task-6-4
    content: "Tests: leaf returns root cert/endpoint, root returns own, meta from row not root"
    status: pending

  # Section 7 — broker.fork Mutation
  - id: task-7-1
    content: "Add fork procedure with input {brokerId, orgId}; reject if root"
    status: pending
  - id: task-7-2
    content: "Resolve identity from chain, copy onto leaf, set parentBrokerId=NULL in transaction"
    status: pending
  - id: task-7-3
    content: "TODO: trigger Apply for new daemon-side identity (out of scope, leave existing cert)"
    status: pending
  - id: task-7-4
    content: "Tests: fork succeeds on leaf, fails on root, identity snapshotted"
    status: pending

  # Section 8 — site.list / project.list Tree Shape
  - id: task-8-1
    content: "Keep flat site.list for backward compat"
    status: pending
  - id: task-8-2
    content: "Add site.tree procedure returning grouped {root, children[]}[] (or shape client-side)"
    status: pending
  - id: task-8-3
    content: "Same for project.tree if needed"
    status: pending

  # Section 9 — Depth & Cycle Guards in Update Procedures
  - id: task-9-1
    content: "In project.update/site.update/broker.update: app-layer chain walk for cycles + depth"
    status: pending
  - id: task-9-2
    content: "Catch trigger-level errors and re-throw as TRPCError BAD_REQUEST with Korean message"
    status: pending
  - id: task-9-3
    content: "Tests: cycle rejected, depth-4 rejected for Project/Site, depth-3 rejected for Broker"
    status: pending

  # Section 10 — MQTT Bridge Walk-to-Root
  - id: task-10-1
    content: "Open apps/mqtt-bridge/src/broker-registry.ts"
    status: pending
  - id: task-10-2
    content: "In getBrokerConfig replace direct fetch with resolveBrokerChain call"
    status: pending
  - id: task-10-3
    content: "Add in-process LRU cache keyed on brokerId with 5–30s TTL"
    status: pending
  - id: task-10-4
    content: "Tests: leaf resolves to root MQTT URL/cert; cache invalidation correct"
    status: pending

  # Section 11 — Brokers Tab UI
  - id: task-11-1
    content: "Open apps/web/components/brokers/brokers-client.tsx"
    status: pending
  - id: task-11-2
    content: "Render <Badge variant='secondary'>기본</Badge> when isDefault"
    status: pending
  - id: task-11-3
    content: "Render <Badge variant='default'>시스템 루트</Badge> when isSystemRoot"
    status: pending
  - id: task-11-4
    content: "Render '← 부모: {parentName}' chip when parentBrokerId set"
    status: pending
  - id: task-11-5
    content: "Add '부모에서 분리 (포크)' menu item; disable on root or non-leaf"
    status: pending
  - id: task-11-6
    content: "Wire fork action to trpc.broker.fork.useMutation; invalidate list on success"
    status: pending
  - id: task-11-7
    content: "Hide delete action when isSystemRoot"
    status: pending
  - id: task-11-8
    content: "Tests: badges render only when matching flag; fork button gated"
    status: pending

  # Section 12 — Broker Form Identity Hiding
  - id: task-12-1
    content: "Open apps/web/components/domain/broker-form.tsx"
    status: pending
  - id: task-12-2
    content: "Add mode prop (create | edit) or derive from existingBroker"
    status: pending
  - id: task-12-3
    content: "Create mode: fetch trpc.systemDefaults.get and merge into defaultValues"
    status: pending
  - id: task-12-4
    content: "Edit mode on leaf: meta editable, identity read-only with '시스템 루트에서 상속' note + '포크하여 ID 편집' button"
    status: pending
  - id: task-12-5
    content: "Edit mode on root: all editable"
    status: pending
  - id: task-12-6
    content: "Tests: prefill, leaf hides identity, root shows all, fork button only on leaf"
    status: pending

  # Section 13 — System Defaults Admin Page
  - id: task-13-1
    content: "Create page.tsx async server component at /orgs/[orgId]/settings/system-defaults"
    status: pending
  - id: task-13-2
    content: "Server-side check org.isSystemAdmin; render forbidden if false"
    status: pending
  - id: task-13-3
    content: "Render <SystemDefaultsForm initialValues={...}/> if admin"
    status: pending
  - id: task-13-4
    content: "Create system-defaults-form.tsx client component with 4 selects, submit -> trpc.systemDefaults.update"
    status: pending
  - id: task-13-5
    content: "Read-only identity panel: endpoint URL, controlaiTenantId, cert thumbprint (first 8 chars)"
    status: pending
  - id: task-13-6
    content: "'사보이드 데몬에 재프로비저닝' button routes to existing Apply pipeline UI"
    status: pending
  - id: task-13-7
    content: "Korean heading + description per Decision 11"
    status: pending

  # Section 14 — Sidebar Item
  - id: task-14-1
    content: "Open apps/web/components/layout/app-shell.tsx"
    status: pending
  - id: task-14-2
    content: "Accept new isSystemAdmin?: boolean prop"
    status: pending
  - id: task-14-3
    content: "In apps/web/app/(app)/layout.tsx pass currentOrg.isSystemAdmin to AppShell"
    status: pending
  - id: task-14-4
    content: "Conditionally append '시스템 기본값' nav item after Settings when isSystemAdmin"
    status: pending
  - id: task-14-5
    content: "Import ShieldCheck from lucide-react"
    status: pending

  # Section 15 — Project Tree List
  - id: task-15-1
    content: "Open apps/web/app/(app)/orgs/[orgId]/projects/page.tsx"
    status: pending
  - id: task-15-2
    content: "Group flat list by parentProjectId; render tree with indentation per depth"
    status: pending
  - id: task-15-3
    content: "Sidebar projects render nested under parents with chevron disclosure"
    status: pending
  - id: task-15-4
    content: "Tests: 3-level tree renders correctly"
    status: pending

  # Section 16 — Contextual Project Sidebar Site Tree
  - id: task-16-1
    content: "Open apps/web/components/layout/app-shell.tsx (contextual project sidebar)"
    status: pending
  - id: task-16-2
    content: "Group sites by parentSiteId; render tree"
    status: pending
  - id: task-16-3
    content: "Indent sub-sites; '+ 새 현장' dialog optionally accepts parentSiteId"
    status: pending
  - id: task-16-4
    content: "Tests: site tree renders, sub-site creation passes parentSiteId"
    status: pending

  # Section 17 — Sub-Site Broker Fork Action
  - id: task-17-1
    content: "On Brokers tab of sub-site: banner '이 현장은 부모 현장의 브로커를 사용 중입니다.' when inheriting"
    status: pending
  - id: task-17-2
    content: "Add '브로커 분리 (이 현장에서 독립 사용)' button: creates fresh leaf with parentBrokerId=system root (NOT parent site's broker)"
    status: pending
  - id: task-17-3
    content: "Tests: banner shows correctly, fork creates leaf"
    status: pending

  # Section 18 — Shared Types
  - id: task-18-1
    content: "Export ResolvedBroker type from @controlai-web/shared-types"
    status: pending
  - id: task-18-2
    content: "Export BrokerKind/IngestDirection/ThroughputTier/RetentionPeriod enums if not already"
    status: pending

  # Section 19 — Integration Tests
  - id: task-19-1
    content: "Verify unit tests from sections 2–17 are present"
    status: pending
  - id: task-19-2
    content: "Integration: admin sets template, non-admin creates 현장, broker auto-created with root identity + template meta"
    status: pending
  - id: task-19-3
    content: "Integration: admin updates template, new 현장 inherits new defaults, existing leaves NOT affected"
    status: pending
  - id: task-19-4
    content: "Integration: sub-site creation creates no broker; resolveSiteBrokers returns parent brokers"
    status: pending
  - id: task-19-5
    content: "Integration: fork action — leaf becomes root, identity snapshotted"
    status: pending

  # Section 20 — Verification Gates
  - id: task-20-1
    content: "pnpm typecheck clean across all packages"
    status: pending
  - id: task-20-2
    content: "pnpm test clean (flag NEW failures beyond pre-existing device-node.spec.tsx)"
    status: pending
  - id: task-20-3
    content: "openspec validate add-recursive-hierarchy-default-broker --strict passes"
    status: pending
  - id: task-20-4
    content: "Manual smoke: physical board reconnects after migration; new 현장 has working broker; admin edits template; sub-site inherits"
    status: pending

  # Section 21 — Documentation
  - id: task-21-1
    content: "Add design notes to .slash/design/ for hierarchy UI patterns + fork UX if needed"
    status: pending
  - id: task-21-2
    content: "Update README only if external API surface changes (none expected)"
    status: pending

  # Section 22 — Spec Lifecycle
  - id: task-22-1
    content: "openspec validate add-recursive-hierarchy-default-broker --strict"
    status: pending
  - id: task-22-2
    content: "Sync via openspec-sync-specs skill"
    status: pending
  - id: task-22-3
    content: "Archive via openspec-archive-change skill"
    status: pending
---

# Plan: Recursive Hierarchy + System Default Broker

## Parallelization Plan

This change is large and cross-cutting. Use the dependency graph below to maximize parallel coder execution while respecting hard sequential gates.

### Hard Sequential Gates (DO NOT cross)

1. **GATE A — Schema landed.** Section 1 (Prisma schema + migration + `prisma generate`) MUST complete and the new client types must be importable before ANY downstream work begins. No helper / router / UI work can compile without the new columns.
2. **GATE B — Helpers + bootstraps landed.** Sections 2 (resolution helpers) and 3 (bootstrap helpers) MUST complete before Sections 4–8 (tRPC routers) and Section 10 (MQTT bridge) — both depend directly on `resolveBrokerChain` / `resolveSiteBrokers` / `bootstrapSystemRootBroker`.
3. **GATE C — Server contracts ship.** Sections 4–8 (tRPC + types) MUST complete and tRPC types must be available before Sections 11–17 (UI) — UI consumes `systemDefaults.get`, `broker.fork`, resolved broker shapes, etc.
4. **GATE D — Verification.** Section 19 integration tests run AFTER all UI sections complete. Section 20 verification + Section 22 spec lifecycle run last.

### Parallel Waves

#### Wave 1 — Schema (1 coder, hard gate)
- Coder A — Section 1 (1.1 → 1.15).  No parallelism here: schema columns, migration SQL, partial unique indexes, depth triggers, cycle triggers, adoption data step, apply + generate.

#### Wave 2 — Server foundations (2-3 coders in parallel after GATE A)
- Coder B — Section 2 helpers (`resolve-broker-chain.ts`, `resolve-site-brokers.ts` + unit tests).
- Coder C — Section 3 bootstraps (`bootstrap-system-admin.ts`, `bootstrap-system-root-broker.ts` + layout wiring + unit tests).
- Coder D (optional) — Section 18 shared types (`ResolvedBroker` export + enum re-exports). Truly orthogonal; can ship in Wave 1 or Wave 2.

#### Wave 3 — Server contracts (4-5 coders in parallel after GATE B)
- Coder E — Section 4 systemDefaults router (`systemDefaults.ts` + register in `root.ts` + tests).
- Coder F — Section 5 site.create auto-broker (`site.ts` create transaction + parentSiteId input + tests).
- Coder G — Section 6 broker.list/get resolution (`broker.ts` list/get + tests).
- Coder H — Section 7 broker.fork (`broker.ts` fork procedure + tests).
- Coder I — Section 9 depth/cycle guards in update procedures (`project.update`, `site.update`, `broker.update` + tests).
- Section 8 (site.tree / project.tree) is OPTIONAL per design.md §Decision 6 (flat + client-side reshape is preferred); skip unless UI requires it.

  **File-conflict note:** Coders G/H both touch `broker.ts`. They MUST coordinate via batches — see Delegation Notes below. Same for Coder I if assigned both Project and Site updates.

#### Wave 4 — MQTT bridge (1 coder, independent of UI; depends only on Wave 2)
- Coder J — Section 10 (`broker-registry.ts` walk-to-root + LRU cache + tests). Can start right after GATE B; does NOT need Wave 3.

#### Wave 5 — UI surfaces (5-6 coders in parallel after GATE C)
Wave 3 must ship the tRPC contracts before UI can wire to them. After GATE C:

- Coder K — Section 11 Brokers tab (`brokers-client.tsx` badges + parent chip + fork menu + tests).
- Coder L — Section 12 Broker form (`broker-form.tsx` create-prefill + leaf identity hide + tests).
- Coder M — Section 13 System defaults page (`page.tsx` + `system-defaults-form.tsx` + identity panel).
- Coder N — Section 14 Sidebar item (`app-shell.tsx` + `(app)/layout.tsx` prop wiring).
- Coder O — Section 15 Project tree list (`projects/page.tsx`).
- Coder P — Section 16 Contextual project sidebar site tree (`app-shell.tsx` site list block).
- Coder Q — Section 17 Sub-site broker fork action banner + button.

  **File-conflict note:** Coders N and P both edit `app-shell.tsx`. Run them sequentially (N first to land sidebar item structure, then P to add site tree grouping), OR have a single coder own both sections.

#### Wave 6 — Verification + spec lifecycle (sequential)
- Coder R — Section 19 integration tests.
- Coder S — Section 20 verification gates (typecheck/test/strict validate/manual smoke).
- Coder T — Sections 21 + 22 (docs + spec sync + archive).

### Cross-Wave Dependency Matrix

| Wave | Depends on | Reason |
|------|-----------|--------|
| 1 | — | Foundation |
| 2 | Wave 1 (GATE A) | Helpers need new columns + Prisma client types |
| 3 | Wave 2 (GATE B) | Routers import helpers |
| 4 | Wave 2 (GATE B) | broker-registry imports `resolveBrokerChain` |
| 5 | Wave 3 (GATE C) | UI consumes systemDefaults.get, broker.fork, resolved shapes |
| 6 | Wave 5 + Wave 4 | Full system test |

### Recommended Throughput

- Wave 1: 1 coder, ~3-4 hours (migration SQL is delicate; one careful pass)
- Wave 2: 3 coders in parallel, ~2-3 hours per coder
- Wave 3: 5 coders in parallel, ~3-4 hours per coder (broker.ts coordination required)
- Wave 4: 1 coder, ~2 hours (independent path)
- Wave 5: 6 coders in parallel, ~3-5 hours per coder (app-shell.tsx coordination required)
- Wave 6: 2-3 sequential coders, ~3 hours total

---

## Critical Invariants — Every Coder MUST Respect These

These are LOCKED decisions from `design.md`. Violating them breaks production.

### Invariant 1 — Wire Compatibility Freeze (Decision 12)

- JWT `siteId` claim — UNCHANGED
- MQTT topic format — UNCHANGED
- tRPC input field `siteGroupId` — UNCHANGED (do NOT rename to siteId in inputs)
- Prisma field `Broker.siteId` (physical column `siteGroupId`) — UNCHANGED
- New fields use English camelCase (`parentBrokerId`, `isSystemRoot`, `isDefault`)

### Invariant 2 — Prisma Model Name vs Physical Table Name Mapping

This trips everyone. Read carefully:

| Prisma model | Physical table | Notes |
|--------------|---------------|-------|
| `Project` | `Project` | 1:1 |
| `Site` | `SiteGroup` (via `@@map("SiteGroup")`) | The "현장" entity |
| `Broker` | `Site` (via `@@map("Site")`) | Historical naming — DO NOT rename |

- SQL in `design.md` and migration files uses **physical** names (`"Site"` for Broker, `"SiteGroup"` for Site).
- TypeScript / Prisma code uses **model** names (`prisma.broker`, `prisma.site`).
- Example: `ALTER TABLE "Site" ADD COLUMN "parentBrokerId"` is the Broker self-FK. `ALTER TABLE "SiteGroup" ADD COLUMN "parentSiteId"` is the Site self-FK.

### Invariant 3 — Identity Fields Are Root-Only (Decision 2)

| Field | Where it lives |
|-------|---------------|
| `mqttCert` | Root broker only; NULL on leaves |
| `mqttKey` | Root broker only; NULL on leaves |
| `tlsServername` | Root broker only; NULL on leaves |
| `controlaiTenantId` | Root broker only; NULL on leaves |
| `controlaiSiteId` | Root broker only; NULL on leaves |
| Endpoint URL (derived from `ControlaiInstance.baseURL`) | Resolved via root's instance |

Meta-fields (editable on leaves): `brokerKind`, `ingestDirection`, `throughputTier`, `retentionPeriod`, `name`.

Every reader that needs identity (`broker.list`, `broker.get`, `broker-registry.getBrokerConfig`) MUST call `resolveBrokerChain` and merge — never read leaf identity fields directly.

### Invariant 4 — Korean Copy Verbatim (Decision 11)

Use these strings exactly. No paraphrasing.

| Surface | Korean |
|---|---|
| Settings page heading | 시스템 기본 브로커 |
| 403 message | 이 기능은 관리자 조직만 접근할 수 있습니다. |
| Sidebar item | 시스템 기본값 |
| Auto-broker name | 기본 브로커 |
| isDefault badge | 기본 |
| isSystemRoot badge | 시스템 루트 |
| Parent chip prefix | 부모: |
| Fork action | 부모에서 분리 (포크) |
| Sub-site broker fork | 브로커 분리 (이 현장에서 독립 사용) |
| Re-provision button | 사보이드 데몬에 재프로비저닝 |
| Cycle error | 순환 참조는 허용되지 않습니다 |
| Depth-limit error | 계층 깊이 제한을 초과했습니다 |

### Invariant 5 — Depth Limits (Decision 1)

- Project: max 3 (root → child → grandchild)
- Site: max 3
- Broker: max 2 (root → leaf only; no leaf-of-leaf)

Enforced at TWO layers: Postgres trigger (defense-in-depth) + tRPC app-layer pre-insert (user-friendly error). Both must reject independently.

### Invariant 6 — Singleton Invariants via Partial Unique Indexes

- At most one `Organization` with `isSystemAdmin = true` — `CREATE UNIQUE INDEX ... ON "Organization"((1)) WHERE "isSystemAdmin" = true`
- At most one `Broker` with `isSystemRoot = true` — `CREATE UNIQUE INDEX ... ON "Site"((1)) WHERE "isSystemRoot" = true`
- Flag transitions must happen in a single transaction (UPDATE old → false + UPDATE new → true).

### Invariant 7 — Auto-Broker Only on ROOT Sites (Decision 3)

`site.create` auto-creates a leaf broker ONLY if `parentSiteId` is null. Sub-sites get ZERO brokers; they inherit via `resolveSiteBrokers` walk-up. Do NOT create a leaf on every sub-site or you produce duplicate leaves under the same root.

---

## Background & Research

### Codebase Anchors (paths + line ranges, from explorer findings)

**Prisma schema — `packages/db/prisma/schema.prisma`:**

- `model Project` — lines 188–203 (existing relations: `org`, `instance`, `sites`)
- `model Site` (maps to `SiteGroup`) — lines 207–226 (relations: `project`, `brokers`, `floorPlans`, `nodeConfigs`, `dashboard`, `applyRuns`, `gateways`, `devices`)
- `model Broker` (maps to `Site`) — lines 230–257 (relations: `site`, `devices`)
- `model Organization` — lines 85–99 (relations: `members`, `invitations`, `instances`, `projects`, `auditLogs`)
- `model ControlaiInstance` — lines 148–175

**Migrations directory** — `packages/db/prisma/migrations/`. Newest is `20260530120000_restructure_site_hierarchy`. New folder will follow it (timestamp-prefixed, name `recursive_hierarchy_default_broker`).

**tRPC routers:**

- `packages/api/src/routers/site.ts` (102 lines):
  - `list` lines 12–28
  - `create` lines 30–54  ← wrap in `$transaction`, add `parentSiteId` input, conditional auto-broker
  - `update` lines 56–75  ← add depth/cycle guard for parentSiteId
  - `delete` lines 77–101

- `packages/api/src/routers/broker.ts` (178 lines):
  - `list` lines 13–52  ← add `resolveBrokerChain` per row
  - `bind` lines 54–69
  - `unbind` lines 71–86
  - `create` lines 88–122
  - `update` lines 124–145  ← add depth/cycle guard
  - `delete` lines 147–177  ← reject `isSystemRoot`
  - NO `get` procedure exists; clients use `list` with filter (per explorer). Section 6.3 task should either add `get` or extend `list`.
  - NO `fork` procedure yet (Section 7 adds it).

- `packages/api/src/routers/project.ts` (110 lines):
  - `list` lines 12–25
  - `create` lines 27–59  ← accept `parentProjectId` + depth guard
  - `update` lines 61–86  ← add depth/cycle guard
  - `delete` lines 88–109

- `packages/api/src/root.ts` (42 lines, registration lines 20–40). Add `systemDefaults` here.

**MQTT bridge — `apps/mqtt-bridge/src/broker-registry.ts`:**

- `getBrokerConfig(brokerId)` lines 11–70:
  - Direct `prisma.broker.findUnique({ where: { id: brokerId } })`
  - Builds `mqtts://{host}:8883` at line 34
  - Fetches CA cert from daemon `/v1/tenants/{tenantId}/pki/ca` at line 40
  - Returns `BrokerConfig` (lines 61–69) with `url`, `host`, `port`, `servername`, `caCert`, `clientCert`, `clientKey`

  Section 10 replaces the direct fetch with `resolveBrokerChain(brokerId)` and adds an LRU cache.

**Shared types — `packages/shared-types/src/enums.ts`:**

- `BrokerKind` lines 14–17
- `IngestDirection` lines 19–22
- `ThroughputTier` lines 24–28
- `RetentionPeriod` lines 30–36

  Section 18 may need to add `ResolvedBroker` here or in a sibling file.

**UI surfaces:**

- `apps/web/components/layout/app-shell.tsx` (279 lines):
  - Sidebar nav array — lines 80–103
  - Project-context branch — lines 150–187 (renders site list inline; site fetch via `trpc.site.list.useQuery` at lines 65–68)
  - Org branch — lines 189–232 (where `시스템 기본값` nav item will be conditionally appended)
  - New-site button — lines 183–186
  - New-site dialog — lines 235–270

- `apps/web/components/brokers/brokers-client.tsx` (80 lines):
  - Broker rows — lines 43–70 (table tbody `.map()` over `sites` array — variable named `sites` but it's brokers since Prisma `Broker` = physical `Site`)
  - Action menu — lines 58–66 (DropdownMenu)
  - Existing Badge — line 56 (cert-present indicator)

- `apps/web/components/domain/broker-form.tsx` (215 lines):
  - `defaultValues` initial state — lines 54–64
  - Meta-field renders — lines 125–204 (name 125–134, brokerKind 137–152, ingestDirection 154–169, throughputTier 171–186, retentionPeriod 188–203)
  - Currently does NOT render identity fields (managed server-side) — Section 12 will add a read-only identity panel for leaf mode.

- `apps/web/app/(app)/orgs/[orgId]/projects/page.tsx` (193 lines):
  - Card grid lines 143–189 — Section 15 reshapes into tree grouping by `parentProjectId`.

- `apps/web/app/(app)/orgs/[orgId]/projects/[projectId]/page.tsx` lines 69–76: alternative new-site dialog invocation (mirror Section 16's parentSiteId option here too).

- `apps/web/app/(app)/orgs/[orgId]/settings/` directory exists; create `system-defaults/page.tsx` sibling for Section 13.

- `apps/web/app/(app)/layout.tsx` (42 lines) — pass `currentOrg.isSystemAdmin` prop to AppShell (Section 14.3) and invoke bootstrap helpers (Section 3.3).

**Reusable tree pattern:**

- `apps/web/components/devices/device-tree.tsx` (521 lines) — `TreeNode` recursive component (lines 70–231), depth-based indent `paddingLeft: ${depth * 16 + 8}px` (line 122), chevron expand/collapse (lines 125–135), parent-child grouping via Map (lines 388–405). Sections 15 and 16 should extract or mirror this pattern for projects/sites.

### Key Code Snippets

**Resolved broker shape (Decision 5) — coders MUST use exactly this shape:**

```ts
type ResolvedBroker = {
  // identity (from root, resolved via chain walk)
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
  siteId: string;          // Prisma name; physical column siteGroupId — DO NOT rename
  isDefault: boolean;
  parentBrokerId: string | null;
};
```

**Depth-limit trigger skeleton (Decision 1 + Migration Plan) — copy verbatim, repeat for Site (max 3) and Broker (max 2):**

```sql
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
    RAISE EXCEPTION '계층 깊이 제한을 초과했습니다 (Project max 3)';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
```

For Site: `"SiteGroup"` table, `parentSiteId` column, threshold `>= 3`.
For Broker: `"Site"` table (Prisma model Broker), `parentBrokerId` column, threshold `>= 2`.

**Singleton partial unique indexes (Decision 4 + Invariant 6):**

```sql
CREATE UNIQUE INDEX "Organization_one_admin"
  ON "Organization"((1)) WHERE "isSystemAdmin" = true;
CREATE UNIQUE INDEX "Site_one_system_root"
  ON "Site"((1)) WHERE "isSystemRoot" = true;
```

**Migration data-step adoption (Decision 8) — copy verbatim:**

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

Log the chosen `Organization.id`, `SiteGroup.id`, `Site.id` (Broker id) in the migration output for operator audit.

**`resolveBrokerChain` outline (Section 2.1):**

Use a single Postgres recursive CTE returning the chain top-to-bottom. Pseudocode:

```sql
WITH RECURSIVE chain AS (
  SELECT * FROM "Site" WHERE id = $1
  UNION ALL
  SELECT s.* FROM "Site" s JOIN chain c ON s.id = c."parentBrokerId"
)
SELECT * FROM chain;
```

Then in TS, merge: identity fields from the row where `isSystemRoot = true` (or the top of the chain), meta fields from the leaf row (`$1`). Wrap with `React.cache()`.

---

## Testing Plan

**Policy:** All tests below are unit/integration tests in the existing harness (vitest / jest / whatever the repo uses). Mirror tasks.md test items 1:1 with `task-X-Y` ids; no extra ad-hoc tests invented here.

### Section 2 helpers
- [ ] `task-2-4`: Unit tests for `resolveBrokerChain` and `resolveSiteBrokers` covering single-level chain, two-level chain, walk-to-root-empty case, defensive cycle short-circuit.

### Section 3 bootstraps
- [ ] `task-3-4`: Unit tests for `bootstrapSystemAdminOrg` and `bootstrapSystemRootBroker` covering empty / partial / fully-bootstrapped states.

### Section 4 systemDefaults router
- [ ] `task-4-6`: Tests — `get` returns fallbacks when empty, returns row when set; `update` rejects non-admin; `update` succeeds for admin and never touches identity fields; `bootstrap` is idempotent.

### Section 5 site.create
- [ ] `task-5-6`: Root site triggers auto-broker; sub-site does not; transaction rolls back when broker insert fails.

### Section 6 broker.list/get
- [ ] `task-6-4`: Leaf broker reads return root's cert/endpoint; root broker returns own values; meta fields come from leaf row not root.

### Section 7 broker.fork
- [ ] `task-7-4`: Fork succeeds on leaf; fails on root with `FORBIDDEN`; identity correctly snapshotted onto the leaf.

### Section 9 depth/cycle guards
- [ ] `task-9-3`: Cycle attempt rejected (both trigger and app-layer); depth-4 Project rejected; depth-4 Site rejected; depth-3 Broker rejected.

### Section 10 MQTT bridge
- [ ] `task-10-4`: Leaf broker resolves to root MQTT URL + cert; LRU cache invalidation correct on broker update.

### Section 11 brokers tab
- [ ] `task-11-8`: 기본 badge renders only when `isDefault === true`; 시스템 루트 badge only when `isSystemRoot === true`; parent chip only when `parentBrokerId` set; fork button disabled for root and disabled when `parentBrokerId === null`.

### Section 12 broker form
- [ ] `task-12-6`: Create-mode prefill from systemDefaults works; leaf mode hides identity inputs and shows read-only inherited values; root mode shows everything editable; fork button visible only on leaf.

### Section 15 project tree
- [ ] `task-15-4`: 3-level project tree renders with correct indentation and nesting.

### Section 16 site tree
- [ ] `task-16-4`: Site tree renders by `parentSiteId`; sub-site creation dialog correctly passes `parentSiteId` to mutation.

### Section 17 sub-site broker fork
- [ ] `task-17-3`: Banner shows when sub-site inherits parent brokers; fork action creates leaf with `parentBrokerId = system root` (NOT parent site's broker).

### Section 19 integration tests
- [ ] `task-19-1`: All unit tests from sections 2–17 are present.
- [ ] `task-19-2`: Full flow — admin sets template; non-admin creates root 현장; broker auto-created with root identity + template meta.
- [ ] `task-19-3`: Admin updates template; new 현장 creation inherits new defaults; existing leaves NOT affected unless re-pulled.
- [ ] `task-19-4`: Sub-site creation — no broker created; `resolveSiteBrokers` returns parent's brokers.
- [ ] `task-19-5`: Fork action — leaf becomes root; identity snapshotted; original root untouched.

### Section 20 verification gates
- [ ] `task-20-1`: `pnpm typecheck` clean across all packages.
- [ ] `task-20-2`: `pnpm test` clean (flag NEW failures beyond pre-existing `device-node.spec.tsx`).
- [ ] `task-20-3`: `openspec validate add-recursive-hierarchy-default-broker --strict` passes.
- [ ] `task-20-4`: Manual smoke: existing deployed physical board still connects after migration; new 현장 has working broker; admin can edit template; sub-site inherits parent's broker.

---

## Implementation Plan

Mirrors `openspec/changes/add-recursive-hierarchy-default-broker/tasks.md` faithfully.

### Section 1 — Prisma Schema (Wave 1 — HARD GATE A)

Files: `packages/db/prisma/schema.prisma`, `packages/db/prisma/migrations/<ts>_recursive_hierarchy_default_broker/migration.sql`.

- [ ] `task-1-1`: Add `Project.parentProjectId String?` self-FK with `onDelete: SetNull` (schema.prisma model Project lines 188–203).
- [ ] `task-1-2`: Add `Site.parentSiteId String?` self-FK with `onDelete: SetNull` (model Site lines 207–226; physical table `SiteGroup`).
- [ ] `task-1-3`: Add `Broker.parentBrokerId String?` self-FK with `onDelete: SetNull` (model Broker lines 230–257; physical table `Site`).
- [ ] `task-1-4`: Add `Organization.isSystemAdmin Boolean @default(false)` (model Organization lines 85–99).
- [ ] `task-1-5`: Add `Broker.isDefault Boolean @default(false)` (model Broker).
- [ ] `task-1-6`: Add `Broker.isSystemRoot Boolean @default(false)` (model Broker).
- [ ] `task-1-7`: Add `@@index([parentProjectId])`, `@@index([parentSiteId])`, `@@index([parentBrokerId])` on respective models.
- [ ] `task-1-8`: `pnpm prisma migrate dev --name recursive_hierarchy_default_broker --create-only`.
- [ ] `task-1-9`: Edit migration SQL — add partial unique indexes per Invariant 6 (verbatim SQL above).
- [ ] `task-1-10`: Edit migration SQL — add depth-limit trigger functions for Project (`>= 3`), Site (`>= 3` on `"SiteGroup"`), Broker (`>= 2` on `"Site"`) per skeleton above. Attach BEFORE INSERT OR UPDATE triggers per table.
- [ ] `task-1-11`: Edit migration SQL — add cycle-prevention trigger functions for all 3 entities. Same pattern: recursive CTE walking up the chain; raise if `NEW.id` appears upstream. Korean message `순환 참조는 허용되지 않습니다`.
- [ ] `task-1-12`: Edit migration SQL — data step: promote oldest org to `isSystemAdmin = true` if none (verbatim SQL above).
- [ ] `task-1-13`: Edit migration SQL — data step: adopt existing deployed broker as system root via the JOIN ordering by Device count DESC then createdAt ASC (verbatim SQL above). Add `RAISE NOTICE` lines logging chosen Organization id, SiteGroup id, Broker (physical "Site") id. **HIGH-RISK STEP — see Risk Areas.**
- [ ] `task-1-14`: `pnpm prisma migrate dev` to apply.
- [ ] `task-1-15`: `pnpm prisma generate`.

### Section 2 — Resolution Helpers (Wave 2 — depends on Section 1)

Files: `packages/api/src/lib/resolve-broker-chain.ts`, `packages/api/src/lib/resolve-site-brokers.ts`, `packages/api/src/lib/__tests__/`.

- [ ] `task-2-1`: Create `resolve-broker-chain.ts`. Export `resolveBrokerChain(brokerId: string, prisma: PrismaClient): Promise<ResolvedBroker>` using Postgres recursive CTE per snippet above. Merge identity from root, meta from leaf.
- [ ] `task-2-2`: Wrap with `React.cache()` for server components / tRPC procedures (per-request dedupe).
- [ ] `task-2-3`: Create `resolve-site-brokers.ts`. Export `resolveSiteBrokers(siteId: string, prisma: PrismaClient): Promise<ResolvedBroker[]>` per Decision 3 logic (own brokers, else walk parentSiteId, else empty).
- [ ] `task-2-4`: Unit tests per Testing Plan.

### Section 3 — Bootstrap Helpers (Wave 2 — depends on Section 1)

Files: `packages/api/src/lib/bootstrap-system-admin.ts`, `packages/api/src/lib/bootstrap-system-root-broker.ts`, `apps/web/app/(app)/layout.tsx`.

- [ ] `task-3-1`: Create `bootstrap-system-admin.ts`. Export `bootstrapSystemAdminOrg(prisma)`. Idempotent — short-circuit if any org has `isSystemAdmin = true`.
- [ ] `task-3-2`: Create `bootstrap-system-root-broker.ts`. Export `bootstrapSystemRootBroker(prisma, adminOrgId)`. Idempotent. Create placeholder Project + Site + Broker with `isSystemRoot = true`, meta defaults `MOSQUITTO/BI/MID/D1`, identity fields NULL.
- [ ] `task-3-3`: Wire both bootstraps into `apps/web/app/(app)/layout.tsx` server component after the session check. Wrap each invocation in `React.cache()` for per-request dedupe.
- [ ] `task-3-4`: Unit tests per Testing Plan.

### Section 4 — systemDefaults Router (Wave 3 — depends on Section 2, 3)

Files: `packages/api/src/routers/systemDefaults.ts`, `packages/api/src/root.ts`.

- [ ] `task-4-1`: Create `routers/systemDefaults.ts`.
- [ ] `task-4-2`: Procedure `get` (protectedProcedure): find `Broker` with `isSystemRoot = true`; if missing return hardcoded `MOSQUITTO/BI/MID/D1` fallback; resolve identity via `resolveBrokerChain` for read consistency.
- [ ] `task-4-3`: Procedure `update` (protectedProcedure): guard with `ctx.session.user`'s active org `isSystemAdmin === true`; throw 403 with `이 기능은 관리자 조직만 접근할 수 있습니다.` otherwise. Update ONLY meta-fields (`brokerKind`, `ingestDirection`, `throughputTier`, `retentionPeriod`, `name`). NEVER touch identity fields here.
- [ ] `task-4-4`: Procedure `bootstrap` (protectedProcedure, admin-only): call `bootstrapSystemRootBroker(prisma, ctx.org.id)` explicitly.
- [ ] `task-4-5`: Register `systemDefaults` router in `root.ts` (around lines 20–40).
- [ ] `task-4-6`: Tests per Testing Plan.

### Section 5 — site.create Auto-Broker (Wave 3 — depends on Section 2, 3)

File: `packages/api/src/routers/site.ts` (lines 30–54).

- [ ] `task-5-1`: Open `routers/site.ts`.
- [ ] `task-5-2`: Wrap `create` mutation in `ctx.prisma.$transaction(async (tx) => { ... })`.
- [ ] `task-5-3`: In input zod schema, add `parentSiteId: z.string().nullable().optional()`.
- [ ] `task-5-4`: After `tx.site.create({...})`: if input.parentSiteId is null, `tx.broker.findFirst({ where: { isSystemRoot: true } })`. Insert child Broker `tx.broker.create({ data: { siteGroupId: site.id, parentBrokerId: root.id, isDefault: true, name: '기본 브로커', brokerKind: root.brokerKind, ingestDirection: root.ingestDirection, throughputTier: root.throughputTier, retentionPeriod: root.retentionPeriod, /* identity fields explicitly omitted */ } })`. (Remember: Prisma field `siteId` maps to physical `siteGroupId` for Broker; field name varies by your Prisma model definition — use whichever is the FK to the parent Site/SiteGroup. CRITICAL per Invariant 1.)
- [ ] `task-5-5`: If input.parentSiteId is non-null, SKIP broker creation. Sub-sites inherit via `resolveSiteBrokers`.
- [ ] `task-5-6`: Tests per Testing Plan.

### Section 6 — broker.list / broker.get Resolution (Wave 3 — depends on Section 2)

File: `packages/api/src/routers/broker.ts` (lines 13–52).

- [ ] `task-6-1`: Open `routers/broker.ts`.
- [ ] `task-6-2`: In `list` procedure, after fetching brokers for the site, call `resolveBrokerChain(b.id, ctx.prisma)` per row. Return array of `ResolvedBroker`. (Existing `bind`/`unbind` etc. remain unchanged.)
- [ ] `task-6-3`: If `get` procedure does not exist, EITHER add `get(brokerId)` returning a resolved single broker OR rely on `list` with filter. Decision: add `get` for clarity; tasks.md treats this as optional.
- [ ] `task-6-4`: Tests per Testing Plan.

### Section 7 — broker.fork Mutation (Wave 3 — depends on Section 2)

File: `packages/api/src/routers/broker.ts`.

- [ ] `task-7-1`: Add `fork` procedure with input `z.object({ brokerId: z.string(), orgId: z.string() })`. Reject if broker has `isSystemRoot = true` or `parentBrokerId === null` with `TRPCError({ code: 'FORBIDDEN' })`.
- [ ] `task-7-2`: In transaction: resolve identity from chain via `resolveBrokerChain`. `tx.broker.update({ where: { id: brokerId }, data: { mqttCert: resolved.mqttCert, mqttKey: resolved.mqttKey, tlsServername: resolved.tlsServername, controlaiTenantId: resolved.controlaiTenantId, controlaiSiteId: resolved.controlaiSiteId, parentBrokerId: null } })`.
- [ ] `task-7-3`: Add `// TODO: trigger Apply to provision new daemon-side identity` comment per design Decision 2 — leave as follow-up.
- [ ] `task-7-4`: Tests per Testing Plan.

### Section 8 — site.list / project.list Tree Shape (Wave 3 — OPTIONAL)

Per design Decision 6: prefer flat + client-side reshape. Skip unless UI explicitly needs it.

- [ ] `task-8-1`: Keep flat `site.list` for backward compat (no change).
- [ ] `task-8-2`: Add `site.tree` procedure ONLY if UI needs it; otherwise omit.
- [ ] `task-8-3`: Same for `project.tree`.

### Section 9 — Depth & Cycle Guards in Update Procedures (Wave 3)

Files: `packages/api/src/routers/project.ts` (update lines 61–86), `packages/api/src/routers/site.ts` (update lines 56–75), `packages/api/src/routers/broker.ts` (update lines 124–145).

- [ ] `task-9-1`: In each `update` procedure: when input includes `parentXxxId`, walk the chain in app code. Reject cycles with `TRPCError({ code: 'BAD_REQUEST', message: '순환 참조는 허용되지 않습니다' })`. Reject depth violations with `TRPCError({ code: 'BAD_REQUEST', message: '계층 깊이 제한을 초과했습니다' })`.
- [ ] `task-9-2`: Wrap the Prisma update in try/catch; if Postgres trigger error fires (`raise_exception` with the Korean message), re-throw as `TRPCError` with the same message.
- [ ] `task-9-3`: Tests per Testing Plan.

### Section 10 — MQTT Bridge Walk-to-Root (Wave 4 — depends on Section 2, parallel with Wave 3)

File: `apps/mqtt-bridge/src/broker-registry.ts` (function `getBrokerConfig` lines 11–70).

- [ ] `task-10-1`: Open `broker-registry.ts`.
- [ ] `task-10-2`: Replace direct `prisma.broker.findUnique({ where: { id: brokerId } })` with `await resolveBrokerChain(brokerId, prisma)`. Build the MQTT URL (`mqtts://{host}:8883`) from the resolved identity. Continue using the daemon REST call for CA cert keyed by the resolved `controlaiTenantId`.
- [ ] `task-10-3`: Wrap `getBrokerConfig` with an in-process LRU cache (`lru-cache` package) keyed on brokerId with 5–30s TTL. Expose a `clearBrokerCache(brokerId?)` helper called by `broker.update`/`broker.fork`/`broker.delete` mutations (cross-process invalidation is out-of-scope — TTL is the safety net). **See Risk Areas.**
- [ ] `task-10-4`: Tests per Testing Plan.

### Section 11 — Brokers Tab UI (Wave 5 — depends on Wave 3)

File: `apps/web/components/brokers/brokers-client.tsx` (80 lines; rows 43–70, action menu 58–66).

- [ ] `task-11-1`: Open `brokers-client.tsx`.
- [ ] `task-11-2`: Render `<Badge variant="secondary">기본</Badge>` next to broker name when `broker.isDefault === true`.
- [ ] `task-11-3`: Render `<Badge variant="default">시스템 루트</Badge>` next to broker name when `broker.isSystemRoot === true`.
- [ ] `task-11-4`: When `broker.parentBrokerId` is set, render small chip `"← 부모: {parentName}"`. Parent name resolved from same list query (build a map `id -> name` once).
- [ ] `task-11-5`: In DropdownMenu, add `"부모에서 분리 (포크)"` item. Disable when `broker.isSystemRoot === true` or `broker.parentBrokerId === null`.
- [ ] `task-11-6`: Wire fork action to `trpc.broker.fork.useMutation`. On success, `trpc.useUtils().broker.list.invalidate()`.
- [ ] `task-11-7`: Hide the delete action entirely when `broker.isSystemRoot === true` (UI defense; backend still rejects per Risks table).
- [ ] `task-11-8`: Tests per Testing Plan.

### Section 12 — Broker Form Identity Hiding (Wave 5 — depends on Wave 3)

File: `apps/web/components/domain/broker-form.tsx` (215 lines; defaults 54–64, meta renders 125–204).

- [ ] `task-12-1`: Open `broker-form.tsx`.
- [ ] `task-12-2`: Add `mode: 'create' | 'edit'` prop (or derive from `existingBroker !== undefined`).
- [ ] `task-12-3`: In create mode, fetch `trpc.systemDefaults.get.useQuery()` and merge result into `defaultValues` for the 4 meta-field selects.
- [ ] `task-12-4`: In edit mode on a leaf (`existingBroker.parentBrokerId !== null`): keep meta-field selects editable; add a read-only identity panel below showing inherited values with the note `시스템 루트에서 상속`. Add a `포크하여 ID 편집` button that triggers `trpc.broker.fork.useMutation`.
- [ ] `task-12-5`: In edit mode on a root (`parentBrokerId === null`): keep current behavior — all fields editable.
- [ ] `task-12-6`: Tests per Testing Plan.

### Section 13 — System Defaults Admin Page (Wave 5 — depends on Wave 3)

Files: `apps/web/app/(app)/orgs/[orgId]/settings/system-defaults/page.tsx` (NEW), `apps/web/app/(app)/orgs/[orgId]/settings/system-defaults/system-defaults-form.tsx` (NEW).

- [ ] `task-13-1`: Create `page.tsx` async server component. Fetch `currentOrg` via the existing org-context helper.
- [ ] `task-13-2`: If `currentOrg.isSystemAdmin === false`, render forbidden message `이 기능은 관리자 조직만 접근할 수 있습니다.` Do NOT render the form.
- [ ] `task-13-3`: If admin, fetch resolved root via `trpc.systemDefaults.get` (server-side) and pass to `<SystemDefaultsForm initialValues={...} />`.
- [ ] `task-13-4`: Create client component `system-defaults-form.tsx` with 4 selects (kind/ingest/throughput/retention). Submit calls `trpc.systemDefaults.update`. Use existing form primitives from `apps/web/components/domain/broker-form.tsx` for consistency.
- [ ] `task-13-5`: Read-only identity panel below the form: endpoint URL, `controlaiTenantId`, cert thumbprint (first 8 chars of SHA-256 fingerprint of `mqttCert`).
- [ ] `task-13-6`: `사보이드 데몬에 재프로비저닝` button that navigates to the existing Apply pipeline UI for the root broker. If single-broker Apply UI does not exist yet, render the button disabled with tooltip and add a TODO comment for follow-up.
- [ ] `task-13-7`: Korean heading `시스템 기본 브로커` per Decision 11.

### Section 14 — Sidebar Item (Wave 5 — depends on Wave 3)

Files: `apps/web/components/layout/app-shell.tsx` (org branch lines 189–232), `apps/web/app/(app)/layout.tsx`.

- [ ] `task-14-1`: Open `app-shell.tsx`.
- [ ] `task-14-2`: Accept `isSystemAdmin?: boolean` prop on `AppShell`.
- [ ] `task-14-3`: In `apps/web/app/(app)/layout.tsx`, pass `currentOrg.isSystemAdmin` down to `<AppShell isSystemAdmin={...} />`.
- [ ] `task-14-4`: In the org-level sidebar nav array (around lines 80–103 / 189–232), conditionally append `{ label: '시스템 기본값', href: \`/orgs/\${currentOrg.id}/settings/system-defaults\`, icon: ShieldCheck }` after Settings when `isSystemAdmin === true`.
- [ ] `task-14-5`: Import `ShieldCheck` from `lucide-react`.

### Section 15 — Project Tree List (Wave 5 — depends on Wave 3)

File: `apps/web/app/(app)/orgs/[orgId]/projects/page.tsx` (lines 143–189 card grid).

- [ ] `task-15-1`: Open `projects/page.tsx`.
- [ ] `task-15-2`: Group flat list by `parentProjectId` (build parent → children Map). Render tree: each level indented by 16px. Reuse the indentation pattern from `apps/web/components/devices/device-tree.tsx` line 122. For the card grid: render top-level projects, with child projects indented inside the same card OR nested as sub-cards.
- [ ] `task-15-3`: In `app-shell.tsx` Projects section (lines 210–232 — but careful re Wave 5 conflict with Section 14): render child projects nested under parents with a small chevron disclosure (reuse `ChevronRight/ChevronDown` from `device-tree.tsx` 125–135).
- [ ] `task-15-4`: Tests per Testing Plan.

### Section 16 — Contextual Project Sidebar Site Tree (Wave 5 — depends on Wave 3)

Files: `apps/web/components/layout/app-shell.tsx` (project-context branch lines 150–187, new-site dialog 235–270), `apps/web/app/(app)/orgs/[orgId]/projects/[projectId]/page.tsx` (alternative dialog lines 69–76).

- [ ] `task-16-1`: Open `app-shell.tsx`.
- [ ] `task-16-2`: Group `sites` (fetched at lines 65–68) by `parentSiteId`. Render tree using the device-tree indentation pattern. Each indent level = 16px.
- [ ] `task-16-3`: Update the new-site dialog (lines 235–270) to accept an optional `parentSiteId`. Add a select / autocomplete listing existing root sites within the project. Pass `parentSiteId` to `trpc.site.create.useMutation`. Mirror the change in `projects/[projectId]/page.tsx` dialog (lines 69–76).
- [ ] `task-16-4`: Tests per Testing Plan.

### Section 17 — Sub-Site Broker Fork Action (Wave 5 — depends on Section 11, 12)

File: `apps/web/components/brokers/brokers-client.tsx` (extend) — or a sibling component for the banner.

- [ ] `task-17-1`: On the Brokers tab of a sub-site (i.e., the current Site has `parentSiteId !== null` AND the broker list came from `resolveSiteBrokers` walking up), render banner: `이 현장은 부모 현장의 브로커를 사용 중입니다.`
- [ ] `task-17-2`: Add button `브로커 분리 (이 현장에서 독립 사용)` that creates a fresh leaf broker on the sub-site itself with `parentBrokerId = system root` (NOT the parent site's broker). Wire to a new `trpc.broker.createLeafForSite` or reuse existing `broker.create` with the right inputs.
- [ ] `task-17-3`: Tests per Testing Plan.

### Section 18 — Shared Types (Wave 2 or Wave 3, orthogonal)

File: `packages/shared-types/src/enums.ts` (existing enums lines 14–36) + a new file or extension for `ResolvedBroker`.

- [ ] `task-18-1`: Export `ResolvedBroker` type (per Decision 5 / snippet above) from `@controlai-web/shared-types`.
- [ ] `task-18-2`: Verify `BrokerKind`, `IngestDirection`, `ThroughputTier`, `RetentionPeriod` enums are exported (they already are per explorer — confirm and add `export` if missing).

### Section 19 — Integration Tests (Wave 6 — depends on Waves 3–5)

- [ ] `task-19-1`: Verify unit tests from sections 2–17 are present.
- [ ] `task-19-2`: Integration: admin sets template, non-admin creates 현장, broker auto-created with root identity + template meta.
- [ ] `task-19-3`: Integration: admin updates template, new 현장 inherits new defaults, existing leaves NOT affected.
- [ ] `task-19-4`: Integration: sub-site creation — no broker created, `resolveSiteBrokers` returns parent's brokers.
- [ ] `task-19-5`: Integration: fork action — leaf becomes root, identity snapshotted.

### Section 20 — Verification Gates (Wave 6)

- [ ] `task-20-1`: `pnpm typecheck` clean.
- [ ] `task-20-2`: `pnpm test` clean (flag NEW failures beyond pre-existing `device-node.spec.tsx`).
- [ ] `task-20-3`: `openspec validate add-recursive-hierarchy-default-broker --strict` passes.
- [ ] `task-20-4`: Manual smoke per testing plan item.

### Section 21 — Documentation (Wave 6)

- [ ] `task-21-1`: Add design notes to `.slash/design/` if needed (hierarchy UI patterns + fork UX).
- [ ] `task-21-2`: Update README only if external API surface changes (none expected).

### Section 22 — Spec Lifecycle (Wave 6)

- [ ] `task-22-1`: `openspec validate add-recursive-hierarchy-default-broker --strict`.
- [ ] `task-22-2`: Sync via `openspec-sync-specs` skill.
- [ ] `task-22-3`: Archive via `openspec-archive-change` skill.

---

## Delegation Notes

### File Boundaries (strict — no two coders may write the same file at the same time)

| File | Owner |
|------|-------|
| `packages/db/prisma/schema.prisma` | Coder A (Wave 1) |
| `packages/db/prisma/migrations/.../migration.sql` | Coder A (Wave 1) |
| `packages/api/src/lib/resolve-*.ts` | Coder B (Wave 2) |
| `packages/api/src/lib/bootstrap-*.ts` | Coder C (Wave 2) |
| `apps/web/app/(app)/layout.tsx` | Coder C (Wave 2 — bootstrap wire) + Coder N (Wave 5 — pass isSystemAdmin prop). **Run sequentially.** |
| `packages/api/src/routers/systemDefaults.ts` | Coder E (Wave 3) |
| `packages/api/src/root.ts` | Coder E (Wave 3) |
| `packages/api/src/routers/site.ts` | Coder F (Wave 3 create) + Coder I (Wave 3 update for cycle/depth). **Run sequentially within Wave 3 or merge into one coder.** |
| `packages/api/src/routers/broker.ts` | Coder G (list/get) + Coder H (fork) + Coder I (update guard). **Merge into one coder OR run as Batches G→H→I.** |
| `packages/api/src/routers/project.ts` | Coder I (Wave 3 update guard) — sole owner. |
| `apps/mqtt-bridge/src/broker-registry.ts` | Coder J (Wave 4) |
| `apps/web/components/brokers/brokers-client.tsx` | Coder K (Wave 5) + Coder Q (Wave 5 sub-site banner). **Run sequentially K→Q.** |
| `apps/web/components/domain/broker-form.tsx` | Coder L (Wave 5) |
| `apps/web/app/(app)/orgs/[orgId]/settings/system-defaults/page.tsx` | Coder M (Wave 5 — NEW file) |
| `apps/web/app/(app)/orgs/[orgId]/settings/system-defaults/system-defaults-form.tsx` | Coder M (Wave 5 — NEW file) |
| `apps/web/components/layout/app-shell.tsx` | Coder N (Wave 5 sidebar item) + Coder P (Wave 5 site tree) + Coder O (Wave 5 project tree sidebar). **Run as Batch N→P→O OR merge into ONE coder.** Strongly recommend single owner. |
| `apps/web/app/(app)/orgs/[orgId]/projects/page.tsx` | Coder O (Wave 5) |
| `apps/web/app/(app)/orgs/[orgId]/projects/[projectId]/page.tsx` | Coder P (Wave 5 new-site dialog mirror) |
| `packages/shared-types/src/enums.ts` + new `ResolvedBroker` file | Coder D (orthogonal — any wave ≥ 1) |

### Batches

#### Batch 1 — Wave 1 (Schema Foundation)
- [ ] Coder A: Section 1 (all 15 tasks). Files: `schema.prisma` + new migration folder.

#### Batch 2 — Wave 2 (Helpers + Bootstraps, parallel after GATE A)
- [ ] Coder B: Section 2 (resolve-*). Files: `packages/api/src/lib/resolve-broker-chain.ts`, `resolve-site-brokers.ts`, tests.
- [ ] Coder C: Section 3 (bootstrap-*). Files: `bootstrap-system-admin.ts`, `bootstrap-system-root-broker.ts`, `apps/web/app/(app)/layout.tsx` (bootstrap wire only — do NOT add AppShell props here).
- [ ] Coder D (optional, can start anytime ≥ Wave 1): Section 18 shared types. Files: `packages/shared-types/src/enums.ts` + new file for `ResolvedBroker`.

#### Batch 3 — Wave 3 (Server Contracts, parallel after GATE B)
- [ ] Coder E: Section 4 (systemDefaults router + root.ts registration). Files: `routers/systemDefaults.ts`, `root.ts`.
- [ ] Coder F+I: Sections 5 + 9 (site.ts create + update guards). Files: `routers/site.ts`. ONE COMBINED CODER for this file.
- [ ] Coder G+H+I: Sections 6 + 7 + 9 (broker.ts list/get/fork/update guards). Files: `routers/broker.ts`. ONE COMBINED CODER for this file.
- [ ] Coder I (residual): Section 9 for `routers/project.ts` only. File: `routers/project.ts`.

#### Batch 4 — Wave 4 (MQTT Bridge, parallel with Wave 3 after GATE B)
- [ ] Coder J: Section 10. Files: `apps/mqtt-bridge/src/broker-registry.ts`.

#### Batch 5 — Wave 5 (UI, parallel after GATE C)
- [ ] Coder K: Section 11 (brokers tab). File: `brokers-client.tsx` (Q follows in same coder if possible).
- [ ] Coder L: Section 12 (broker form). File: `broker-form.tsx`.
- [ ] Coder M: Section 13 (system defaults page). Files: NEW `settings/system-defaults/page.tsx` + `system-defaults-form.tsx`.
- [ ] Coder N+O+P: Sections 14 + 15 + 16. File: `app-shell.tsx` (single coder OWNS this file end-to-end). Plus `projects/page.tsx` (Section 15) and `projects/[projectId]/page.tsx` dialog mirror (Section 16). Also wires `apps/web/app/(app)/layout.tsx` prop add.
- [ ] Coder Q (or merged into K): Section 17 (sub-site fork action). File: `brokers-client.tsx` (extension of K).

#### Batch 6 — Wave 6 (Verification + Spec Lifecycle, sequential)
- [ ] Coder R: Section 19 integration tests.
- [ ] Coder S: Section 20 verification gates.
- [ ] Coder T: Sections 21 + 22.

### Dependencies (why this order exists)

- Wave 1 → Wave 2: Helpers import the new Prisma client types (`parentBrokerId`, `isSystemRoot`, etc.).
- Wave 2 → Wave 3: All routers import `resolveBrokerChain` / `resolveSiteBrokers` / bootstrap helpers.
- Wave 2 → Wave 4: `broker-registry.ts` imports `resolveBrokerChain`.
- Wave 3 → Wave 5: UI consumes new tRPC procedures (`systemDefaults.get`, `broker.fork`, resolved shapes from `broker.list`).
- Wave 5 → Wave 6: Integration tests require all UI surfaces wired.

### Risk Areas

#### Risk 1 — Migration adoption (Section 1.13) HIGH

The data step `UPDATE "Site" SET "isSystemRoot" = true WHERE id = (SELECT ... ORDER BY Device count DESC, createdAt ASC LIMIT 1)` ADOPTS an existing deployed broker as the system root. If multiple orgs exist and the wrong org is `isSystemAdmin`, the wrong broker gets adopted and existing boards may be misattributed.

**Mitigation:**
- Add `RAISE NOTICE` for chosen `Organization.id`, `SiteGroup.id`, Broker (physical "Site") id.
- Document operator follow-up SQL: `UPDATE "Site" SET isSystemRoot = false WHERE id = '<wrong>'; UPDATE "Site" SET isSystemRoot = true WHERE id = '<right>';` wrapped in a single transaction (partial unique index forbids two true rows simultaneously).
- Confirm with operator BEFORE running migration in prod.

#### Risk 2 — MQTT bridge cache invalidation (Section 10.3) MEDIUM

LRU cache in `broker-registry.ts` is in-process. If the broker is updated via tRPC, the bridge process won't know until TTL expires (5–30s).

**Mitigation:**
- Keep TTL ≤ 30s so stale reads can only persist briefly.
- Expose `clearBrokerCache(brokerId)` and call it from `broker.update` / `broker.fork` / `broker.delete` IF the bridge runs in the same process. If bridge is a separate process, document the TTL as the staleness bound. Cross-process invalidation (Redis pub/sub) is out-of-scope for this change.

#### Risk 3 — Partial unique indexes (Section 1.9) MEDIUM

Singleton invariants via `CREATE UNIQUE INDEX ... ON "Site"((1)) WHERE "isSystemRoot" = true` reject concurrent transitions. If `bootstrapSystemRootBroker` races with itself (two concurrent requests), one transaction wins, the other gets a unique violation.

**Mitigation:**
- Both bootstrap helpers must short-circuit on existence check INSIDE a transaction or accept and swallow the unique violation as "already bootstrapped." Add idempotency guards.
- React `cache()` per-request reduces but does not eliminate the race.

#### Risk 4 — `broker.ts` multi-coder conflicts (Section 6 + 7 + 9) MEDIUM

Sections 6, 7, and 9 all touch `routers/broker.ts`. If three coders run in parallel they will conflict.

**Mitigation:** Assign Sections 6 + 7 + 9 (for broker.ts) to a SINGLE coder. Same for `app-shell.tsx` (Sections 14 + 15 sidebar + 16) and `site.ts` (Sections 5 + 9).

#### Risk 5 — Prisma model vs physical table confusion LOW (per-coder discipline)

Easy to write `ALTER TABLE "Broker"` (wrong — physical table is `"Site"`) or `prisma.site` when meaning the Broker model.

**Mitigation:** Invariant 2 documented at top of plan. Migration reviewers must check every SQL `ALTER TABLE` against the model→table mapping.

#### Risk 6 — Korean copy drift LOW (visual)

Easy to misspell Korean strings.

**Mitigation:** Invariant 4 table in this plan; copy-paste from there directly. Add a smoke check in tests for badge text equality.

### Verification Checkpoints

| After | What to verify |
|-------|---------------|
| Section 1 (Wave 1) | `pnpm prisma migrate dev` succeeds; partial unique indexes present (`SELECT indexname FROM pg_indexes WHERE indexname IN ('Organization_one_admin','Site_one_system_root')`); migration log shows chosen IDs for adoption step. |
| Sections 4–8 (Wave 3) | tRPC procedures appear in router type; `trpc.systemDefaults.get` returns either resolved row or fallback; `trpc.site.create` with `parentSiteId=null` creates broker; `parentSiteId='x'` does not. |
| Section 10 (Wave 4) | `getBrokerConfig(leafId)` returns root's MQTT URL + cert; cache hit on second call within TTL. |
| UI sections 11–17 (Wave 5) | Manual UI walkthrough: 기본 + 시스템 루트 badges render; parent chip shows; fork action gated correctly; admin sidebar item appears for admin org only; project + site tree renders. |
| Section 19 integration tests (Wave 6) | All 5 integration scenarios green. |
| Section 20 gates (Wave 6) | typecheck + tests + `openspec validate --strict` all clean; manual smoke confirms physical board reconnects. |

---

## Done Criteria

- [ ] All `todos` in frontmatter are `status: done` and matching body checklists are `[x]`.
- [ ] Tests per Testing Plan are present and green.
- [ ] OpenSpec tasks: every item in `openspec/changes/add-recursive-hierarchy-default-broker/tasks.md` is `- [x]`.
- [ ] `openspec validate add-recursive-hierarchy-default-broker --strict` passes (Section 20.3 / 22.1).
- [ ] `pnpm typecheck` and `pnpm test` clean across all packages (Sections 20.1, 20.2).
- [ ] Manual smoke confirms: (a) existing deployed board still connects after migration, (b) new root 현장 has working auto-broker, (c) admin can edit template via `/orgs/[orgId]/settings/system-defaults`, (d) sub-site Brokers tab inherits parent's broker chain.
- [ ] Spec synced + archived per Section 22.

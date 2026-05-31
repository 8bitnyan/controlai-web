# Add Recursive Hierarchy + System Default Broker

## Why

Three connected gaps surfaced during the post-`rename-site-hierarchy-ui` review:

1. **Empty Brokers tab on every new 현장.** Users must manually create at least one broker before any device/gateway can talk to the daemon. ~95% of the time the chosen settings are identical to whatever the sandbox daemon shipped with.
2. **No way to share an existing broker across multiple 현장.** A physical board provisioned today is bound to one Broker row's cert / endpoint / `controlaiTenantId`. If the user creates a second 현장 representing a related zone (e.g., 'A동 3층 제어실' under 'A동'), they cannot reuse the parent's broker — the second 현장 either gets a brand-new daemon-side identity (so the board now needs two connections) or remains broker-less.
3. **No structural way to express facility hierarchy.** Real-world deployments nest naturally: `공장 → 동 → 라인`, `A동 → 3층 → 제어실`. Today, `Project` and `Site` are both flat lists keyed only on `name`. Power-users hack around this with naming conventions, which doesn't scale.

This change introduces **bounded recursive hierarchies** on `Project`, `Site` (현장), and `Broker`, plus a **system-wide default broker template** owned by a designated admin organization. Every new 현장 receives an auto-created child Broker that inherits identity (cert, endpoint, `controlaiTenantId`, group_id) from the system root, so existing physical boards keep working without re-provisioning and new 현장 connect transparently through the same daemon-side identity.

## What Changes

### Schema — Recursive Self-Reference Columns

- **ADDED** `Project.parentProjectId String?` — optional FK to another Project. Forms a tree; max depth 3 (root → child → grandchild). Enforced at write time by a recursive-CTE check or trigger.
- **ADDED** `Site.parentSiteId String?` — optional FK to another Site. Max depth 3. Inheritance: a child Site SHALL resolve its broker chain by walking up parents until it hits a Site with explicitly-owned brokers (or the root).
- **ADDED** `Broker.parentBrokerId String?` — optional FK to another Broker. Max depth 2 (root → leaf). Identity fields (`mqttCert`, `mqttKey`, `controlaiTenantId`, `controlaiSiteId`, `tlsServername`, endpoint) on a leaf SHALL be NULL and resolved by walking to the root at read time; only meta-fields (`brokerKind`, `ingestDirection`, `throughputTier`, `retentionPeriod`, `name`) are overridable on leaves.

### Schema — System Admin and Default Broker

- **ADDED** `Organization.isSystemAdmin Boolean @default(false)` — flag identifying the singleton admin org. Enforced via partial unique index `WHERE isSystemAdmin = true`. Bootstrap promotes the oldest org if none exists.
- **ADDED** `Broker.isDefault Boolean @default(false)` — marks brokers auto-created on `site.create`. Used for `"기본"` badge rendering.
- **ADDED** `Broker.isSystemRoot Boolean @default(false)` — marks the singleton system-wide root broker owned by the admin org. At most one Broker row may have this set. Enforced via partial unique index. Editing the kind/ingest/throughput/retention of this row mutates the template inherited by all auto-created child brokers.

(No separate `SystemDefaultBroker` table — the root Broker row itself IS the template, eliminating duplication and giving the admin a real Broker to provision once against the sandbox daemon.)

### Server (tRPC + Prisma)

- **ADDED** `trpc.systemDefaults.get` — public read. Returns the `isSystemRoot` Broker row's editable fields (kind/ingest/throughput/retention) or hardcoded fallbacks (`MOSQUITTO/BI/MID/D1`).
- **ADDED** `trpc.systemDefaults.update` — admin-only mutation gated by `currentOrg.isSystemAdmin === true`. Updates the editable fields of the `isSystemRoot` Broker row; identity fields (cert/endpoint/etc.) are NOT touched here.
- **ADDED** `trpc.systemDefaults.bootstrap` — admin-only. Creates the singleton root Broker if absent (used during initial setup before any 현장 exist).
- **MODIFIED** `trpc.site.create` — in a single transaction: insert Site row, look up `isSystemRoot` Broker (the root), insert a child Broker with `parentBrokerId = root.id`, `isDefault = true`, `name = "기본 브로커"`, meta-fields cloned from root, identity fields NULL.
- **MODIFIED** `trpc.broker.list` and any other broker-read procedure — resolve identity fields via a walk-to-root helper at read time so callers see the effective cert/endpoint regardless of where the broker sits in the chain.
- **MODIFIED** `apps/mqtt-bridge/src/broker-registry.ts` `getBrokerConfig` — same walk-to-root resolution before constructing the MQTT URL and reading CA cert. Preserves wire compatibility for already-deployed boards: the URL they connect to remains the root broker's URL.
- **ADDED** Prisma helper `resolveBrokerChain(brokerId)` returning the parent-walk array, used by reads and the broker-registry.
- **ADDED** Prisma helper `resolveSiteBrokers(siteId)` returning the effective broker list for a Site: own brokers if any, else recursively the parent Site's brokers.
- **ADDED** Insert-time depth guards: triggers (or app-layer pre-insert checks) reject Project insert with depth > 3, Site insert with depth > 3, Broker insert with depth > 2. Reject inserts that would create cycles.
- **ADDED** Bootstrap helpers: `bootstrapSystemAdminOrg()` (promotes oldest org) and `bootstrapSystemRootBroker(orgId)` (creates the root Broker for the admin org if absent, seeded with hardcoded MOSQUITTO/BI/MID/D1).

### UI

- **ADDED** new page `/orgs/[orgId]/settings/system-defaults` — admin-gated. Form mirrors broker-form's editable fields. The admin can also see identity fields (read-only) and a button to provision/re-provision the root broker against the sandbox daemon.
- **ADDED** sidebar item "시스템 기본값" — visible only when `currentOrg.isSystemAdmin`.
- **MODIFIED** Brokers tab list (`brokers-client.tsx`) — render `"기본"` badge on `isDefault === true`, `"시스템 루트"` badge on `isSystemRoot === true`, and a small parent-chip ("← 부모: {parentName}") on leaves that have a `parentBrokerId`. Action menu adds `"부모에서 분리 (포크)"` for leaves.
- **MODIFIED** `broker-form.tsx` — create mode prefills from `trpc.systemDefaults.get`; edit mode hides identity fields on leaf brokers (they're inherited from root and not editable).
- **MODIFIED** project list / sidebar — render projects as a tree when they have children. Indent child projects under parents. Same for 현장 list inside a project.
- **MODIFIED** contextual project sidebar (from prior rename-site-hierarchy-ui iteration) — site list now renders as a tree using `parentSiteId`. Sub-sites are indented under their parents.

### Migration Plan

1. Schema additions for parent FKs and flags (non-breaking, all columns nullable or default false).
2. Seed: promote oldest org to `isSystemAdmin = true` if none exists.
3. Seed: for the admin org, if `ControlaiInstance` exists and no `isSystemRoot` Broker exists yet, create one root Broker copying the org's current ControlaiInstance's `baseURL`, `bearerTokenEnc`, and the operator-supplied cert / `controlaiTenantId` / `controlaiSiteId`. This **adopts** the existing deployed daemon as the system root so already-connected boards keep their identity.
4. Data step: existing Broker rows (created before this change) retain `parentBrokerId = NULL`, `isDefault = false`, `isSystemRoot = false`. They continue to function as standalone brokers identical to today.

## Impact

### Affected Code
- `packages/db/prisma/schema.prisma` — 3 new FK columns, 3 new boolean flags, 3 partial unique indexes
- `packages/db/prisma/migrations/<ts>_recursive_hierarchy_default_broker/` — new migration with depth-check triggers
- `packages/api/src/routers/site.ts` — transaction wrap + auto-broker insert
- `packages/api/src/routers/broker.ts` — read-side resolution, fork mutation, depth guards
- `packages/api/src/routers/project.ts` — accept `parentProjectId`, depth guards
- `packages/api/src/routers/systemDefaults.ts` — NEW
- `packages/api/src/lib/resolve-broker-chain.ts` — NEW helper
- `packages/api/src/lib/resolve-site-brokers.ts` — NEW helper
- `packages/api/src/lib/bootstrap-system-admin.ts` — NEW
- `packages/api/src/lib/bootstrap-system-root-broker.ts` — NEW
- `apps/mqtt-bridge/src/broker-registry.ts` — walk-to-root resolution before MQTT URL build
- `apps/web/app/(app)/orgs/[orgId]/settings/system-defaults/page.tsx` — NEW
- `apps/web/components/layout/app-shell.tsx` — sidebar item + tree-render projects/sites
- `apps/web/components/brokers/brokers-client.tsx` — badges + parent chip + fork action
- `apps/web/components/domain/broker-form.tsx` — template prefill + identity-hidden mode for leaves

### Wire Compatibility
- **None broken.** JWT `siteId` claim and MQTT topic format unchanged. tRPC input field names unchanged. Existing Broker rows with `parentBrokerId = NULL` behave identically to today. Physical boards already connected to a specific broker stay connected because identity is preserved on the root, and the root is created by ADOPTING the deployed daemon's existing config during migration step 3.

### User Experience
- New 현장 ships with a working broker immediately — Brokers tab no longer empty.
- Sub-sites can be modeled (e.g., '제어실' under '3층' under 'A동') and share the parent's broker transparently.
- Admin sees a real Broker row marked `"시스템 루트"` they can re-provision against the daemon when needed.
- Power users can fork a leaf broker into its own identity via an explicit action (no accidental divergence).

### Risks
- Recursive queries add per-request overhead. Mitigation: cap depth low (3/3/2) and materialize the resolution at read time with a single Postgres recursive CTE.
- Migration adopting the existing daemon as the system root requires correct identification of which `ControlaiInstance`/Broker to promote. If multiple orgs exist on day-zero, the operator must verify the chosen admin org owns the right daemon. Mitigation: migration logs the chosen IDs; operator can run a follow-up SQL flip if needed.
- Cycle prevention: insert-time triggers + app-layer checks. Both layers reject cycles independently.

### Testing
- Unit: depth guard rejects depth-4 inserts on each entity; cycle insert is rejected; resolution helpers return correct chain.
- Integration: `site.create` inside a sub-site inherits root's identity; admin update of root propagates to leaves' meta-fields; fork action snapshots identity onto the leaf and clears `parentBrokerId`.
- E2E manual: existing deployed board still connects after migration; new 현장 (root and sub) gets working broker; admin can re-provision the root.

## Not in Scope

- Per-org default broker templates (one system-wide root is the design).
- Project / Site identity inheritance beyond brokers (e.g., shared dashboards). Out of scope for this change; can come later.
- UI for moving an existing Site to a new parent (drag-drop reparenting). The schema supports it; the UI is deferred.
- Retroactive auto-broker creation in existing 현장 (forward-only — only sites created after migration get auto-brokers).
- Re-provisioning daemon-side state via tRPC (admin can trigger it via the new page, but the actual daemon REST call delegation is the existing Apply pipeline; no new Apply ops).

## Coordination

- **Builds on**: `restructure-site-hierarchy` (Broker model exists), `rename-site-hierarchy-ui` (Brokers tab + sidebar tree exist), `add-default-daemon-sandbox` (org → ControlaiInstance binding exists)
- **Conflicts with**: none currently in `openspec/changes/`
- **Supersedes**: the earlier `add-system-default-broker` draft (renamed into this change)

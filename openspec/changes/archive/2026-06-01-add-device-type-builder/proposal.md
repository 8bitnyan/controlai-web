# Change: Add tag-based device-type registry, admin device-type builder UI, and system-admin role

## Why

The current device-type system is hardcoded per-node in `node-types.ts` and ProtocolFamily/PortType cannot model real-world device connections: `daejak-vm` (zero ports) cannot express "plugs into sensor-input child slot" because sensor ports are forced `direction: 'out'` by schema rule, and protocol families do not capture physical slot semantics. The device catalog must shift from code-defined manifests to a DB-backed registry so the team can extend the catalog at runtime as new vendors and device models arrive, without a code deploy.

The user explicitly chose: (a) flat kebab-case tags (`provides: string[]` / `accepts: string[]`) replacing ProtocolFamily; (b) single DB-backed `DeviceType` model with versioning and soft-delete; (c) a new `system-admin` role (distinct from org ADMIN) who curates device types; (d) a full-featured `/admin/device-types` page with filterable list, tag-driven autocomplete, live visual node preview, port editor with drag-reorder, and real-time SSE broadcast on mutations.

### Background research

See `.slash/workspace/research/researcher-reactflow-dynamic-ports.md` (dynamic port rendering on schema-driven nodes), `researcher-node-edge-compatibility.md` (tag-based connection systems across 12 mature visual-node tools), and `researcher-schema-driven-admin-forms.md` (react-hook-form + Zod patterns for complex admin forms). The tag model has no exact precedent in mature systems but mirrors LiteGraph's comma-separated types and NodeGraphQt's accept/reject lists, with simpler matching logic (intersection-only).

## What Changes

### 1. Tag-based connection model in `device-type-registry`

The `device-type` capability replaces ProtocolFamily/PortType with flat kebab-case tags per port. Each port has `provides: string[]` (what the port outputs) and `accepts: string[]` (what the port consumes). Connection validation: `sourcePort.provides ∩ targetPort.accepts ≠ ∅`. Wildcard `"*"` in either list matches all. For bidirectional ports (`direction: 'bidir'`), both lists are set. PortType remains visual-only (icon/color indicator, not connection-blocking). Category stays first-class (sensor, gateway, broker, ingest, tsdb, monitoring). PIPELINE_EDGES allowlist replaced by implicit ports with reserved tags: `mqtt-stream` (broker↔ingest), `metric-stream` (ingest/tsdb→monitoring), `rs485-uplink` (sensor→gateway).

### 2. DB-backed device-type registry with versioning in `device-type-registry`

New Prisma model `DeviceType` (instance-global scope, single JSONB column for normalized lookups on `id`/`source`/`category`/`displayName`/`manufacturer`/`model`; `tags: text[]` with GIN index for autocomplete; `major.minor` semver-lite version; `deletedAt` for soft-delete). Boot idempotent upsert from code manifests ONLY when no DB row exists (preserves admin edits). Deletion blocked when any `Device.deviceTypeId` reference exists OR any `NodeConfig.nodes[].data.deviceTypeId` JSON reference exists.

### 3. New capability `device-type-builder` 

Instance-wide `/admin/device-types` route guarded by `systemAdminProcedure`. **List page**: filterable table with category filter + tag-faceted sidebar + version/source columns. **Editor**: two-column layout (accordion form left, live `device-node.tsx` ReactFlow preview right). **Port editor**: @dnd-kit drag-reorder + collapse. **Tag chip input**: custom shadcn Badge + Command wrapper with autocomplete from `SELECT DISTINCT unnest(tags)` + reserved-tag badge styling. **Visual config-schema builder**: replaces hardcoded `SensorDataSchema`/`GatewayDataSchema` in node-types.ts — form generates JSON schema from UI. Full diff audit on every mutation. i18n displayName + port labels via `Record<string, string>`. Realtime SSE broadcast when a type changes.

### 4. System-admin role in `organization-admin`

New `User.isSystemAdmin Boolean @default(false)` column. `SYSTEM_ADMIN_EMAILS` env var seeds the flag during `bootstrapAdmin()` ONLY (NOT on every login). New `systemAdminProcedure` tRPC middleware (guards all `/admin/device-types` routes). Org ADMIN retains canvas+config edit powers; ONLY system-admin mutates device types.

### Device-lifecycle modification (brief)

NodeConfig.nodes JSON gains optional `deviceTypeVersion` field. Canvas shows "upgrade available" badge per outdated node. Semver-lite breaking-edit detection: port removed/renamed/direction-flipped/accepts-or-provides narrowed/maxCount reduced/category changed triggers warning. Per-node migration UI with port-id mapping when upgrading.

## Impact

**Affected capabilities**: MODIFIED `device-type-registry`, `organization-admin`; NEW `device-type-builder`; MODIFIED `device-lifecycle`.

**Code changes** (by package):
- `packages/shared-types/src/`: node-types.ts (DELETE-CANDIDATE), connection-rules.ts (DELETE), device-types/{schema.ts, registry.ts, protocol-families.ts (DELETE), port-types.ts, default-data.ts, manifests/* (15 files migrated to DB)}
- `packages/api/src/`: routers/{deviceType.ts (NEW), nodeConfig.ts, apply.ts}, lib/{apply-planner.ts, device-internal.ts, bootstrap-admin.ts}, trpc.ts (add systemAdminProcedure)
- `packages/db/prisma/`: schema.prisma (add DeviceType + DeviceTypeVersion + User.isSystemAdmin)
- `apps/web/`: app/(app)/admin/device-types/{page.tsx, new/page.tsx, [id]/edit/page.tsx} (NEW), components/canvas/{canvas.tsx, device-node.tsx}, stores/canvas-store.ts

**DB migrations**: (1) add User.isSystemAdmin; (2) add DeviceType + DeviceTypeVersion tables; (3) app-layer migration: populate NodeConfig.nodes[].deviceTypeVersion from Device.deviceTypeId lookups.

**Breaking changes** in five phases behind flags:
1. **Schema-additive**: tags + existing protocols coexist; no validation changes
2. **Dual-mode validation** (USE_TAG_VALIDATION=true): `validateConnection` accepts both old ProtocolFamily matching AND new tag matching; dual-write to DB
3. **Flip flag** (USE_TAG_VALIDATION=false): delete ProtocolFamily, remove dual-mode, enforce tags-only
4. **Bootstrap admin**: `SYSTEM_ADMIN_EMAILS` seeded once; DB-backed registry live; `/admin/device-types` active
5. **Version refs + upgrade UI**: NodeConfig.nodes versioned-ref migration + canvas upgrade flow

**Out of scope**: bulk import/export, per-type plugin/scripting, public catalog, cross-instance sharing.

**New env vars**: `SYSTEM_ADMIN_EMAILS` (comma-separated, seeded once on bootstrap); `USE_TAG_VALIDATION` (phase-flag, removed end of phase 3).

**New dependencies**: `react-hook-form` + `@hookform/resolvers` + `@dnd-kit/sortable` in `apps/web` (not yet installed).

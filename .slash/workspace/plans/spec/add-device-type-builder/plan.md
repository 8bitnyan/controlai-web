---
name: "Tag-based device-type registry, admin builder UI, and system-admin role"
overview: "Replace the hardcoded ProtocolFamily-driven device-type system with a flat-tag (provides/accepts) connection model persisted in a DB-backed DeviceType registry; add semver-lite versioning with breaking-change detection; introduce a new instance-wide `system-admin` role gated by a new `User.isSystemAdmin` column and `systemAdminProcedure` tRPC middleware; ship a full `/admin/device-types` UI (filterable list + two-column editor with drag-reorder port editor, tag chip autocomplete, live ReactFlow node preview, visual config-schema builder, history/diff audit, SSE-driven realtime sync); migrate canvas nodes to pin a specific manifest version with an upgrade-available badge + per-node port-rename mapping UI. Rolled out across 6 phases gated by `USE_TAG_VALIDATION` and `SYSTEM_ADMIN_EMAILS` env vars."
created: "2026-06-01T00:00:00Z"
last_updated: "2026-06-01T00:00:00Z"
isProject: false
type: "spec"
change_id: "add-device-type-builder"
plan_status: "draft"
trigger: "Slash apply openspec/changes/add-device-type-builder/"
todos:
  # Phase 1 — Schema-additive tag fields (non-breaking)
  - id: p1-1-tags-schema
    content: "Add provides[] + accepts[] (kebab-case-regex Zod arrays, default []) to DevicePortSchema; keep existing acceptsProtocols field coexisting."
    status: completed
  - id: p1-2-reserved-tags-module
    content: "Create packages/shared-types/src/device-types/reserved-tags.ts exporting RESERVED_TAGS const ({ pipeline: ['mqtt-stream','metric-stream','rs485-uplink'], wildcard: '*' })."
    status: completed
  - id: p1-3-migrate-15-manifests
    content: "Add provides/accepts arrays (mirrored to acceptsProtocols semantics) to every port in the 15 manifests under packages/shared-types/src/device-types/manifests/{core,daejak}/*.ts; keep acceptsProtocols intact (additive only)."
    status: completed
  - id: p1-4-port-superrefine-tweaks
    content: "Update DevicePortSchema/DeviceTypeSchema superRefine to NOT reject extra fields; add per-tag string regex validation (already implicit via Zod regex on each tag, ensure error path references ['ports', i, 'accepts'|'provides', j])."
    status: completed
  - id: p1-5-tags-unit-tests
    content: "Add packages/shared-types/src/device-types/__tests__/tags.spec.ts: tag regex parsing (good + bad casing), reserved-tags presence, every migrated manifest has non-empty provides+accepts where appropriate."

    status: completed

  # Phase 2 — Dual-mode validateConnection behind USE_TAG_VALIDATION flag
  - id: p2-1-validate-via-tags-tests
    content: "Add packages/shared-types/src/device-types/__tests__/validate-connection-tags.spec.ts FIRST (red): wildcard match, direction-flip rejection (in→out), capacity check parity, all 3 bidir port pairings, TAG_MISMATCH code shape."
    status: completed
  - id: p2-2-validate-via-tags-impl
    content: "Implement validateConnectionViaTags(args) in registry.ts: direction guard table, provides∩accepts intersection (wildcard '*' shortcut), capacity unchanged; returns ConnectionValidationResult with new TAG_MISMATCH + DIRECTION_MISMATCH codes."
    status: completed
  - id: p2-3-flag-dispatch
    content: "Modify validateConnection(args) in registry.ts to read process.env.USE_TAG_VALIDATION === 'true' and dispatch to validateConnectionViaTags else legacy path; keep both paths."
    status: completed
  - id: p2-4-derive-legacy-tags
    content: "Implement derivePortTagsFromLegacy(port) in registry.ts: deterministic mapping { 'modbus-rtu'→'rs485-uplink', 'mqtt'→'mqtt-stream', 'analog-4-20ma'→'analog-uplink', 'analog-0-10v'→'analog-uplink', 'rs485-serial-generic'→'rs485-uplink', 'modbus-tcp'→'mqtt-stream', 'lorawan'→'lorawan-uplink' }; used when tag arrays empty under tag-validation mode."
    status: completed
  - id: p2-5-derive-legacy-tests
    content: "Add tests asserting derivePortTagsFromLegacy maps each ProtocolFamily enum value exactly once; integration test sets USE_TAG_VALIDATION=true with legacy-only manifests and existing connection tests still pass."
    status: completed
  - id: p2-6-ci-flag-flip
    content: "Set USE_TAG_VALIDATION=true in vitest setup (packages/shared-types/vitest.config.ts or test setup file) and verify ALL existing canvas-validation / validate-connection tests stay green."
    status: completed

  # Phase 3 — Tag-only world: delete ProtocolFamily + CONNECTION_MATRIX + LEGACY_TYPE_MAP + node-types deprecated exports
  - id: p3-1-implicit-ports-tests
    content: "Add tests asserting that broker/gateway/ingest/tsdb/monitoring manifests (after hydration) auto-inject the reserved-tag implicit pipeline ports per spec ADR (broker: _mqtt_out + _mqtt_in; gateway: _uplink_in + _mqtt_out; ingest: _mqtt_in + _metric_out; tsdb: _metric_in + _metric_out; monitoring: _metric_in)."
    status: completed
  - id: p3-2-implicit-ports-impl
    content: "Implement injectImplicitPipelinePorts(manifest) in registry.ts; call during hydration only when manifest.ports.length === 0; admin-edited (non-empty) manifests keep their declared ports."
    status: completed
  - id: p3-3-delete-pipeline-edges
    content: "Delete PIPELINE_EDGES allowlist from registry.ts; the implicit ports + tag-intersection now express the same allowed edges (broker:ingest = mqtt-stream, etc.)."
    status: completed
  - id: p3-4-delete-protocol-families
    content: "Delete packages/shared-types/src/device-types/protocol-families.ts; ripgrep+codemod every import across packages/* and apps/*; remove acceptsProtocols field from DevicePortSchema; remove from device-types/index.ts barrel."
    status: completed
  - id: p3-5-delete-connection-rules
    content: "Delete packages/shared-types/src/connection-rules.ts (CONNECTION_MATRIX + isValidNodeConnection); remove from index.ts; migrate any callers to validateConnection."
    status: completed
  - id: p3-6-delete-legacy-type-map
    content: "Delete LEGACY_TYPE_MAP from default-data.ts; remove its readers in canvas.tsx (onDrop fallback), node-palette.tsx, nodeConfig.ts (load migration)."
    status: completed
  - id: p3-7-delete-node-types-legacy
    content: "Delete NODE_TYPES, NodeType type, deprecated defaultNodeData(NodeType), and per-category data schemas (SensorDataSchema, GatewayDataSchema, BrokerDataSchema, IngestDataSchema, TimescaleDBDataSchema, MonitoringDataSchema) from node-types.ts AFTER node-config-dialog refactor (p5) and canvas-store migration to manifest-driven data."
    status: completed
  - id: p3-8-device-node-refactor
    content: "Refactor apps/web/components/canvas/nodes/device-node.tsx to compute handle colors/labels from port tags (provides/accepts intersection-friendly palette) instead of acceptsProtocols/portType lookups."
    status: completed
  - id: p3-9-remove-tag-flag
    content: "Remove USE_TAG_VALIDATION env flag and the dispatch branch in validateConnection; the tag path becomes the only path."
    status: completed
  - id: p3-10-migrate-canvas-tests
    content: "Update apps/web/components/canvas/__tests__/canvas-validation.spec.tsx + packages/api/src/__tests__/connection-rules.test.ts (rename → tag-validation.test.ts); rename test scenarios to use provides/accepts; ensure e2e/invalid-connection.spec.ts still asserts tag mismatch errors."
    status: completed

  # Phase 4 — DB-backed DeviceType registry + admin tRPC router + boot upsert + system-admin role
  - id: p4-1-prisma-schema-models
    content: "Add Prisma models: DeviceType (id PK, source enum, category enum, displayName, manufacturer, model, tags text[] GIN, currentVersion text, deletedAt, createdByUserId FK, audit fields) + DeviceTypeVersion (composite PK [deviceTypeId, version], manifest Jsonb, isBreaking bool, changeNote, createdByUserId, createdAt) + DeviceType ↔ DeviceTypeVersion cascade. Add User.isSystemAdmin Boolean @default(false). Add Device.deviceTypePinnedVersion text @default('')."
    status: completed
  - id: p4-2-prisma-migration
    content: "Generate Prisma migration; ensure GIN index on DeviceType.tags + Btree on (category, deletedAt); verify migration applies cleanly to dev DB; prisma generate succeeds."
    status: completed
  - id: p4-3-split-registry-tests
    content: "Add tests for code-registry vs runtime-registry split: code-registry.listDeviceTypesFromCode() returns 15 manifests; runtime-registry getDeviceType returns empty before hydrate; hydrateRegistryFromDb populates Map idempotently."
    status: completed
  - id: p4-4-split-registry-impl
    content: "Refactor packages/shared-types/src/device-types/registry.ts: split into code-registry.ts (module-time Map + registerDeviceType + listDeviceTypesFromCode for seed only) and runtime-registry.ts (runtime Map hydrated from DB; public API getDeviceType, listDeviceTypes, validateConnection, assertKnownDeviceType unchanged)."
    status: completed
  - id: p4-5-seed-from-code-tests
    content: "Add packages/api/src/lib/__tests__/seed-device-types.test.ts: empty DB → 15 builtin rows; admin-edited row preserved on re-seed (ON CONFLICT DO NOTHING); custom source row untouched; new code manifest in deploy appears."
    status: completed
  - id: p4-6-seed-from-code-impl
    content: "Implement packages/api/src/lib/seed-device-types.ts exporting seedDeviceTypesFromCode(prisma) (idempotent upsert source='builtin') + hydrateRegistryFromDb(prisma) (SELECT WHERE deletedAt IS NULL; populate runtime Map; inject implicit pipeline ports for empty-port middleware categories)."
    status: completed
  - id: p4-7-bootstrap-system-admin-tests
    content: "Add packages/api/src/lib/__tests__/bootstrap-admin-system-admin.test.ts: SYSTEM_ADMIN_EMAILS=a,b promotes existing+created users; second call with different list does NOT demote; ADMIN_EMAIL user also flagged; prod + empty + no ALLOW_NO_SYSTEM_ADMIN refuses start."
    status: completed
  - id: p4-8-bootstrap-system-admin-impl
    content: "Extend packages/api/src/lib/bootstrap-admin.ts: parse SYSTEM_ADMIN_EMAILS comma-list; for each existing OR upserted email set User.isSystemAdmin=true; ADMIN_EMAIL user also flagged true; production start-guard refuses unless any User.isSystemAdmin=true OR ALLOW_NO_SYSTEM_ADMIN=true."
    status: completed
  - id: p4-9-hydrate-call-site
    content: "Call seedDeviceTypesFromCode then hydrateRegistryFromDb from the same boot path as bootstrapAdmin (packages/api/src/lib/startup-gate.ts or apps/web instrumentation.ts — confirm during impl); both run once per process."
    status: completed
  - id: p4-10-session-callback
    content: "Extend packages/api/src/context.ts (or auth.ts session hook if better-auth supports it) so ctx.session.user.isSystemAdmin: boolean is populated from User.isSystemAdmin at session resolution (per-request DB read or cached on session row)."
    status: completed
  - id: p4-11-systemadmin-middleware-tests
    content: "Add packages/api/src/__tests__/trpc-system-admin.test.ts: signed-in non-system-admin → FORBIDDEN; signed-in system-admin → handler runs; unauthenticated → UNAUTHORIZED (from upstream isAuthed)."
    status: completed
  - id: p4-12-systemadmin-middleware-impl
    content: "Add systemAdminProcedure to packages/api/src/trpc.ts: protectedProcedure.use(isSystemAdmin middleware that reads ctx.session.user.isSystemAdmin, caches per-request, throws FORBIDDEN if false). Export alongside ownerAdminProcedure."
    status: completed
  - id: p4-13-deviceType-router-tests
    content: "Add packages/api/src/routers/__tests__/deviceType.test.ts covering all procedures (list filter+pagination, get, create, update non-breaking minor bump, update breaking requires confirm + major bump, delete with refs blocked, delete success soft-delete, restoreVersion, listVersions, diffVersions, allKnownTags 30s cache + invalidation, countReferences)."
    status: completed
  - id: p4-14-deviceType-router-impl
    content: "Create packages/api/src/routers/deviceType.ts with procedures: list (protectedProcedure, filter category+tags+search, pagination skip/take), get (protectedProcedure), create+update+delete+restoreVersion (systemAdminProcedure), listVersions, diffVersions, allKnownTags (cached 30s, invalidated on mutation), countReferences (count Device + NodeConfig.nodes JSON references). Reuse diffManifest helper (see p4-16)."
    status: completed
  - id: p4-15-wire-router
    content: "Wire deviceType router into packages/api/src/root.ts as `deviceType: deviceTypeRouter`."
    status: completed
  - id: p4-16-diff-manifest-impl
    content: "Implement diffManifest(old, new) in packages/api/src/lib/device-type-diff.ts returning { isBreaking, issues, nextVersion } per design ADR: port_removed, direction_flipped, accepts_narrowed, provides_narrowed, capacity_reduced, category_changed; semver bump rule (major if breaking else minor); used by both update procedure and admin UI preview."
    status: completed
  - id: p4-17-diff-manifest-tests
    content: "Add packages/api/src/lib/__tests__/device-type-diff.test.ts covering each breaking class (one scenario per kind), safe edit minor bump, multi-breaking aggregation, version overflow handling, initial version '1.0' on first save."
    status: completed
  - id: p4-18-audit-rows-impl
    content: "Reuse writeAudit() (packages/api/src/lib/audit-writer.ts) in every deviceType mutation; action ∈ {device_type_created, device_type_updated, device_type_deleted, device_type_restored}; metadata includes before/after Jsonb snapshots + diff result. NOTE: AuditLog requires orgId — use the actor's first org membership OR a designated 'system' org sentinel for instance-wide audits (decide during impl; ADR-document)."
    status: completed
  - id: p4-19-sse-broadcast-impl
    content: "Extend packages/api/src/routers/stream.ts (or create deviceType.onTypeChanged subscription) with broadcast to channel 'instance:device-types' on every mutation: { kind:'device-type-changed', deviceTypeId, version, action, actorUserId, timestamp }. Client subscription returns from protectedProcedure (canvas + admin can both listen)."
    status: completed
  - id: p4-20-sse-broadcast-tests
    content: "Add integration test that mutation enqueues event on the channel; subscriber receives within 1s; reuse stream-service fake from existing test infra."
    status: completed
  - id: p4-21-references-blocked-tests
    content: "Add deviceType.delete tests: Device row referencing → TYPE_IN_USE; NodeConfig.nodes JSON containing { data: { deviceTypeId } } → TYPE_IN_USE; both 0 → soft-delete succeeds; soft-deleted still resolves via getDeviceType for existing Device rows."
    status: completed
  - id: p4-22-canvas-store-versioning
    content: "Update apps/web/stores/canvas-store.ts addNode + replaceDeviceType + loadConfig to stamp data.deviceTypeVersion = manifest.currentVersion (from getDeviceType). Update ManifestCanvasNodeData type to include deviceTypeVersion?: string."
    status: completed
  - id: p4-23-canvas-store-tests
    content: "Add apps/web/stores/__tests__/canvas-store-versioning.spec.ts: addNode stamps current version; replaceDeviceType updates version; loadConfig preserves existing version."
    status: completed
  - id: p4-24-nodeconfig-pinned-lookup
    content: "Update packages/api/src/routers/nodeConfig.ts load + save paths to round-trip data.deviceTypeVersion (no validation today — Phase 5 adds backfill + versioned manifest resolution)."
    status: completed
  - id: p4-25-device-pinned-version
    content: "Update packages/api/src/lib/device-internal.ts createDeviceInternal to set Device.deviceTypePinnedVersion = current DeviceType.currentVersion; update Device manifest resolution path (apply-planner, nodeConfig load) to use (deviceTypeId, pinnedVersion) when DeviceType.deletedAt IS NOT NULL."
    status: completed

  # Phase 5 — Admin UI + visual config-schema builder + upgrade flow + dynamic node-config-dialog
  - id: p5-1-install-deps
    content: "Install in apps/web: react-hook-form, @hookform/resolvers, @dnd-kit/core, @dnd-kit/sortable, @dnd-kit/utilities, deep-diff (or json-diff-ts), react-diff-viewer-continued. Run pnpm install + commit lockfile."
    status: completed
  - id: p5-2-shadcn-primitives
    content: "Add missing shadcn primitives to apps/web/components/ui/: command.tsx, accordion.tsx, form.tsx (react-hook-form wrappers), table.tsx, select.tsx, tooltip.tsx (use shadcn CLI or copy patterns). Add tests asserting each renders."
    status: completed
  - id: p5-3-tag-chip-input-tests
    content: "Add apps/web/components/ui/__tests__/tag-chip-input.spec.tsx: typing rs4 shows autocomplete; Enter/comma commits; invalid casing inline error; backspace removes last chip; reserved tag rendered with muted variant + tooltip."
    status: completed
  - id: p5-4-tag-chip-input-impl
    content: "Create apps/web/components/ui/tag-chip-input.tsx: shadcn Badge + Command wrapper; props (value, onChange, placeholder, disabled, reserved?); query trpc.deviceType.allKnownTags.useQuery() for autocomplete; reserved-tag muted styling; kebab-case regex inline validation."
    status: completed
  - id: p5-5-port-row-editor-tests
    content: "Add apps/web/components/admin/device-types/__tests__/port-row-editor.spec.tsx: dup port id rejected; drag reorder updates ports[]; delete confirm modal removes row; collapse summary reflects current values."
    status: completed
  - id: p5-6-port-row-editor-impl
    content: "Create apps/web/components/admin/device-types/port-row-editor.tsx: @dnd-kit/sortable rows; chevron collapse; per-field react-hook-form inputs (id, direction radio, portType select, maxCount number, provides TagChipInput, accepts TagChipInput); inline per-row errors; Add Port button."
    status: completed
  - id: p5-7-config-schema-builder-tests
    content: "Add tests for config-schema-field-builder: field add/delete/reorder; type-specific validation (number min/max, enum options); serializes to JsonSchema7Subset that JsonSchema7SubsetSchema.parse() accepts."
    status: completed
  - id: p5-8-config-schema-builder-impl
    content: "Create apps/web/components/admin/device-types/config-schema-field-builder.tsx: list of fields with (name camelCase, label, type ∈ string|number|enum|boolean|tags|multi-select, default, validation rules, required); add/delete/reorder; emits JsonSchema7Subset on change."
    status: completed
  - id: p5-9-node-live-preview-impl
    content: "Create apps/web/components/admin/device-types/node-live-preview.tsx wrapping production device-node.tsx inside a 1-node ReactFlowProvider; debounce 200ms on incoming manifest changes."
    status: completed
  - id: p5-10-node-live-preview-tests
    content: "Add tests asserting preview re-renders within 250ms of port add; accent color applied; handles per direction."
    status: completed
  - id: p5-11-list-page
    content: "Create apps/web/app/(app)/admin/device-types/page.tsx: sticky search (debounce 250ms), category chips, tag-facet sidebar (top-50 by frequency from allKnownTags), 50-row paginated table (icon/displayName/id/category/manufacturer/model/portCount/tagChips/source/currentVersion/updatedAt/actions); delete disabled with tooltip when refs > 0. Server-component shell + client island for filters."
    status: completed
  - id: p5-12-new-page
    content: "Create apps/web/app/(app)/admin/device-types/new/page.tsx: reuse DeviceTypeEditor with empty initial manifest; on save call deviceType.create."
    status: completed
  - id: p5-13-edit-page
    content: "Create apps/web/app/(app)/admin/device-types/[id]/edit/page.tsx: two-column layout (sticky accordion form left with sections Identity / Ports / Tags & Connections / Visual / DefaultSignal / Constraints / ConfigSchema / i18n / History; preview right). Validation errors auto-expand + scroll into view. Sticky Save/Cancel buttons."
    status: completed
  - id: p5-14-breaking-modal
    content: "Implement BreakingChangeConfirmModal: server returns { breakingIssues } on update when isBreaking; modal lists each issue (port_removed / direction_flipped / accepts_narrowed / provides_narrowed / capacity_reduced / category_changed) with the affected port id; require explicit 'I understand' checkbox + change-note text before re-submit; then call update with confirmBreaking: true."
    status: completed
  - id: p5-15-dynamic-node-config-dialog-tests
    content: "Add apps/web/components/canvas/__tests__/node-config-dialog-dynamic.spec.tsx: configSchema with 2 fields (enum + number) renders both; submission emits the typed object; missing required field blocks submit; back-compat with builtin types whose configSchema was populated by migration."
    status: completed
  - id: p5-16-dynamic-node-config-dialog-impl
    content: "Refactor apps/web/components/canvas/nodes/node-config-dialog.tsx: delete the switch + 6 hardcoded form components; render fields dynamically from manifest.configSchema via react-hook-form + shadcn primitives (TextInput/NumberInput/Select/Switch/TagChipInput); resolver: zodResolver(buildZodSchemaFromConfigSchema(manifest.configSchema))."
    status: completed
  - id: p5-17-configschema-migration
    content: "Write a one-shot data migration that populates configSchema field on the 15 builtin DeviceType rows from the deleted per-category schemas (SensorDataSchema → builtin sensor configSchema, etc.). Run via packages/api/src/scripts/backfill-device-type-config-schema.ts."
    status: completed
  - id: p5-18-upgrade-badge-impl
    content: "Add upgrade-available badge to device-node.tsx header (orange dot + tooltip 'v{pinned} → v{current} available') when data.deviceTypeVersion < manifest.currentVersion (string semver compare). Hidden when equal."
    status: completed
  - id: p5-19-upgrade-modal-impl
    content: "Add UpgradeNodeModal (apps/web/components/canvas/nodes/upgrade-node-modal.tsx): lists breaking issues fetched via trpc.deviceType.diffVersions({ id, fromVersion, toVersion }); per-node + bulk upgrade actions; if diff contains port renames show mapping UI (table with old port id, edge count, dropdown of new port ids prefilled by similarity heuristic + Drop option)."
    status: completed
  - id: p5-20-upgrade-modal-tests
    content: "Add component tests: outdated node shows badge; up-to-date doesn't; mapping UI appears only when rename detected; Drop removes attached edges; bulk upgrade updates all matching nodes; canvas marked dirty."
    status: completed
  - id: p5-21-lazy-backfill
    content: "Update packages/api/src/routers/nodeConfig.ts load: for each node lacking data.deviceTypeVersion, stamp with current DeviceType.currentVersion and mark response with isDirty:true marker; subsequent save persists. Add NODE_PINNED_TO_UNKNOWN_VERSION warning when DeviceType missing."
    status: completed
  - id: p5-22-lazy-backfill-tests
    content: "Add packages/api/src/routers/__tests__/nodeConfig-lazy-version-backfill.test.ts: legacy NodeConfig backfills on load; second load is idempotent (no change); save persists the backfilled versions."
    status: completed
  - id: p5-23-i18n-fallback
    content: "Add displayNameI18n + per-port labelI18n optional fields to DeviceTypeSchema; canvas device-node + breadcrumbs prefer current locale fallback to displayName; admin editor exposes an i18n accordion section with locale-keyed inputs."
    status: completed
  - id: p5-24-admin-nav-link
    content: "Add nav link to /admin/device-types in apps/web/components/layout/app-shell.tsx; gate on session.user.isSystemAdmin (migrate the existing isSystemAdmin prop from firstOrg.isSystemAdmin in app/(app)/layout.tsx to session.user.isSystemAdmin)."
    status: completed
  - id: p5-25-sse-client-subscribe
    content: "Wire trpc.deviceType.onTypeChanged subscription in: canvas page (invalidate deviceType.list + deviceType.get + deviceType.allKnownTags), node-palette, and admin list page (refresh table). Use existing trpc react-query invalidate API."
    status: pending
  - id: p5-26-e2e-tests
    content: "Add Playwright e2e under apps/web/e2e/device-type-builder/: admin-create.spec.ts, admin-edit-non-breaking.spec.ts, admin-edit-breaking-confirm.spec.ts, admin-delete-blocked.spec.ts, canvas-upgrade-node.spec.ts, canvas-upgrade-port-rename.spec.ts. Seed test fixtures via TEST_BOOTSTRAP."
    status: completed

  # Phase 6 — Cleanup + docs + openspec
  - id: p6-1-delete-obsolete-files
    content: "Delete remaining obsolete files (already partially in phase 3): packages/shared-types/src/node-types.ts (only if no remaining imports), packages/shared-types/src/connection-rules.ts (already), packages/shared-types/src/device-types/protocol-families.ts (already), default-data.ts LEGACY_TYPE_MAP block (already). Run pnpm typecheck across monorepo to confirm zero dangling references."
    status: completed
  - id: p6-2-readme-docs
    content: "Update README (root or apps/web) with admin device-type builder section: SYSTEM_ADMIN_EMAILS env var, /admin/device-types routes, versioning semantics, breaking-change UX, tag conventions + reserved tags."
    status: completed
  - id: p6-3-openspec-validate
    content: "Run `openspec validate add-device-type-builder --strict`; fix any drift."
    status: completed
  - id: p6-4-final-typecheck-and-test
    content: "Final pnpm -w typecheck + pnpm -w test green across all packages + apps; run all e2e suites including device-type-builder + invalid-connection + pipeline-apply."
    status: completed
---

# Plan: Tag-based device-type registry, admin builder UI, and system-admin role

## Background & Research

External research already saved by mad-agent / prior runs under `.slash/workspace/research/`:
- `.slash/workspace/research/researcher-reactflow-dynamic-ports.md` — dynamic-port rendering on schema-driven ReactFlow nodes
- `.slash/workspace/research/researcher-node-edge-compatibility.md` — tag-based connection systems (LiteGraph, NodeGraphQt, etc.)
- `.slash/workspace/research/researcher-schema-driven-admin-forms.md` — react-hook-form + Zod patterns for complex admin forms

Read these before authoring the editor + node-config-dialog refactor.

### Current `DevicePortSchema` (packages/shared-types/src/device-types/schema.ts:7-13)

```ts
export const DevicePortSchema = z.object({
  id: z.string().regex(/^[a-z][a-z0-9-]*$/),
  direction: z.enum(['in', 'out', 'bidir']),
  portType: PortType,
  maxCount: z.number().int().positive(),
  acceptsProtocols: z.array(ProtocolFamily),
});
```

### Current `DeviceTypeSchema` category superRefine excerpts (schema.ts:78-100)

Critical rules to preserve / replace under tags model:

```ts
if (m.category === 'sensor') {
  if (!m.defaultSignal) ctx.addIssue({...'sensor requires defaultSignal'});
  if (m.ports.some((p) => p.direction !== 'out')) ctx.addIssue({...'sensor ports must be direction:out'});
}
if (m.category === 'broker') {
  const mqtt = m.ports.filter((p) => p.portType === 'mqtt-topic');
  if (mqtt.length !== 1) ctx.addIssue({..." broker requires exactly one mqtt-topic port"});
}
if (m.category === 'gateway') {
  const hasRequiredPort = m.ports.some((p) => p.portType === 'rs485-bus' || p.portType === 'mqtt-topic');
  if (!hasRequiredPort) ctx.addIssue({...'gateway requires at least one rs485-bus or mqtt-topic port'});
}
if (m.category === 'ingest' || m.category === 'tsdb' || m.category === 'monitoring') {
  if (m.ports.length > 0) ctx.addIssue({...`${m.category} forbids ports`});
}
```

> The `sensor ports must be direction:out` and `ingest|tsdb|monitoring forbids ports` rules are EXPLICITLY removed by the spec (replaced by implicit pipeline ports + flexible directions). Broker rule mutates to `MUST have exactly one port with provides: ['mqtt-stream']`.

### Current `validateConnection` (registry.ts:53-102) — to be split into legacy + tag-based

```ts
const PIPELINE_EDGES = new Set([
  'broker:ingest', 'ingest:tsdb', 'tsdb:monitoring', 'gateway:broker',
]);
if (PIPELINE_EDGES.has(`${source.category}:${target.category}`)) return { ok: true };

const outProtocols = sourceOutProtocols(source);
const targetProtocolsAny = target.ports.flatMap((p) => p.acceptsProtocols);
const hasSharedProtocol = outProtocols.some((p) => targetProtocolsAny.includes(p));
if (!hasSharedProtocol) return { ok: false, code: 'INVALID_CATEGORY_PAIR', ... };
```

Replacement under tags model: see design.md "Pseudocode: validateConnection" (intersection on `provides ∩ accepts`, wildcard support, direction guard table). Reserved tag matrix (`mqtt-stream`, `metric-stream`, `rs485-uplink`) replaces PIPELINE_EDGES via implicit ports injected during hydration.

### Current Prisma `User` model (packages/db/prisma/schema.prisma:25-39) — must gain `isSystemAdmin`

```prisma
model User {
  id            String   @id @default(cuid())
  name          String
  email         String   @unique
  emailVerified Boolean  @default(false)
  image         String?
  createdAt     DateTime @default(now())
  updatedAt     DateTime @updatedAt
  // existing relations: sessions, accounts, memberships, auditLogs, addedInstances
}
```

Note: `Organization.isSystemAdmin` already exists (schema.prisma:91) and bootstrapAdmin already sets it for the bootstrap org. The spec adds a separate orthogonal `User.isSystemAdmin` — these are DIFFERENT flags (User-level instance-wide vs. Org-level). The web `AppShell` currently consumes `firstOrg.isSystemAdmin` (apps/web/app/(app)/layout.tsx:55); this becomes `session.user.isSystemAdmin` for the new `/admin/device-types` link only.

### Current Prisma `Device` model (packages/db/prisma/schema.prisma:360-391) — must gain `deviceTypePinnedVersion`

```prisma
model Device {
  deviceKey             String  @id @default(cuid())
  ...
  deviceTypeId          String
  ...
}
```

Add `deviceTypePinnedVersion String @default('')` per device-lifecycle Modified Requirement.

### Current `tRPC` middleware stack (packages/api/src/trpc.ts:1-155)

Pattern reuse: `protectedProcedure → orgProcedure → ownerAdminProcedure`. The new `systemAdminProcedure` follows the same `t.procedure.use(...)` pattern but reads `ctx.session.user.isSystemAdmin` and throws FORBIDDEN if false. It does NOT take `orgId` from input (unlike `orgProcedure`).

```ts
const isOwnerOrAdmin = middleware(async ({ ctx, getRawInput, next }) => {
  // ...reads input.orgId, checks org membership + role...
});
export const ownerAdminProcedure = t.procedure.use(isOwnerOrAdmin);
```

Mirror this exactly for `isSystemAdmin` (sans `orgId`).

### Current `bootstrapAdmin` (packages/api/src/lib/bootstrap-admin.ts:1-179)

Already does an upsert on User by email, creates Org, OrganizationMember, ControlaiInstance, system root broker; writes audit rows. Phase 4 extends it to parse `SYSTEM_ADMIN_EMAILS` (comma-separated) and set `User.isSystemAdmin = true` for each (plus always for `ADMIN_EMAIL`); also adds production startup guard.

### Current `nodeConfig.load + save` (packages/api/src/routers/nodeConfig.ts:12-187)

Already migrates legacy `node.type` → `node.data.deviceTypeId` via `LEGACY_TYPE_MAP` (will be deleted Phase 3). Lazy-backfill of `deviceTypeVersion` adds a NEW migration step at load that stamps current version when missing; round-trips to client; persisted on next save (Phase 5 work).

### Current `device-node.tsx` (apps/web/components/canvas/nodes/device-node.tsx:1-145)

Already manifest-driven for icon/color/handles. Phase 3 swaps handle color derivation from `acceptsProtocols` → `provides`/`accepts` tag intersection palette. Phase 5 adds upgrade-badge logic conditional on `data.deviceTypeVersion < manifest.currentVersion`.

### Current `node-config-dialog.tsx` dispatcher (apps/web/components/canvas/nodes/node-config-dialog.tsx:132-147)

```ts
switch (nodeType) {
  case 'sensor':      return <SensorConfigForm ... />;
  case 'gateway':     return <GatewayConfigForm ... />;
  case 'broker':      return <BrokerConfigForm ... />;
  case 'ingest':      return <IngestConfigForm ... />;
  case 'timescaledb': return <TimescaleDBConfigForm ... />;
  case 'monitoring':  return <MonitoringConfigForm ... />;
}
```

Phase 5 deletes the switch + all 6 form components; replaces with one dynamic form that builds a Zod schema from `manifest.configSchema` and renders fields via react-hook-form + shadcn primitives.

### Current canvas-store snippets (apps/web/stores/canvas-store.ts:214-238, 255-280, 393-420)

`addNode`, `replaceDeviceType`, and `loadConfig` all use `defaultNodeData(deviceTypeId)` from shared-types. Phase 4 adds `data.deviceTypeVersion = manifest.currentVersion` stamping at the same sites. Phase 5 reads it back to compute the upgrade-available badge.

### Current dependencies (apps/web/package.json:15-48) — missing libs

Need to install: `react-hook-form`, `@hookform/resolvers`, `@dnd-kit/core`, `@dnd-kit/sortable`, `@dnd-kit/utilities`, `deep-diff` (or `json-diff-ts`), `react-diff-viewer-continued`. Existing: zustand, zod, @xyflow/react, lucide-react, sonner, @radix-ui/*.

Missing shadcn primitives to scaffold under `apps/web/components/ui/`: `command.tsx`, `accordion.tsx`, `form.tsx`, `table.tsx`, `select.tsx`, `tooltip.tsx`.

### SSE / stream layer (packages/api/src/routers/stream.ts:1-88)

Currently mints JWTs for external mqtt-bridge / simulator EventSource clients — no in-process publish/subscribe. Phase 4 adds a NEW tRPC subscription `deviceType.onTypeChanged.subscribe()` using tRPC v11 observable pattern (or extends an existing event-emitter wired into the trpc context). Confirm pattern during impl (likely add a tiny `packages/api/src/lib/event-bus.ts` EventEmitter singleton + tRPC observable bridge).

## Testing Plan

> Strict TDD: every implementation todo has a matching test todo that lands FIRST (red) and is paired in Implementation Plan ordering below.

### Phase 1 — schema-additive
- `p1-5-tags-unit-tests` — tag regex + reserved-tags + every manifest carries non-empty provides/accepts where expected.

### Phase 2 — dual-mode
- `p2-1-validate-via-tags-tests` — wildcard, direction-flip, capacity, bidir pairings, TAG_MISMATCH code (FIRST).
- `p2-5-derive-legacy-tests` — derivePortTagsFromLegacy coverage of every ProtocolFamily.
- `p2-6-ci-flag-flip` — full existing test suite under USE_TAG_VALIDATION=true.

### Phase 3 — tag-only world
- `p3-1-implicit-ports-tests` — auto-injected pipeline ports per category (FIRST).
- `p3-10-migrate-canvas-tests` — canvas-validation, connection-rules (renamed), e2e/invalid-connection updated.

### Phase 4 — DB-backed registry + admin role
- `p4-3-split-registry-tests` — code-registry vs runtime-registry split.
- `p4-5-seed-from-code-tests` — idempotent seed + admin-edit preservation.
- `p4-7-bootstrap-system-admin-tests` — SYSTEM_ADMIN_EMAILS semantics + prod guard.
- `p4-11-systemadmin-middleware-tests` — non-admin FORBIDDEN, admin OK, unauth UNAUTHORIZED.
- `p4-13-deviceType-router-tests` — every procedure (CRUD + version + cache + references).
- `p4-17-diff-manifest-tests` — each breaking class + safe minor bump.
- `p4-20-sse-broadcast-tests` — channel publish/subscribe roundtrip.
- `p4-21-references-blocked-tests` — delete-block on Device + NodeConfig JSON refs; soft-delete still resolvable.
- `p4-23-canvas-store-tests` — deviceTypeVersion stamping.

### Phase 5 — UI + dynamic config + upgrade flow
- `p5-3-tag-chip-input-tests` — autocomplete, kebab regex, reserved styling, backspace.
- `p5-5-port-row-editor-tests` — dup id, drag reorder, delete confirm, collapse summary.
- `p5-7-config-schema-builder-tests` — field CRUD + JsonSchema7Subset emission.
- `p5-10-node-live-preview-tests` — preview re-render <250ms, accent applied.
- `p5-15-dynamic-node-config-dialog-tests` — dynamic form parity + required-field block.
- `p5-20-upgrade-modal-tests` — badge visibility, mapping UI conditional, drop edges, bulk upgrade, dirty flag.
- `p5-22-lazy-backfill-tests` — load backfills, idempotent on second load, save persists.
- `p5-26-e2e-tests` — Playwright suite under apps/web/e2e/device-type-builder/.

### Phase 6 — cleanup
- `p6-4-final-typecheck-and-test` — monorepo typecheck + all unit + all e2e green.

## Implementation Plan

### Phase 1 — Schema-additive tag fields (non-breaking)
- [ ] `p1-1-tags-schema`: Add `provides`/`accepts` to DevicePortSchema (kebab regex, default []).
- [ ] `p1-2-reserved-tags-module`: Create reserved-tags.ts.
- [ ] `p1-4-port-superrefine-tweaks`: Adjust DeviceTypeSchema superRefine error paths for new fields.
- [ ] `p1-3-migrate-15-manifests`: Populate provides/accepts on every port of all 15 manifests (additive — keep acceptsProtocols).
- [ ] `p1-5-tags-unit-tests`: Tests for tag regex + reserved-tags + manifest assertions.

### Phase 2 — Dual-mode validateConnection behind USE_TAG_VALIDATION flag
- [ ] `p2-1-validate-via-tags-tests` (RED FIRST).
- [ ] `p2-2-validate-via-tags-impl`: validateConnectionViaTags with intersection + wildcard + direction table.
- [ ] `p2-3-flag-dispatch`: USE_TAG_VALIDATION env dispatcher inside validateConnection.
- [ ] `p2-5-derive-legacy-tests` (RED FIRST).
- [ ] `p2-4-derive-legacy-tags`: derivePortTagsFromLegacy mapping.
- [ ] `p2-6-ci-flag-flip`: Flip flag in CI; verify all existing connection tests still green.

### Phase 3 — Delete ProtocolFamily + CONNECTION_MATRIX + LEGACY_TYPE_MAP
- [ ] `p3-1-implicit-ports-tests` (RED FIRST).
- [ ] `p3-2-implicit-ports-impl`: injectImplicitPipelinePorts at hydration time.
- [ ] `p3-3-delete-pipeline-edges`: Remove PIPELINE_EDGES allowlist.
- [ ] `p3-4-delete-protocol-families`: Delete protocol-families.ts + acceptsProtocols field + all imports.
- [ ] `p3-5-delete-connection-rules`: Delete connection-rules.ts + all imports.
- [ ] `p3-6-delete-legacy-type-map`: Delete LEGACY_TYPE_MAP + readers.
- [ ] `p3-8-device-node-refactor`: device-node.tsx handle colors/labels from tags.
- [ ] `p3-10-migrate-canvas-tests`: Update canvas-validation + connection-rules test → tag-validation.test + e2e/invalid-connection.
- [ ] `p3-9-remove-tag-flag`: Remove USE_TAG_VALIDATION dispatch.
- [ ] `p3-7-delete-node-types-legacy`: Delete NODE_TYPES + per-category data schemas in node-types.ts (AFTER p5-16 refactor of node-config-dialog).

### Phase 4 — DB-backed DeviceType registry + admin tRPC router + boot upsert + system-admin role
- [ ] `p4-1-prisma-schema-models`: Add DeviceType + DeviceTypeVersion + User.isSystemAdmin + Device.deviceTypePinnedVersion to schema.prisma.
- [ ] `p4-2-prisma-migration`: Generate + apply migration; prisma generate green.
- [ ] `p4-3-split-registry-tests` (RED FIRST).
- [ ] `p4-4-split-registry-impl`: Split registry.ts into code-registry + runtime-registry.
- [ ] `p4-5-seed-from-code-tests` (RED FIRST).
- [ ] `p4-6-seed-from-code-impl`: seed-device-types.ts (seedDeviceTypesFromCode + hydrateRegistryFromDb).
- [ ] `p4-7-bootstrap-system-admin-tests` (RED FIRST).
- [ ] `p4-8-bootstrap-system-admin-impl`: Extend bootstrapAdmin (SYSTEM_ADMIN_EMAILS + prod guard).
- [ ] `p4-9-hydrate-call-site`: Wire seed + hydrate into boot path.
- [ ] `p4-10-session-callback`: Include isSystemAdmin in ctx.session.user.
- [ ] `p4-11-systemadmin-middleware-tests` (RED FIRST).
- [ ] `p4-12-systemadmin-middleware-impl`: systemAdminProcedure in trpc.ts.
- [ ] `p4-17-diff-manifest-tests` (RED FIRST).
- [ ] `p4-16-diff-manifest-impl`: device-type-diff.ts (diffManifest + nextVersion).
- [ ] `p4-13-deviceType-router-tests` (RED FIRST).
- [ ] `p4-14-deviceType-router-impl`: deviceType.ts router with all 9 procedures + caching.
- [ ] `p4-15-wire-router`: Wire into root.ts.
- [ ] `p4-18-audit-rows-impl`: writeAudit on every mutation (ADR-document the orgId-for-instance-wide question).
- [ ] `p4-20-sse-broadcast-tests` (RED FIRST).
- [ ] `p4-19-sse-broadcast-impl`: instance:device-types broadcast + subscription procedure.
- [ ] `p4-21-references-blocked-tests` (RED FIRST).
- [ ] `p4-23-canvas-store-tests` (RED FIRST).
- [ ] `p4-22-canvas-store-versioning`: Stamp deviceTypeVersion in addNode/replaceDeviceType/loadConfig.
- [ ] `p4-24-nodeconfig-pinned-lookup`: Round-trip deviceTypeVersion through nodeConfig load+save.
- [ ] `p4-25-device-pinned-version`: createDeviceInternal stamps Device.deviceTypePinnedVersion; manifest resolution handles soft-deleted DeviceType via pinned version.

### Phase 5 — Admin UI + visual config-schema builder + dynamic node-config-dialog + upgrade flow
- [ ] `p5-1-install-deps`: Install all new npm deps; commit lockfile.
- [ ] `p5-2-shadcn-primitives`: Add command/accordion/form/table/select/tooltip primitives.
- [ ] `p5-3-tag-chip-input-tests` (RED FIRST).
- [ ] `p5-4-tag-chip-input-impl`: tag-chip-input.tsx.
- [ ] `p5-5-port-row-editor-tests` (RED FIRST).
- [ ] `p5-6-port-row-editor-impl`: port-row-editor.tsx with @dnd-kit drag-reorder.
- [ ] `p5-7-config-schema-builder-tests` (RED FIRST).
- [ ] `p5-8-config-schema-builder-impl`: config-schema-field-builder.tsx.
- [ ] `p5-10-node-live-preview-tests` (RED FIRST).
- [ ] `p5-9-node-live-preview-impl`: node-live-preview.tsx wrapping device-node.tsx.
- [ ] `p5-13-edit-page`: /admin/device-types/[id]/edit page (two-column + accordion + sticky save).
- [ ] `p5-12-new-page`: /admin/device-types/new page reusing editor with empty manifest.
- [ ] `p5-11-list-page`: /admin/device-types page (filters + table + facets).
- [ ] `p5-14-breaking-modal`: BreakingChangeConfirmModal + confirmBreaking re-submit.
- [ ] `p5-17-configschema-migration`: One-shot migration to populate configSchema for 15 builtin types.
- [x] `p5-15-dynamic-node-config-dialog-tests` (RED FIRST).
- [x] `p5-16-dynamic-node-config-dialog-impl`: Dynamic node-config-dialog from manifest.configSchema.
- [ ] `p5-20-upgrade-modal-tests` (RED FIRST).
- [ ] `p5-18-upgrade-badge-impl`: Upgrade-available badge on device-node.tsx.
- [ ] `p5-19-upgrade-modal-impl`: UpgradeNodeModal with port-rename mapping + similarity heuristic + Drop.
- [ ] `p5-22-lazy-backfill-tests` (RED FIRST).
- [ ] `p5-21-lazy-backfill`: nodeConfig.load lazy backfill of deviceTypeVersion.
- [ ] `p5-23-i18n-fallback`: displayNameI18n + labelI18n schema + canvas + editor.
- [ ] `p5-24-admin-nav-link`: Nav link gated on session.user.isSystemAdmin.
- [ ] `p5-25-sse-client-subscribe`: Wire deviceType.onTypeChanged into canvas + palette + admin list.
- [ ] `p5-26-e2e-tests`: Playwright e2e suite.

### Phase 6 — Cleanup + docs + openspec
- [ ] `p6-1-delete-obsolete-files`: Final sweep + monorepo typecheck.
- [ ] `p6-2-readme-docs`: README admin docs.
- [ ] `p6-3-openspec-validate`: openspec validate --strict.
- [ ] `p6-4-final-typecheck-and-test`: Monorepo green (typecheck + unit + e2e).

## Delegation Notes

> Each phase must finish (all tests green) before the next phase begins (per tasks.md). Within a phase, the batches below parallelize across disjoint file allowlists.

### Phase 1 — single coder pass (small surface)
- [ ] Coder A: `p1-1`..`p1-5` → files: `packages/shared-types/src/device-types/schema.ts`, `packages/shared-types/src/device-types/reserved-tags.ts` (NEW), `packages/shared-types/src/device-types/manifests/**/*.ts`, `packages/shared-types/src/device-types/__tests__/tags.spec.ts` (NEW).

### Phase 2 — single coder pass (registry-only)
- [ ] Coder A: `p2-1`..`p2-6` → files: `packages/shared-types/src/device-types/registry.ts`, `packages/shared-types/src/device-types/__tests__/validate-connection-tags.spec.ts` (NEW), `packages/shared-types/vitest.config.ts` (env flag flip).

### Phase 3 — two parallel batches
**Batch 3A (shared-types deletion + tag-based validation core)**
- [ ] Coder A: `p3-1`, `p3-2`, `p3-3`, `p3-4`, `p3-5`, `p3-6`, `p3-7`, `p3-9` → files: `packages/shared-types/src/device-types/registry.ts`, `packages/shared-types/src/device-types/protocol-families.ts` (DELETE), `packages/shared-types/src/connection-rules.ts` (DELETE), `packages/shared-types/src/node-types.ts`, `packages/shared-types/src/device-types/default-data.ts`, `packages/shared-types/src/device-types/index.ts`, `packages/shared-types/src/index.ts`.

**Batch 3B (web canvas tag refactor + test migration) — runs AFTER 3A merges (depends on deleted symbols + injected ports)**
- [ ] Coder B: `p3-8`, `p3-10` → files: `apps/web/components/canvas/nodes/device-node.tsx`, `apps/web/components/canvas/canvas.tsx`, `apps/web/components/canvas/node-palette.tsx`, `apps/web/components/canvas/__tests__/canvas-validation.spec.tsx`, `apps/web/e2e/invalid-connection.spec.ts`, `packages/api/src/__tests__/connection-rules.test.ts` (rename → tag-validation.test.ts), `packages/api/src/routers/nodeConfig.ts` (drop LEGACY_TYPE_MAP reader).

### Phase 4 — three parallel batches after schema lands
**Batch 4A — schema + migration (BLOCKING for 4B + 4C)**
- [ ] Coder A: `p4-1`, `p4-2` → files: `packages/db/prisma/schema.prisma`, `packages/db/prisma/migrations/**` (NEW migration folder).

**Batch 4B — registry split + seed + hydrate + bootstrap + middleware (after 4A)**
- [ ] Coder B: `p4-3`..`p4-12` → files: `packages/shared-types/src/device-types/registry.ts` → split into `code-registry.ts` + `runtime-registry.ts`; `packages/api/src/lib/seed-device-types.ts` (NEW), `packages/api/src/lib/seed-device-types.test.ts` (NEW), `packages/api/src/lib/bootstrap-admin.ts`, `packages/api/src/lib/__tests__/bootstrap-admin-system-admin.test.ts` (NEW), `packages/api/src/lib/startup-gate.ts` (or apps/web instrumentation), `packages/api/src/context.ts`, `packages/api/src/trpc.ts`, `packages/api/src/__tests__/trpc-system-admin.test.ts` (NEW).

**Batch 4C — deviceType router + diff + audit + SSE (after 4A; can run in parallel to 4B since file allowlists disjoint)**
- [ ] Coder C: `p4-13`..`p4-21` → files: `packages/api/src/lib/device-type-diff.ts` (NEW), `packages/api/src/lib/__tests__/device-type-diff.test.ts` (NEW), `packages/api/src/lib/event-bus.ts` (NEW if needed), `packages/api/src/routers/deviceType.ts` (NEW), `packages/api/src/routers/__tests__/deviceType.test.ts` (NEW), `packages/api/src/routers/stream.ts` (subscription extension), `packages/api/src/root.ts`.

**Batch 4D — canvas/device pinning (after 4B + 4C merged so router exists and registry split is done)**
- [ ] Coder D: `p4-22`..`p4-25` → files: `apps/web/stores/canvas-store.ts`, `apps/web/stores/__tests__/canvas-store-versioning.spec.ts` (NEW), `packages/api/src/routers/nodeConfig.ts`, `packages/api/src/lib/device-internal.ts`, `packages/api/src/lib/apply-planner.ts`.

### Phase 5 — four parallel batches after Phase 4 ships
**Batch 5A — deps + primitives (BLOCKING for 5B/5C/5D)**
- [ ] Coder A: `p5-1`, `p5-2` → files: `apps/web/package.json`, `pnpm-lock.yaml`, `apps/web/components/ui/{command,accordion,form,table,select,tooltip}.tsx` (NEW).

**Batch 5B — shared admin components (after 5A)**
- [ ] Coder B: `p5-3`..`p5-10` → files: `apps/web/components/ui/tag-chip-input.tsx` (NEW), `apps/web/components/ui/__tests__/tag-chip-input.spec.tsx` (NEW), `apps/web/components/admin/device-types/{port-row-editor,config-schema-field-builder,node-live-preview}.tsx` (NEW), `apps/web/components/admin/device-types/__tests__/*.spec.tsx` (NEW).

**Batch 5C — admin pages + breaking modal + configSchema migration (after 5B)**
- [ ] Coder C: `p5-11`..`p5-14`, `p5-17` → files: `apps/web/app/(app)/admin/device-types/{page,new/page,[id]/edit/page}.tsx` (NEW), `apps/web/components/admin/device-types/breaking-change-modal.tsx` (NEW), `packages/api/src/scripts/backfill-device-type-config-schema.ts` (NEW).

**Batch 5D — dynamic node-config-dialog (after 5B; isolated to canvas/nodes; coordinate with Coder E for last-mile delete of legacy schemas)**
- [ ] Coder D: `p5-15`, `p5-16` → files: `apps/web/components/canvas/nodes/node-config-dialog.tsx`, `apps/web/components/canvas/__tests__/node-config-dialog-dynamic.spec.tsx` (NEW), `apps/web/lib/build-zod-from-config-schema.ts` (NEW).

**Batch 5E — upgrade flow + lazy backfill + i18n + nav + SSE wiring (after 5C + 5D)**
- [ ] Coder E: `p5-18`..`p5-25` → files: `apps/web/components/canvas/nodes/device-node.tsx`, `apps/web/components/canvas/nodes/upgrade-node-modal.tsx` (NEW), `apps/web/components/canvas/nodes/__tests__/upgrade-node-modal.spec.tsx` (NEW), `packages/api/src/routers/nodeConfig.ts`, `packages/api/src/routers/__tests__/nodeConfig-lazy-version-backfill.test.ts` (NEW), `packages/shared-types/src/device-types/schema.ts` (i18n fields), `apps/web/app/(app)/layout.tsx`, `apps/web/components/layout/app-shell.tsx`, `apps/web/components/canvas/canvas.tsx` (SSE subscription), `apps/web/components/canvas/node-palette.tsx` (SSE subscription), `apps/web/app/(app)/admin/device-types/page.tsx` (SSE subscription).

**Batch 5F — e2e suite (after all of 5C/5D/5E green)**
- [ ] Coder F: `p5-26` → files: `apps/web/e2e/device-type-builder/{admin-create,admin-edit-non-breaking,admin-edit-breaking-confirm,admin-delete-blocked,canvas-upgrade-node,canvas-upgrade-port-rename}.spec.ts` (NEW), `apps/web/e2e/helpers/device-type-fixtures.ts` (NEW).

### Phase 6 — single closeout pass
- [ ] Coder A: `p6-1`..`p6-4` → no NEW files; only deletions + README + openspec validate + final test runs.

### Dependencies (cross-phase critical path)
1. Phase 1 must merge before Phase 2 (tag fields needed for tag-validation impl).
2. Phase 2 must merge before Phase 3 (CI must be green under USE_TAG_VALIDATION=true before deleting legacy path).
3. Phase 3 must merge before Phase 4 (no point hydrating DB-backed registry while legacy validation still active).
4. Phase 4 Batch 4A (schema) is a hard blocker for 4B/4C/4D.
5. Phase 5 Batch 5A (deps + primitives) is a hard blocker for 5B/5C/5D/5E.
6. Phase 5 Batch 5D (dynamic node-config-dialog) must complete before Phase 6 deletion of legacy per-category Zod schemas in `node-types.ts` (this is why `p3-7` is sequenced LAST in Phase 3's Implementation Plan order — actual hot-removal of those exports happens in Phase 6 cleanup; Phase 3 only marks them deprecated).
7. SSE subscription wiring in 5E depends on router subscription procedure from 4C.

### Risk Areas
- **AuditLog.orgId for instance-wide mutations**: AuditLog model REQUIRES orgId (FK Organization onDelete: Cascade). DeviceType is instance-global. Decide during `p4-18` impl: (a) use actor's first OrganizationMember.orgId; (b) introduce a "system" Org sentinel created during bootstrap; (c) make AuditLog.orgId nullable via a migration. **Recommendation**: pick (b) — bootstrapAdmin can create a `system` org and use its id for instance-wide audits without schema migration churn. Document in plan + ADR before coding `p4-18`.
- **Better-auth session callback**: better-auth's plugin system controls session payload. Confirm during `p4-10` whether `additionalFields` on user (better-auth `user.additionalFields` config) is the cleanest path, OR enrich `ctx` in `packages/api/src/context.ts` post-`auth.api.getSession`. The plan currently assumes the latter (context enrichment) as the safer fallback.
- **tRPC subscription transport**: tRPC subscriptions need a WebSocket or SSE transport on the Next.js side; if the app is currently HTTP-only, `p4-19` will need to add a transport. Confirm during impl; fallback is polling `deviceType.list` query invalidation via a long-poll if WS is not wired.
- **Implicit port hydration affecting existing canvas data**: Phase 3 implicit-port injection runs at hydration; existing NodeConfig.edges referencing `_mqtt_out`/`_mqtt_in` won't exist yet because those edges currently rely on PIPELINE_EDGES auto-allow. e2e/invalid-connection + apps/web/e2e/pipeline-apply must be re-recorded with the new implicit-port handles.
- **15 manifests × dual-tag declaration churn**: Mechanical but tedious. Coder A in Phase 1 should script this if possible — derive each port's tags from existing acceptsProtocols via `derivePortTagsFromLegacy()` (defined in Phase 2) then commit the JSON. Beware: Phase 1 ships BEFORE Phase 2 defines derivePortTagsFromLegacy — do the mapping by hand in Phase 1 from the same lookup table (document it inline in a comment that the table is repeated in Phase 2).
- **PortType `analog-input` not in current Zod enum**: Phase 1 manifests + Phase 5 port editor list `analog-input` (per spec) but `port-types.ts` enum (lines 3) currently has `analog-input` already — confirm during impl. (Spec lists portType options: `rs485-bus | mqtt-topic | analog-input | lorawan-uplink | ethernet | usb-serial`; matches current enum.)
- **`Organization.isSystemAdmin` ≠ `User.isSystemAdmin`**: Two distinct flags now. AppShell currently uses Org-level (apps/web/app/(app)/layout.tsx:55). Coder E in Phase 5 must migrate the `/admin/device-types` nav link to read `session.user.isSystemAdmin` while leaving the Org-scoped consumer untouched (it still gates the "시스템 기본값" link).

## Done Criteria
- [ ] All `todos` in frontmatter are `status: done` and matching body checklists are `[x]`.
- [ ] `openspec validate add-device-type-builder --strict` passes (`p6-3`).
- [ ] `pnpm -w typecheck` and `pnpm -w test` green across all packages and apps (`p6-4`).
- [ ] Playwright e2e suite passes including `apps/web/e2e/device-type-builder/*.spec.ts`, `apps/web/e2e/invalid-connection.spec.ts`, and `apps/web/e2e/pipeline-apply.spec.ts` (`p6-4`).
- [ ] All OpenSpec change tasks (`openspec/changes/add-device-type-builder/tasks.md` items 1.1 through 6.4) are `[x]`.
- [ ] No remaining imports of `ProtocolFamily`, `CONNECTION_MATRIX`, `isValidNodeConnection`, `LEGACY_TYPE_MAP`, `NODE_TYPES`, `SensorDataSchema`, `GatewayDataSchema`, `BrokerDataSchema`, `IngestDataSchema`, `TimescaleDBDataSchema`, `MonitoringDataSchema`, `acceptsProtocols`, or `USE_TAG_VALIDATION` anywhere in the monorepo.
- [ ] In production, server refuses to start with empty `SYSTEM_ADMIN_EMAILS` and no `User.isSystemAdmin=true` unless `ALLOW_NO_SYSTEM_ADMIN=true`.
- [ ] DeviceType + DeviceTypeVersion + AuditLog rows are written + readable end-to-end via `/admin/device-types`.

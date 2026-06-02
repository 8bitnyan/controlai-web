# Tasks: add-device-type-builder

Phased rollout. Each phase must land green (lint, typecheck, unit + e2e tests) before the next begins. Phase 1 is non-breaking; phases 2–3 are gated by USE_TAG_VALIDATION env flag; phases 4–5 ship the user-visible features.

## Phase 1 — Schema-additive tag fields (non-breaking)

- [x] 1.1 Add `provides: z.array(z.string().regex(...))` and `accepts: z.array(z.string().regex(...))` to `DevicePortSchema` in packages/shared-types/src/device-types/schema.ts (default `[]`; coexist with existing `acceptsProtocols`).
- [x] 1.2 Add `packages/shared-types/src/device-types/reserved-tags.ts` exporting RESERVED_TAGS = {pipeline, wildcard}.
- [x] 1.3 Migrate the 15 code manifests under manifests/{core,daejak}/* to declare provides/accepts in parallel with the existing acceptsProtocols (additive only; both lists present).
- [x] 1.4 Update DevicePortSchema superRefine to NOT reject extra fields; add per-tag string regex validation.
- [x] 1.5 Add unit tests in packages/shared-types/src/device-types/__tests__/tags.spec.ts: tag string regex, reserved-tags presence, manifest provides/accepts arrays populated.
- [x] 1.6 No code consumes the new fields yet — verify by running `pnpm typecheck` and `pnpm test` green.

## Phase 2 — Dual-mode validateConnection behind USE_TAG_VALIDATION flag

- [x] 2.1 In packages/shared-types/src/device-types/registry.ts: implement `validateConnectionViaTags(args)` returning `{ ok: boolean; code; reason }` with provides∩accepts logic + wildcard support + direction guards.
- [x] 2.2 Modify `validateConnection(args)` to read `process.env.USE_TAG_VALIDATION === 'true'` and dispatch to the new tag path or the legacy protocol path.
- [x] 2.3 Add packages/shared-types/src/device-types/__tests__/validate-connection-tags.spec.ts covering: wildcard match, direction-flip rejection, capacity check unchanged, bidir port pairings (3 combinations).
- [x] 2.4 Backfill: when USE_TAG_VALIDATION is on AND the source/target ports lack provides/accepts, derive them on-the-fly from `acceptsProtocols` via a deterministic mapping `{ 'modbus-rtu' → 'rs485-uplink', 'mqtt' → 'mqtt-stream', 'analog-4-20ma' → '...' }`. Implement in `derivePortTagsFromLegacy()`.
- [x] 2.5 Set USE_TAG_VALIDATION=true in CI test env, verify all existing connection tests still pass.

## Phase 3 — Tag-only world: delete ProtocolFamily + PIPELINE_EDGES + LEGACY_TYPE_MAP

- [x] 3.1 Delete `packages/shared-types/src/device-types/protocol-families.ts` and remove all imports across apps/* + packages/* (rg + LSP rename).
- [x] 3.2 Delete `acceptsProtocols` from DevicePortSchema.
- [x] 3.3 Delete `PIPELINE_EDGES` allowlist from registry.ts; ensure broker/gateway/ingest/tsdb/monitoring manifests declare explicit implicit ports (per the reserved-tag matrix in proposal.md).
- [x] 3.4 Delete `packages/shared-types/src/connection-rules.ts` (CONNECTION_MATRIX + isValidNodeConnection) and remove imports.
- [x] 3.5 Delete `packages/shared-types/src/node-types.ts` legacy enums (NODE_TYPES, NodeType, *DataSchema) AFTER migrating consumers (canvas-store, node-config-dialog, etc.) to the registry-driven model.
- [x] 3.6 Delete `LEGACY_TYPE_MAP` and its readers (node-palette.tsx, canvas.tsx, nodeConfig.ts).
- [x] 3.7 Refactor `apps/web/components/canvas/nodes/device-node.tsx` to compute handle colors/labels from port tags (no protocol references).
- [x] 3.8 Remove USE_TAG_VALIDATION flag; tag path is the only path.
- [x] 3.9 Update all impacted tests (canvas-validation.spec.tsx, connection-rules.test.ts → tag-validation.test.ts; invalid-connection.spec.ts e2e).

## Phase 4 — DB-backed DeviceType registry + admin tRPC router + boot upsert

- [x] 4.1 Prisma schema: add `DeviceType` model + `DeviceTypeVersion` model + `User.isSystemAdmin Boolean @default(false)` + `Device.deviceTypePinnedVersion text` (per device-lifecycle delta). Generate migration.
- [x] 4.2 Prisma migration applies cleanly; `prisma generate` succeeds.
- [x] 4.3 Refactor `packages/shared-types/src/device-types/registry.ts`: split into `code-registry.ts` (in-memory Map from manifests, used only by seed) and `runtime-registry.ts` (hydrated from DB on boot). Public API unchanged (`getDeviceType`, `listDeviceTypes`, `validateConnection`, `assertKnownDeviceType`).
- [x] 4.4 Implement `seedDeviceTypesFromCode(prisma)` in a new packages/api/src/lib/seed-device-types.ts. Idempotent upsert: only insert rows whose id is not yet in DB. Source='builtin'.
- [x] 4.5 Implement `hydrateRegistryFromDb(prisma)` in the same lib, populating the in-memory Map at boot. Called from packages/api/src/lib/bootstrap-admin.ts after admin bootstrap.
- [x] 4.6 Add `User.isSystemAdmin` seeding from `SYSTEM_ADMIN_EMAILS` env in bootstrapAdmin.
- [x] 4.7 Add production startup guard: refuse to start if no system-admin exists and `ALLOW_NO_SYSTEM_ADMIN !== 'true'`.
- [x] 4.8 Add `systemAdminProcedure` middleware in packages/api/src/trpc.ts. Add session callback to include `session.user.isSystemAdmin`.
- [x] 4.9 Create `packages/api/src/routers/deviceType.ts` with procedures: list (paginated, filter by category + tags + search), get, create, update (with diff-detection for breaking + version bump), delete (soft + reference check), restoreVersion, listVersions, diffVersions, allKnownTags (cached 30s), countReferences.
- [x] 4.10 Wire deviceType router into packages/api/src/root.ts.
- [x] 4.11 Implement AuditLog row writing in every mutation (before/after diff via the same diffManifest function used for breaking detection).
- [x] 4.12 Implement SSE broadcast on the `instance:device-types` channel; reuse existing stream-service.
- [x] 4.13 Migrate `apps/web/stores/canvas-store.ts` consumers (addNode, replaceDeviceType, loadConfig) to stamp `deviceTypeVersion` from `getDeviceType(...).currentVersion`.

## Phase 5 — Admin UI + visual config-schema builder + upgrade flow

- [x] 5.1 Install dependencies in apps/web: `react-hook-form`, `@hookform/resolvers`, `@dnd-kit/core`, `@dnd-kit/sortable`, `@dnd-kit/utilities`.
- [x] 5.2 Create `apps/web/components/ui/tag-chip-input.tsx` (shadcn Badge + Command wrapper). Unit test with @testing-library.
- [x] 5.3 Create `apps/web/components/admin/device-types/port-row-editor.tsx` with dnd-kit drag-reorder + collapse.
- [x] 5.4 Create `apps/web/components/admin/device-types/config-schema-field-builder.tsx` (visual JSON-schema-subset builder).
- [x] 5.5 Create `apps/web/components/admin/device-types/node-live-preview.tsx` — single-node ReactFlow render using production device-node.tsx component.
- [x] 5.6 Create `apps/web/app/(app)/admin/device-types/page.tsx` (list).
- [x] 5.7 Create `apps/web/app/(app)/admin/device-types/new/page.tsx`.
- [x] 5.8 Create `apps/web/app/(app)/admin/device-types/[id]/edit/page.tsx` with accordion form, tabs for Identity / Ports / Tags / Visual / DefaultSignal / Constraints / ConfigSchema / i18n / History.
- [x] 5.9 Implement breaking-edit confirmation modal (lists diff issues, requires explicit confirm).
- [x] 5.10 Refactor `apps/web/components/canvas/nodes/node-config-dialog.tsx` to render dynamically from `manifest.configSchema` (replaces hardcoded SensorConfigForm/etc).
- [x] 5.11 Add upgrade-available badge to device-node.tsx; implement upgrade modal with port-id rename mapping UI.
- [x] 5.12 Implement lazy boot-time NodeConfig.nodes deviceTypeVersion backfill in packages/api/src/routers/nodeConfig.ts `load` procedure.
- [x] 5.13 Add i18n locale fallback in device-node label rendering.
- [x] 5.14 Add nav link to /admin/device-types in app shell (gated by session.user.isSystemAdmin).
- [x] 5.15 e2e tests: apps/web/e2e/device-type-builder/*.spec.ts (create, edit, delete-blocked, upgrade-node, port-rename-mapping).

## Phase 6 — Cleanup + docs

- [x] 6.1 Delete obsolete files: packages/shared-types/src/{node-types.ts, connection-rules.ts, device-types/protocol-families.ts, device-types/default-data.ts(LEGACY_TYPE_MAP only)}.
- [x] 6.2 Update README with admin device-type builder docs.
- [x] 6.3 openspec validate add-device-type-builder --strict → all pass.
- [x] 6.4 Archive change after merge with openspec archive.

## Validation Gates

Each phase conclusion includes:
- `pnpm typecheck` clean across all packages
- `pnpm test` green (unit + component tests)
- Phase-specific integration tests (e2e for phases 4–5)
- No regressions in existing canvas/apply flows

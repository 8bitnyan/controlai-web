---
name: "Fix canvas infra-node ports/registration + TSDB real-device telemetry (fix-forward device-types refactor)"
type: "nonspec"
plan_status: "in_progress"
created: "2026-06-08T02:30:00Z"
last_updated: "2026-06-08T03:30:00Z"
---

## CHECKPOINT (session-compaction)

DONE:
- Bug 1 (tsdb/ingest no input port): FIXED — `deviceType.get` applies `injectImplicitPipelinePorts` (packages/api/src/routers/deviceType.ts) + 3 tests.
- Bug 2 (broker/ingest/tsdb "Unregistered"): FIXED — device-node.tsx uses UNKNOWN_MANIFEST (category 'monitoring', not sensor) fallback + INFRA_CATEGORIES guard on isUnregistered.
- Bug 3 (TSDB only simulated): FIXED — new packages/api/src/lib/resolve-daemon-row-key.ts splits `<hwid>:<channel>`; telemetry.range uses it + 11 tests.
- daejak→modules rename: code-complete (only docs/openspec markdown mention daejak).
- 3 original failing tests fixed: canvas-store-payload (declaredCategory made OPTIONAL in payload-topology.ts), device-type-diff, nodeConfig-lazy-version-backfill.
- TS2742 (appRouter/streamRouter): FIXED via `declaration:false`+`declarationMap:false` in packages/api/tsconfig.json (api is noEmit; web imports AppRouter type from source — safe).
- TYPECHECK GREEN repo-wide: api 0, web 0, shared-types clean. shared-types tests 134 pass.

REMAINING (Phase E — user approved "fix all 11"):
- 11 api tests fail (refactor fallout, NOT from the 3 bug fixes):
  - src/__tests__/site-geo.test.ts (6) — CreateSiteGroupSchema/UpdateSiteGroupSchema geo parse now returns false for valid coords ("expected false to be true"). Schema shape changed by refactor.
  - src/routers/__tests__/device.test.ts (2) — deleteDeviceInternal (device-internal.ts:195) behavior changed (UNREGISTERED hard delete / REGISTERED soft archive + audit).
  - src/__tests__/connection-rules.test.ts (1) — validateConnection "rejects incompatible tags" (category-adjacency model relaxed tag gating).
  - src/__tests__/apply-executor.test.ts (1) — executeOp "treats 409 on createSite as idempotent success".
  - src/lib/__tests__/bootstrap-system-root-broker.test.ts (1) — placeholder project/site + system root broker happy path.
- These need diagnosis against refactor intent (some may be intended behavior changes → update test; some may be real regressions → fix source).
- Runtime/E2E verification of the 3 bug fixes: user will smoke-test themselves (code+unit deemed sufficient).
- NOTE: committed HEAD is itself a WIP checkpoint with some pre-existing failing tests; the `node:crypto` web build failure is a separate pre-existing infra issue (do not chase).


# Fix: canvas infra ports + "Unregistered" masquerade + TSDB real-device rows

Three user-reported bugs, all surfacing on top of the in-progress `daejak→modules`
device-types refactor in the working tree. Diagnoses confirmed with code reads +
live DB inspection (active NodeConfig + Device rows + stored manifests).

## Confirmed root causes

### Bug 1 — TSDB (and ingest) canvas node has no input port
- Stored DB manifests: `core-generic-tsdb` = `{category:'tsdb', ports:[]}`,
  `core-generic-ingest` = `{category:'ingest', ports:[]}` (verified in DB).
- `injectImplicitPipelinePorts` (runtime-registry.ts:7-23) adds `_metric_in`/`_metric_out`
  for tsdb and `_mqtt_in`/`_metric_out` for ingest — but ONLY in the runtime-registry
  write paths. The tRPC `deviceType.get` (deviceType.ts:69-77) returns the **raw**
  stored manifest with NO injection.
- `device-node.tsx:67-70` resolves `manifest = manifestOverride ?? remoteManifest(DB) ?? localManifest ?? core-generic-sensor`.
  The DB manifest (raw, `ports:[]`) **wins** over the local injected one → tsdb/ingest render with no ports.

### Bug 2 — broker/ingest/tsdb show "Unregistered" badge though registered
- DB: infra Device rows are `registrationState=REGISTERED` but `realUuid=null`.
- `device-node.tsx:88-89`: `isPhysical = category==='sensor'||'gateway'`;
  `isUnregistered = device ? device.registrationState==='UNREGISTERED' : isPhysical`.
- A correctly-resolved infra manifest (category tsdb/ingest/broker) is NOT physical →
  should never badge. The badge therefore comes from the **last-resort fallback to
  `core-generic-sensor`** (device-node.tsx:70) when both remote+local manifest miss,
  whose category is `sensor` → `isPhysical=true`, `device==null` → "Unregistered".
  The refactor also just gave `core-generic-sensor` a `_sensor_out` (out-only) port,
  so the fallback simultaneously explains "no input port".
- Reinforced by `nodeConfig.ts:207,246` defaulting missing `deviceTypeId` to `core-generic-sensor`.

### Bug 3 — TSDB tab shows ONLY simulated devices for a time range
- Real devices (`modules-main`, `modules-vm`) have hex `realUuid` (e.g. `2E0042...`).
- Daemon TSDB rows for real boards are keyed `sensorId/deviceKey = <hwid>:<channel>`.
- `telemetry.range` remap (telemetry.ts:177-184) does EXACT matching only:
  `byUuid.has(r.deviceKey)` against bare `realUuid` → `2E0042...:0` misses → row passes
  through unmapped → filtered out by the catalog UI.
- The live SSE path (`resolveDeviceKey`, use-site-telemetry.ts:35-44) DOES split
  `<hwid>:<channel>` and match the bare hwid — which is why the live broker log works
  for real devices but the TSDB tab does not. Asymmetry between the two code paths.

## Fix plan (fix-forward; complete the refactor)

### Phase A — Manifest normalization chokepoint (Bug 1)
- A1. In `packages/api/src/routers/deviceType.ts` `get` (and any other endpoint that
  returns a stored manifest to the canvas, e.g. list/preview if applicable), apply
  `injectImplicitPipelinePorts` to the returned manifest so DB-backed zero-port infra
  categories get their implicit ports. Keep DB precedence; just normalize on the way out.
- A2. Add a unit test: `deviceType.get('core-generic-tsdb')` returns a manifest whose
  ports include `_metric_in`+`_metric_out`; ingest returns `_mqtt_in`+`_metric_out`.

### Phase B — Kill the sensor masquerade + infra registration display (Bug 2)
- B1. In `apps/web/components/canvas/nodes/device-node.tsx`: replace the universal
  last-resort `getDeviceType('core-generic-sensor')!` fallback with an explicit
  **unknown/placeholder** manifest (neutral category, e.g. a dedicated `core-unknown`
  or an inline placeholder) that does NOT report category `sensor` — so an unresolved
  manifest never masquerades as a physical board.
- B2. Harden the `isUnregistered` predicate so **only physical (sensor/gateway)**
  categories can ever show "Unregistered"; infra categories (broker/ingest/tsdb/monitoring)
  are never flagged. (Use the existing `isInfraDeviceType`/categories helper.)
- B3. Verify the client runtime registry is actually seeded with the infra manifests in
  the web bundle (so `localManifest` resolves and the fallback is rarely hit). If the
  side-effect manifest imports are tree-shaken, ensure `@controlai-web/shared-types`
  pulls in the manifest index. (Investigate during impl; add a guard/test.)
- B4. Review `nodeConfig.ts:207,246` default-to-`core-generic-sensor` on save/create —
  ensure it never assigns sensor to an infra node lacking a deviceTypeId.

### Phase C — TSDB real-device remap parity (Bug 3)
- C1. Extract a shared resolver (or mirror the logic) so `telemetry.range` remap splits
  composite `<hwid>:<channel>` keys the same way `resolveDeviceKey` does: match the
  bare hwid against `byUuid`, preserve the channel as `sensorId` on the remapped row.
  Also handle the `r.sensorId` composite case symmetrically.
- C2. Prefer factoring the hwid-split + map-match into one helper reused by both the API
  remap and the web SSE resolver so they can't drift again.
- C3. Tests: extend `telemetry-range-remap.test.ts` — a real-device row keyed
  `<hwid>:<channel>` remaps to the Prisma deviceKey; sim rows still remap by canvasNodeId.

### Phase D — Finish the daejak→modules refactor + restore green
- D1. Grep for any remaining `daejak` references across the repo (code, tests, seeds,
  fixtures); migrate/remove them. (Persisted nodes already use `modules-*` per DB.)
- D2. Fix the refactor's own currently-failing tests that are NOT dashboard-related:
  - `apps/web/stores/__tests__/canvas-store-payload.spec.ts` (`declaredCategory` missing
    on GatewaySpec/ChildSpec fixtures).
  - `packages/api` `nodeConfig-lazy-version-backfill.test.ts` + `device-type-diff.test.ts`.
- D3. Confirm `category-adjacency` + `declaredCategory` are consistently wired (schema,
  payload-topology, infer-device-type) and no dangling exports.

### Phase E — Verification
- E1. `pnpm --filter @controlai-web/api typecheck && test`, `pnpm --filter web typecheck && test`,
  `pnpm --filter @controlai-web/shared-types test` all green.
- E2. Manual: open the canvas — broker/ingest/tsdb show NO "Unregistered" badge; tsdb has
  a `_metric_in` input port. TSDB tab over 1h shows BOTH real (modules-*) and simulated rows.
- E3. `pnpm lint` clean on changed files; no `as any`/ts-ignore.

## Risk / sequencing notes
- A, B, C are largely independent (api vs web vs api) → can parallelize across coders.
- D (refactor cleanup) should land alongside so the suite goes green.
- Do NOT change the daemon contract; fix is entirely client/server-side remap + manifest normalization.
- Bug 2 root trigger (registry seeding vs fallback) to be pinned with a one-line runtime
  log during impl; the fix is robust either way (no sensor masquerade + infra never "unregistered").

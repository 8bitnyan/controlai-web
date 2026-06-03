# Tasks: Simulator Graph-Aware Gateway↔Sensor Resolution

## 1. Shared category classification (`@controlai-web/shared-types`)

- [x] 1.1 Add a module (e.g. `packages/shared-types/src/device-types/categories.ts`) exporting `INFRA_CATEGORIES: ReadonlySet<string>` = `{'broker','ingest','tsdb','monitoring'}`, `isInfraDeviceType(deviceTypeId)` (true when `getDeviceType(id)?.category` is in the set), and `isSensorlikeDeviceType(deviceTypeId)` (true when the type has a manifest AND category is neither `gateway` nor infra).
- [x] 1.2 Re-export the three symbols from the shared-types package index; rebuild `packages/shared-types`.
- [x] 1.3 Add a small unit test covering: infra types → `isInfraDeviceType` true / `isSensorlikeDeviceType` false; sensor types → opposite; gateway type → both false; unknown id → both false.

## 2. Refactor Apply to use the shared classification (`packages/api/src/routers/apply.ts`)

- [x] 2.1 Remove the local `INFRA_CATEGORIES` constant and `isInfraDeviceType` helper (lines ~11–16); import `INFRA_CATEGORIES` / `isInfraDeviceType` from `@controlai-web/shared-types`.
- [x] 2.2 Update the reparent sensor-filter (lines ~819–820) to use the shared `isInfraDeviceType` (and keep the explicit `category === 'gateway'` exclusion) — behavior must be identical.
- [x] 2.3 Run the existing apply tests; confirm green (no behavior change).

## 3. Pure graph resolver (`apps/simulator/src/gateway-graph.ts` — NEW)

- [x] 3.1 Define types `GraphNode { id; data?: { deviceTypeId?; config? } }`, `GraphEdge { source?; target? }`, `DeviceLite { deviceKey; canvasNodeId; deviceTypeId; config }`, `GatewaySensorGroup { gatewayCanvasNodeId; gatewayDeviceKey; sensors: SensorConfig[] }`.
- [x] 3.2 Implement `buildSensorConfig(device: DeviceLite): SensorConfig` reproducing the current manager logic verbatim (read `config.signal`; `isSensorType`/`isPattern` guards; `manifest.defaultSignal` defaults for unit/intervalMs; `id`/`label` = `canvasNodeId`; `deviceTypeId`). Reuse the existing `isSensorType`/`isPattern` helpers (export them from manager or move to a shared spot).
- [x] 3.3 Implement `resolveGatewaySensorGroups({ nodes, edges, devicesByCanvasNodeId })`: build `nodeById`; build undirected adjacency from edges; select gateway nodes (`getDeviceType(data.deviceTypeId)?.category === 'gateway'` AND present in `devicesByCanvasNodeId`); for each, collect adjacent sensor-like (`isSensorlikeDeviceType`) nodes that are present in `devicesByCanvasNodeId`; build `SensorConfig[]`; return one group per gateway (empty sensors allowed).
- [x] 3.4 Ensure the resolver is Prisma-free and deterministic (stable ordering of sensors, e.g. by `canvasNodeId`).

## 4. Rewire `reconcileSiteGroup` (`apps/simulator/src/manager.ts`)

- [x] 4.1 Change the device query to select `deviceKey`, `canvasNodeId`, `deviceTypeId`, `config` for `where: { siteId, simulationDesired: true }`; drop `include: { children: true }` and the `parentDeviceKey` ordering.
- [x] 4.2 Load the latest config: `prisma.nodeConfig.findFirst({ where: { siteId: siteGroupId }, orderBy: { version: 'desc' } })`. If `null`: leave `desiredGatewayIds` empty, run the existing stop loop, ensure the reconcile loop is scheduled, and return.
- [x] 4.3 Parse `nodes`/`edges` (defensive cast of the `Json` columns to `GraphNode[]`/`GraphEdge[]`), build `devicesByCanvasNodeId`, call `resolveGatewaySensorGroups`.
- [x] 4.4 For each group: `prisma.gateway.findUnique({ where: { deviceKey: group.gatewayDeviceKey } })`; `if (!gateway) continue`; `desiredGatewayIds.add(gateway.id)`; `await startGateway(gateway.id, group.sensors.length ? group.sensors : undefined)`.
- [x] 4.5 Keep the existing "stop runtimes for this site not in `desiredGatewayIds`" loop and the per-site reconcile-loop scheduling unchanged.
- [x] 4.6 Remove now-dead `byParent` grouping code and any imports left unused; keep `getDeviceType` import.

## 5. Confirm boot-reconcile unaffected (`apps/simulator/src/boot-reconcile.ts`)

- [x] 5.1 Verify it still enumerates `siteId`s via `groupBy({ where: { simulationDesired: true }, by: ['siteId'] })` and delegates to `reconcileSiteGroup`; no change required. Add a brief comment noting reconcile now reads `NodeConfig`.

## 6. Tests

- [x] 6.1 `apps/simulator/src/__tests__/gateway-graph.test.ts` (NEW): inverted `sensor→gateway` topology resolves gateway + sensors; multiple sensors; infra neighbors excluded; gateway not at graph root found; unknown-type neighbor excluded; sensor not in `devicesByCanvasNodeId` excluded; multi-gateway sensor under each; `SensorConfig` fields/defaults equal the legacy mapping for a representative `config.signal`.
- [x] 6.2 Update `apps/simulator/src/__tests__/manager.test.ts`: (a) no `NodeConfig` → `startGateway` not called and stale runtime stopped; (b) latest `NodeConfig` + provisioned `Gateway` row → `startGateway` called with resolved sensors; (c) gateway node without a `Gateway` row → skipped; plus multi-gateway start, config.signal override flowing into NBIRTH, non-simulation-desired gateway skipped, and runtime halt when simulationDesired flips false. Mock `prisma.nodeConfig.findFirst` accordingly.
- [x] 6.3 Run the simulator test suite and the shared-types/api suites; fix any breakage caused by these changes only.

## 7. Verification

- [x] 7.1 `lsp_diagnostics` clean on all modified/new files.
- [x] 7.2 Typecheck `packages/shared-types`, `packages/api`, `apps/simulator` (only pre-existing, unrelated errors may remain — confirm via baseline if needed).
- [ ] 7.3 Manual end-to-end smoke (optional, requires EC2 broker reachable): with a provisioned gateway + adjacent sensors on the canvas, toggle simulation on and confirm the simulator logs `Gateway connected` and NDATA outbox events, and the canvas live-view shows readings.

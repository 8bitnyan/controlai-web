# Design: Graph-Aware Gateway↔Sensor Resolution In The Simulator

## Context

The simulator (`apps/simulator`) runs one MQTT publisher per provisioned gateway. For each gateway it needs the set of **sensor devices** whose generated signals it publishes (as `readings[]` inside `modules/{groupId}/NDATA/{clientId}` CBOR frames). Today that set is derived from `Device.parentDeviceKey` under the assumption "gateway is a root device, sensors are its children". The canvas persists the opposite hierarchy, so the set is empty / the gateway is never found. See `proposal.md` for the full root-cause trace and the live-DB evidence.

The fix moves the membership source of truth to the **canvas graph** (`NodeConfig.nodes` + `NodeConfig.edges`), which the simulator can already read via the shared `@controlai-web/db` Prisma client.

## Current behavior (verbatim anchors)

`apps/simulator/src/manager.ts` `reconcileSiteGroup` (lines ~773–836):

```ts
const devices = await prisma.device.findMany({
  where: { siteId: siteGroupId, simulationDesired: true },
  include: { children: true },
  orderBy: { parentDeviceKey: 'asc' },
});
const byParent = new Map<string | null, typeof devices>();
// ...group by parentDeviceKey...
const parentDevices = byParent.get(null) ?? [];           // ROOT devices only
for (const gatewayDevice of parentDevices) {
  const manifest = getDeviceType(gatewayDevice.deviceTypeId);
  if (!manifest || manifest.category !== 'gateway') continue;   // gateway must be root
  const gateway = await prisma.gateway.findUnique({ where: { deviceKey: gatewayDevice.deviceKey } });
  if (!gateway) continue;
  const children = byParent.get(gatewayDevice.deviceKey) ?? [];  // expects sensors here
  // build SensorConfig[] from each child.config.signal
  await startGateway(gateway.id, sensors);
}
// stop runtimes for this site not in desiredGatewayIds
// schedule per-site reconcile loop
```

`SensorConfig` build (lines ~803–820) reads each child's `config.signal` with `isSensorType` / `isPattern` guards and `manifest.defaultSignal` defaults, using `id: child.canvasNodeId`.

`NodeConfig` (Prisma): `siteId` (mapped `siteGroupId`), `version Int`, `nodes Json`, `edges Json`, `isActive`. Persisted node shape: `{ id, data?: { deviceTypeId?, config? } }`; edge shape: `{ source?, target? }`.

Categories (`DeviceTypeCategory`): `SENSOR | GATEWAY | BROKER | INGEST | TSDB | MONITORING`. `getDeviceType(id)?.category` returns the lowercase string. `apply.ts` has a local `INFRA_CATEGORIES = new Set(['broker','ingest','tsdb','monitoring'])`.

## Target design

### Data flow

```mermaid
flowchart TD
    RC["reconcileSiteGroup(siteId)"] --> Q1["prisma.device.findMany<br/>simulationDesired=true<br/>(canvasNodeId, deviceKey, deviceTypeId, config)"]
    RC --> Q2["prisma.nodeConfig.findFirst<br/>where siteId orderBy version desc<br/>(latest)"]
    Q1 --> M["devicesByCanvasNodeId: Map"]
    Q2 --> G{"NodeConfig found?"}
    G -- no --> STOPALL["desiredGatewayIds = ∅<br/>stop site runtimes"]
    G -- yes --> RES["resolveGatewaySensorGroups(nodes, edges, devicesByCanvasNodeId)"]
    RES --> LOOP["for each group"]
    LOOP --> GW{"Gateway row exists<br/>for group.gatewayDeviceKey?"}
    GW -- no --> SKIP["continue"]
    GW -- yes --> START["desiredGatewayIds.add(gateway.id)<br/>startGateway(gateway.id, group.sensors)"]
    START --> STOP["stop runtimes not desired"] --> RELOOP["ensure per-site reconcile loop"]
    STOPALL --> RELOOP
```

### Pure resolver (`apps/simulator/src/gateway-graph.ts`, NEW)

Signature (no Prisma — unit-testable):

```ts
interface GraphNode { id: string; data?: { deviceTypeId?: string; config?: unknown } }
interface GraphEdge { source?: string; target?: string }
interface DeviceLite { deviceKey: string; canvasNodeId: string; deviceTypeId: string; config: unknown }

interface GatewaySensorGroup {
  gatewayCanvasNodeId: string;
  gatewayDeviceKey: string;
  sensors: SensorConfig[];
}

function resolveGatewaySensorGroups(input: {
  nodes: GraphNode[];
  edges: GraphEdge[];
  devicesByCanvasNodeId: Map<string, DeviceLite>; // simulationDesired devices only
}): GatewaySensorGroup[];
```

Algorithm:
1. Build `nodeById` from `nodes` (skip nodes without `id`).
2. Build **undirected adjacency**: for each edge with both `source` and `target`, add `target` to `adj[source]` and `source` to `adj[target]`.
3. `gatewayNodes` = nodes where `getDeviceType(node.data?.deviceTypeId)?.category === 'gateway'` **and** `devicesByCanvasNodeId.has(node.id)` (gateway must be a simulation-desired device with a resolvable `deviceKey`).
4. For each gateway node `gw`:
   - `gatewayDeviceKey = devicesByCanvasNodeId.get(gw.id).deviceKey`.
   - `sensorNodeIds` = `adj[gw.id]` filtered to nodes where the adjacent node's category is **sensor-like**: `!isInfraDeviceType(tid) && getDeviceType(tid)?.category !== 'gateway'` (unknown/orphan types are excluded), **and** `devicesByCanvasNodeId.has(adjId)` (the sensor is a simulation-desired device).
   - `sensors` = `sensorNodeIds.map(id => buildSensorConfig(devicesByCanvasNodeId.get(id)))`.
   - push `{ gatewayCanvasNodeId: gw.id, gatewayDeviceKey, sensors }`.
5. Return groups (a gateway with empty `sensors` is still returned).

`buildSensorConfig(device: DeviceLite): SensorConfig` reproduces the existing manager logic verbatim (same defaults, `isSensorType`/`isPattern` guards, `id/label = device.canvasNodeId`, `deviceTypeId`). This builder is shared between the resolver and any fallback path so the published `SensorConfig` shape is byte-for-byte unchanged.

### `reconcileSiteGroup` rewrite

- Query devices with the needed columns (`canvasNodeId`, `deviceKey`, `deviceTypeId`, `config`); drop `include: { children: true }` and the `parentDeviceKey` ordering (no longer used).
- Load latest `NodeConfig`: `prisma.nodeConfig.findFirst({ where: { siteId: siteGroupId }, orderBy: { version: 'desc' } })`.
- If `null`: `desiredGatewayIds` stays empty → existing stop loop tears down any stale runtimes for the site; schedule/keep the reconcile loop; return. (No fallback — agreed.)
- Else parse `nodes`/`edges` (defensively cast the `Json` columns), build `devicesByCanvasNodeId`, call `resolveGatewaySensorGroups`.
- For each group: `gateway = prisma.gateway.findUnique({ where: { deviceKey: group.gatewayDeviceKey } })`; `if (!gateway) continue` (unchanged provisioned-gateway gate); `desiredGatewayIds.add(gateway.id)`; `await startGateway(gateway.id, group.sensors.length ? group.sensors : undefined)` (undefined preserves the current "no sensors → use `gw.sensors` row / NBIRTH-only" fallback at `startGateway`).
- Keep the existing stop loop and per-site reconcile-loop scheduling unchanged.

### Shared category classification (`packages/shared-types`)

Add a small module exporting:

```ts
export const INFRA_CATEGORIES: ReadonlySet<string> = new Set(['broker', 'ingest', 'tsdb', 'monitoring']);
export function isInfraDeviceType(deviceTypeId: string | null | undefined): boolean;     // getDeviceType(id) in INFRA
export function isSensorlikeDeviceType(deviceTypeId: string | null | undefined): boolean; // known type, not gateway, not infra
```

Re-export from the shared-types index. Refactor `apply.ts` to import `INFRA_CATEGORIES` / `isInfraDeviceType` from `@controlai-web/shared-types` and delete the local copies (behavior identical). The simulator resolver imports `isInfraDeviceType` (and uses `getDeviceType` for the gateway check) from shared-types.

## Decisions

- **D1 — Source of truth = canvas graph (not `parentDeviceKey`).** Decouples the simulator from however the canvas edge-direction convention or Apply reparenting evolves. `parentDeviceKey` keeps its other meanings untouched.
- **D2 — Latest `NodeConfig` version (not `isActive`).** Matches the canvas editor's latest-wins load (fixed earlier), so unregistered just-saved devices stream without requiring Apply. Applied/active state remains metadata for the apply pipeline.
- **D3 — No legacy fallback when `NodeConfig` is absent.** Simpler, single code path. Safe because every canvas-created device is written through `nodeConfig.save`, which always persists a `NodeConfig`. Sites with neither a config nor working sim today lose nothing.
- **D4 — Undirected adjacency, direct neighbors only.** Sensor membership is edge-adjacency to the gateway in either direction, excluding gateway/infra categories. Matches Apply's reparent intent and the user's "graph-adjacent non-infra" choice. Sensors connected only through another sensor or through infra are **not** members (kept intentionally strict; revisit only if a real topology needs transitive membership).
- **D5 — Per-adjacent-gateway membership.** A sensor adjacent to N gateways is published by each. Canvas port `maxCount`/`bundleSize` makes N>1 effectively unreachable today, so no deterministic tie-break is added; duplicate readings (if a limit is later raised) are acceptable and non-corrupting.
- **D6 — Shared category classification in shared-types.** One definition consumed by both `apply.ts` and the simulator; eliminates drift between the reparent filter and the simulate filter.

## Risks / trade-offs

- **Reading `NodeConfig` in the simulator** adds a per-reconcile query (every ~5s per active site). Mitigation: it's a single indexed `findFirst` on `siteId`; negligible. Could be cached later if needed.
- **Gateway must be a simulation-desired device.** If a gateway's `Device.simulationDesired` is `false` while its sensors are `true`, the gateway won't start. This matches today's semantics (only simulation-desired devices are considered) and the `setSiteGroupSimulation` bulk toggle sets all devices in the site together.
- **Unknown/orphan device types** (no manifest) are excluded from sensor membership (cannot be classified) — same as Apply's reparent guard.
- **No-fallback** means a hypothetical site with devices but no `NodeConfig` silently simulates nothing; documented and intentional.

## Migration / rollout

No data migration. The change is behavioral in the simulator only; on deploy, the next reconcile (boot or 5s loop or `setSiteGroupSimulation` POST) re-evaluates membership from the graph and starts the correct gateways.

## Test strategy

- **Pure resolver unit tests** (`gateway-graph.test.ts`): inverted `sensor→gateway` topology yields the gateway with its sensors; multiple sensors; infra nodes (broker/ingest/tsdb) excluded even when adjacent; gateway not at graph root still found; unknown-type adjacent node excluded; sensor present in graph but not simulation-desired excluded; multi-gateway sensor appears under each; `SensorConfig` fields/defaults match the legacy builder.
- **Manager reconcile tests** (`manager.test.ts`): no `NodeConfig` → no `startGateway` + stop stale runtime; `NodeConfig` present + provisioned `Gateway` row → `startGateway` called with resolved sensors; gateway node present but no `Gateway` row → skipped.
- **Apply refactor regression**: `apply.ts` still classifies infra/sensor identically after importing from shared-types (existing apply tests must stay green).

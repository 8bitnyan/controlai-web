---
slash_convergence_launched_at: 2026-06-03T08:43:05.024Z
---
# Change: Simulator Resolves Gateway↔Sensor Membership From The Canvas Graph

## Why

The gateway simulator never emits MQTT signals for the realistic canvas topology, so "enable simulation" produces nothing on the broker/gateway path even when all infrastructure (EC2 broker + daemon), certs, and processes are healthy.

Root cause (verified against the live database): the simulator's `reconcileSiteGroup` (`apps/simulator/src/manager.ts`) assumes a **gateway is a root device** (`parentDeviceKey IS NULL`) with **sensors as its direct `parentDeviceKey` children**. But the pipeline canvas draws **data-flow edges** (`sensor → gateway → broker → ingest → tsdb`), and `nodeConfig.save`'s `findParentCanvasNodeId` sets `parent = edge source`. The net persisted hierarchy is the inverse of what the simulator expects:

- The gateway device ends up with `parentDeviceKey = <a sensor>` (so it is **not** a root), and
- Source-only sensor nodes get **no** `parentDeviceKey` at all (they are orphan roots).

Consequently `byParent.get(null)` yields only sensor-category devices (skipped by the `category !== 'gateway'` guard), the gateway is never iterated, `startGateway` is never called, and the post-loop cleanup even **stops** any previously-running gateway runtime for the site — exactly matching the observed `Gateway.desiredState='running'` + `lastStatus='disconnected'` with zero published traffic.

Apply has a band-aid reparent step (`apply.ts` ~796–834) intended to make sensors children of the gateway, but it (a) only runs on a fully successful Apply — so devices added/saved after the last Apply (the common "unregistered" case) are never reparented — and (b) does not make the gateway itself a root, so the `byParent.get(null)` gate still fails.

The robust fix is to **stop overloading `parentDeviceKey` for gateway↔sensor membership** and instead have the simulator derive each gateway's sensors directly from the saved canvas graph (`NodeConfig.edges`), which is the single source of truth the editor already persists.

## What Changes

- **Graph-aware gateway resolution (simulator)**: `reconcileSiteGroup` discovers gateway devices by **device-type category `gateway` regardless of their position in the device hierarchy**, and computes each gateway's sensor set from the **latest `NodeConfig` graph** for the site (its `nodes`/`edges`), not from `Device.parentDeviceKey` / `Device.children`.
- **Sensor membership = graph-adjacent, non-infra**: a gateway's sensors are the canvas nodes **directly connected to the gateway node by an edge (either direction)** whose device-type category is **not** `gateway` and **not** infra (`broker`/`ingest`/`tsdb`/`monitoring`) — i.e. sensor-like leaves. This mirrors Apply's existing reparent intent, but is evaluated at simulate time from the graph.
- **Latest-version config, no fallback**: the simulator reads the **highest-version `NodeConfig`** for the site (consistent with the canvas editor's latest-wins load), so just-saved/unregistered devices simulate immediately. If **no `NodeConfig` exists** for a site, the simulator simulates **nothing** for that site (no legacy `parentDeviceKey` fallback) and stops any stale runtimes — per the agreed decision.
- **Per-adjacent-gateway membership**: if a sensor node is adjacent to more than one gateway, it is simulated under **each** adjacent gateway. In practice the canvas port `maxCount`/`bundleSize` limits make a sensor→multiple-gateways graph effectively impossible, so there is no tie-break; the worst realistic case (if a port limit is later raised) is duplicate readings.
- **Single source of truth for categories (shared-types)**: move the infra/sensor category classification (`INFRA_CATEGORIES`, `isInfraDeviceType`, new `isSensorlikeDeviceType`) into `@controlai-web/shared-types`, and refactor `packages/api/src/routers/apply.ts` to import them instead of its local copy. Both Apply and the simulator consume one definition.
- **Behavior preserved**: a gateway with **zero** adjacent sensors still starts its publisher (NBIRTH-only / its `Gateway.sensors` row), the provisioned-`Gateway`-row requirement is unchanged (`if (!gateway) continue`), `SensorConfig` objects are built **identically** to today from each sensor device's `config.signal`, and the per-site reconcile loop + de-desired-gateway stop logic are unchanged.
- **Tests**: a pure unit-tested graph resolver (inverted `sensor→gateway` topology, multiple sensors, infra excluded, gateway-not-root, no-NodeConfig → empty, multi-gateway adjacency), plus updated `manager` reconcile coverage and the `apply.ts` refactor regression check.

### Non-goals (out of scope)

- **No provisioning-side change**: `nodeConfig.save` / Apply `parentDeviceKey` assignment and the Apply reparent step are **not** modified (the user chose the graph-aware-simulator approach, not "both"). `parentDeviceKey` keeps its existing meaning for the broker→ingest→tsdb chain and parent validation.
- No change to MQTT transport, CBOR encoding, topic format (`modules/{groupId}/{msgType}/{clientId}`), cert issuance, broker provisioning, or the mqtt-bridge ingest path.
- No change to `device.setSiteGroupSimulation`, the canvas `SimulationToggle`, or the web SSE consumers.
- No schema/migration changes.
- No legacy `parentDeviceKey` fallback path in the simulator (explicitly declined).

## Impact

- **Affected specs**:
  - **NEW** capability `gateway-simulation` (this change): how the simulator resolves which devices a gateway simulates, version/membership rules, and the shared category classification.
- **Affected code** (target paths):
  - `apps/simulator/src/manager.ts` — `reconcileSiteGroup`: replace `byParent`/root-gateway logic with graph-based resolution; load latest `NodeConfig`; keep `Gateway`-row gate, `startGateway` calls, stop loop, reconcile loop.
  - `apps/simulator/src/gateway-graph.ts` — **NEW** pure resolver `resolveGatewaySensorGroups(...)` (no Prisma) returning `{ gatewayCanvasNodeId, gatewayDeviceKey, sensors: SensorConfig[] }[]`, plus the `SensorConfig` builder from `config.signal`.
  - `apps/simulator/src/boot-reconcile.ts` — **no change** (still enumerates `siteId`s via `groupBy` and delegates to `reconcileSiteGroup`).
  - `packages/shared-types/src/device-types/categories.ts` (or nearest existing module) — **NEW** exports `INFRA_CATEGORIES`, `isInfraDeviceType`, `isSensorlikeDeviceType`; re-exported from the shared-types index.
  - `packages/api/src/routers/apply.ts` — replace local `INFRA_CATEGORIES` / `isInfraDeviceType` (lines ~11–16) with shared-types imports; behavior unchanged.
  - Tests: `apps/simulator/src/__tests__/gateway-graph.test.ts` (**NEW**), update `apps/simulator/src/__tests__/manager.test.ts`, and a small shared-types/apply regression check.
- **Environment**: none. Reuses the existing shared `@controlai-web/db` Prisma client in the simulator and existing env (`INSTANCE_TOKEN_KEY`, daemon, broker).
- **Dependencies**: none new.
- **Migration**: none. Pure runtime-resolution change; existing rows are read differently, not rewritten.
- **Backward-compatibility note**: sites whose simulation currently works because their `Device.parentDeviceKey` already matches the gateway-root shape will continue to work, because those same relationships are also expressed as edges in the `NodeConfig` graph. Sites with **no** `NodeConfig` row stop simulating (declined fallback) — acceptable because every canvas-created device flows through `nodeConfig.save`, which always writes a `NodeConfig`.
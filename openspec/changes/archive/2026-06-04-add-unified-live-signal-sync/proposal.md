# Change: Unify live-signal state across canvas, dashboard, devices, floor plan, and broker

## Why

Today live telemetry reaches the UI through **two divergent pipelines** that never agree:

- **canvas-store** (keyed by `canvasNodeId`): the canvas page mounts its *own* `useSiteInbound`
  EventSource and matches readings with `reading.sensorId === node.id`. This only works for
  **simulation** (where `sensorId` *is* the `canvasNodeId`); it **silently fails for real boards**,
  whose `sensorId` is `<realUuid>:<channel>`.
- **live-telemetry-store** (keyed by `deviceKey`): floor-plan nodes, the dashboard `device-signal`
  widget, and the live broker log mount `useSiteTelemetry`, which opens a *second* EventSource and
  resolves `sensorId → deviceKey` correctly for both sim and board sources.

Consequences:

1. Each surface only updates when **its own** provider hook happens to be mounted on the current
   tab, so cross-tab consistency is accidental — switch tabs and indicators go blank until that
   page's provider remounts.
2. Two EventSource connections per site when surfaces co-mount (wasteful, racy).
3. Canvas device/broker nodes do not reflect **real-board** data at all.
4. There is no shared definition of "live" — floor plan uses a 30 s freshness window, canvas uses a
   `status` enum, the broker log shows a raw ring. The same incoming reading looks different (or
   absent) on each surface.
5. `stream.token` / `useSiteStream` is **dead code** (no consumers) yet still ships.

Additionally, the **simulation start/stop control lives only on the canvas tab**
(`components/canvas/simulation-toggle.tsx`, sourced from `canvas-store.nodeDevices`), so an operator
on the Dashboard, Devices, Floor Plans, or TSDB tab cannot start/stop simulation without navigating
back to the canvas.

## What Changes

- **BREAKING (internal):** Consolidate to a **single live-telemetry pipeline**. Mount exactly one
  `useSiteTelemetry` subscription per site in the shared site **layout**, feeding the single
  `live-telemetry-store` (keyed by `deviceKey`). Remove the canvas page's ad-hoc `useSiteInbound`
  subscription and its `sensorId === node.id` matcher.
- Make **canvas device nodes, the canvas broker node, and gateway nodes** read live state from the
  shared `live-telemetry-store` via `useLiveTelemetry(deviceKey)` (resolving `canvasNodeId → deviceKey`
  through the existing `canvas-store.getDeviceByCanvasNodeId`). Real-board data now lights up the
  canvas through the shared resolver.
- The **canvas broker node** shows **aggregate** incoming-signal activity (freshness / throughput)
  derived from the live store, consistent with device nodes.
- Adopt a **single, consistent live-state indicator contract** across all four surfaces:
  green = fresh (reading within a shared 30 s window), gray = stale, latest value, and a mini
  sparkline of the recent series — reusing the existing `StatusDot` + `SeriesSparkline`.
- Extend the unified live state to **all live-capable dashboard widgets** (`device-signal`,
  `status-board`, plus a live freshness indicator on `msg-rate-chart` / `last-n-messages`).
- Retire the dead `stream.token` procedure and `useSiteStream` hook, and remove the now-unused
  telemetry fields/paths in `canvas-store`.
- **Hoist the simulation toggle into the shared site header** (right side of the title row in the
  site `layout.tsx`), available on every tab. Re-derive its aggregate from `trpc.device.list`
  (server source of truth) instead of `canvas-store.nodeDevices`, preserving the existing
  site-wide `setSiteGroupSimulation` behavior.
- Cover **both simulation and real-board** sources identically via the shared `resolveDeviceKey`.

## Impact

- Affected specs:
  - `live-telemetry-views` (ADDED requirements — unified single-source pipeline, canvas + broker
    node live integration, consistent indicator contract, dashboard coverage)
  - `live-simulation-control` (ADDED capability — global simulation control in the site header)
- Affected code (controlai-web):
  - `apps/web/app/(app)/orgs/[orgId]/projects/[projectId]/sites/[siteId]/layout.tsx` (mount global
    provider + header toggle)
  - `apps/web/hooks/use-site-telemetry.ts`, `apps/web/hooks/use-live-telemetry.ts`,
    `apps/web/stores/live-telemetry-store.ts`
  - `apps/web/components/canvas/canvas.tsx`, `apps/web/components/canvas/nodes/device-node.tsx`,
    `broker-node.tsx`, `gateway-node.tsx`, `node-sparkline.tsx`, `status-dot.tsx`
  - `apps/web/stores/canvas-store.ts` (remove telemetry fields / `updateNodeTelemetry`)
  - `apps/web/components/canvas/simulation-toggle.tsx` (re-source aggregate; relocate)
  - `apps/web/components/dashboard/widgets/*` (status-board, msg-rate-chart, last-n-messages)
  - Removal: `apps/web/hooks/use-site-stream.ts`, `packages/api/src/routers/stream.ts` `token`
    procedure (verify no other consumers first)
- No DB schema changes. No daemon changes.

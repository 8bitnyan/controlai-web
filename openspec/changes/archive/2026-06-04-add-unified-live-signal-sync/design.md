## Context

`controlai-web` renders live IoT telemetry on five surfaces: the **canvas** node graph, the
**dashboard** widgets, the **devices** tree, the **floor-plan** placement editor, and the **live
broker** log. The underlying transport is Server-Sent Events (SSE) carrying
`SiteGroupInboundEvent { source: 'sim' | 'board', readings: [{ sensorId, value, ts }] }`.

Two stores evolved independently:

- `stores/canvas-store.ts` — graph + per-node telemetry (`status`, `msgPerSec`, `telemetry[]`),
  keyed by `canvasNodeId`. Written by `canvas.tsx`'s own `useSiteInbound` handler using a naive
  `reading.sensorId === node.id` match (sim-only).
- `stores/live-telemetry-store.ts` — `Map<deviceKey, LiveSignal>` + raw ring. Written by
  `hooks/use-site-telemetry.ts` via the shared `resolveDeviceKey(sensorId, source, maps)`:
  - `sim`  → `sensorId` is the `canvasNodeId` → `canvasNodeToDeviceKey`
  - `board`→ `sensorId` is `<realUuid>:<channel>` → `realUuidToDeviceKey`

`hooks/use-site-stream.ts` + `stream.token` are legacy and currently have **no consumers**.

## Goals / Non-Goals

- Goals:
  - One SSE subscription per site, one telemetry store as the single source of truth.
  - Every surface reflects the same incoming reading within the same freshness semantics.
  - Real-board data lights up the canvas (parity with floor plan).
  - Simulation start/stop reachable from every tab.
- Non-Goals:
  - Changing the SSE transport, the daemon, or the TSDB query path.
  - Per-site configurable freshness windows (kept a shared constant for now).
  - Historical (TSDB `range`) and redis `recent` data semantics — only their *liveness indicator*
    is unified, not their data source.

## Decisions

### Decision 1: Single provider in the shared site layout
Mount one `useSiteTelemetry({ orgId, siteId })` in a client wrapper rendered by
`sites/[siteId]/layout.tsx`. Because the layout wraps every tab, the subscription persists across
tab navigation and the store stays warm. All surfaces become **pure consumers** of
`live-telemetry-store` (no surface opens its own EventSource).

- Alternatives considered: per-page providers (status quo — causes blank-on-tab-switch and duplicate
  connections); React Context fan-out (unnecessary — zustand store is already global).

### Decision 2: Canvas consumes the shared store by deviceKey
`canvas.tsx` stops calling `updateNodeTelemetry`. Canvas nodes resolve their `deviceKey` via the
existing `canvas-store.getDeviceByCanvasNodeId(id)` and subscribe with `useLiveTelemetry(deviceKey)`.
`device-node.tsx`'s `StatusDot` + `NodeSparkline` are driven by `{ isFresh, latest, series }`.
`canvas-store` keeps graph structure + device rows but **drops** `status` / `msgPerSec` /
`telemetry[]` and `updateNodeTelemetry`.

- Why not keep both stores fed from one feed: the user chose full unification; two stores keep two
  keying schemes and invite re-divergence. Single store removes the class of bug entirely.

### Decision 3: Broker node aggregate activity
The canvas broker node has no single `deviceKey`. Derive an **aggregate** liveness from the store:
"fresh" if any device routed through the site has a reading within the freshness window; throughput
= count of readings in the last window. Expose a small selector (e.g.
`useLiveTelemetryAggregate()`) over the store rather than per-device subscription.

### Decision 4: Shared indicator contract
A single module exports the freshness window (`LIVE_FRESHNESS_WINDOW_MS = 30_000`) and the
fresh/stale → color mapping. `StatusDot` gains a freshness-driven mode so canvas, floor plan, and
dashboard render identical semantics. `SeriesSparkline` (deviceKey series) is the shared sparkline;
canvas `NodeSparkline` is refactored to wrap it off the live store instead of `canvas-store`.

### Decision 5: Global simulation control
Extract the toggle's logic into a header-mounted client component. It derives the
`allDesired / allNotDesired / mixed` aggregate from `trpc.device.list({ orgId, siteGroupId })`
(server truth) rather than `canvas-store.nodeDevices`, so it works on tabs where the canvas store is
empty. The mutation (`device.setSiteGroupSimulation`) and optimistic invalidation are unchanged.
Placed on the right of the title row in `layout.tsx`.

### Decision 6: Retire dead code
Delete `hooks/use-site-stream.ts` and the `stream.token` procedure **after** grep-confirming zero
consumers (current evidence: none). `stream.siteGroupToken` (used by the unified provider) stays.

## Risks / Trade-offs

- **Regression risk on canvas liveness** → mitigate with unit tests for `resolveDeviceKey` coverage
  on sim + board, and a canvas-node test asserting it reads the live store.
- **Single EventSource is a single point of failure** → the provider already has exponential-backoff
  reconnect in `useSiteInbound`; surfaces simply show "stale" during a drop.
- **Removing canvas-store telemetry fields** may touch tests/snapshots → update them in the same
  change.
- **Broker aggregate semantics** are new; keep them simple (any-fresh + windowed count) to avoid
  scope creep.

## Migration Plan

Phased within one change (no runtime migration; pure frontend refactor):
1. Shared constants + provider in layout; store remains source of truth.
2. Repoint canvas (device/broker/gateway nodes + remove canvas.tsx feed + canvas-store telemetry).
3. Dashboard widget coverage.
4. Header simulation toggle re-source + relocate.
5. Delete dead `stream.token` / `useSiteStream`.
Each phase is independently green (typecheck + tests) before the next.

## Open Questions

- Does any non-web client consume `stream.token`? (Assumed no; confirm before deletion in Phase 5.)
- Should the broker-node throughput show a number or just a pulse? (Default: subtle pulse + tooltip
  count; revisit if noisy.)

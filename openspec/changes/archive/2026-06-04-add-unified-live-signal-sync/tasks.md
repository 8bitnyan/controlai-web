# Tasks: Unify live-signal state + global simulation control

## 1. Shared liveness contract + global provider
- [x] 1.1 Create a shared liveness module exporting `LIVE_FRESHNESS_WINDOW_MS = 30_000` and a
      fresh/stale → color/status mapping helper; refactor `live-telemetry-store.ts` and
      `use-live-telemetry.ts` to consume this constant (replace the local `FRESHNESS_WINDOW_MS`).
- [x] 1.2 Add a `LiveTelemetryProvider` client component that calls `useSiteTelemetry({ orgId, siteId })`
      exactly once and renders nothing (or a thin connection-status context). Ensure it depends on
      `device.list` for resolver maps (already in `use-site-telemetry.ts`).
- [x] 1.3 Mount `LiveTelemetryProvider` in `sites/[siteId]/layout.tsx` (client wrapper inside the
      server layout) so one subscription serves all tabs.
- [x] 1.4 Add a store selector/hook `useLiveTelemetryAggregate()` returning `{ anyFresh, windowCount }`
      over all `deviceKey`s for broker-node aggregate activity.

## 2. Unit tests — resolver + store + liveness
- [x] 2.1 Extend `use-site-telemetry` tests: `resolveDeviceKey` for `sim` (sensorId==canvasNodeId)
      and `board` (`<realUuid>:<channel>`) both map to the correct `deviceKey`.
- [x] 2.2 Test `useLiveTelemetryAggregate`: `anyFresh` true when ≥1 signal within window, false when
      all stale; `windowCount` counts readings in the window.
- [x] 2.3 Test the shared liveness helper: fresh/stale boundary at exactly the window edge.

## 3. Canvas → shared store
- [x] 3.1 Remove the canvas page's own `useSiteInbound` telemetry handler and `updateNodeTelemetry`/
      `updateNodeLastMessage` calls from `canvas.tsx` (keep graph load/save logic). Connection status
      now comes from the shared provider.
- [x] 3.2 `device-node.tsx`: resolve `deviceKey` via `canvas-store.getDeviceByCanvasNodeId(id)` and
      subscribe with `useLiveTelemetry(deviceKey)`; drive `StatusDot` + sparkline from
      `{ isFresh, latest, series }`. Remove reliance on `data.status` / `data.msgPerSec` for liveness.
- [x] 3.3 `gateway-node.tsx`: same live-store integration for its bound device(s).
- [x] 3.4 `broker-node.tsx`: consume `useLiveTelemetryAggregate()` to show active/idle aggregate
      indicator.
- [x] 3.5 Refactor `node-sparkline.tsx` to render from the live store (via `useLiveTelemetry`) or
      replace its usage with `series-sparkline.tsx`; remove `canvas-store` telemetry read.
- [x] 3.6 `status-dot.tsx`: add freshness-driven mode using the shared mapping so canvas/floorplan/
      dashboard render identical semantics.
- [x] 3.7 `canvas-store.ts`: remove `status`, `msgPerSec`, `telemetry[]` node fields,
      `updateNodeTelemetry`, and any now-dead helpers; update types and the simulation aggregate
      selector if it referenced removed fields.

## 4. Dashboard coverage
- [x] 4.1 Confirm `device-signal.tsx` already uses `useLiveTelemetry` (it does) and the shared
      window; adjust only if it defined its own threshold.
- [x] 4.2 `status-board.tsx`: render per-device live/stale from the shared store with the shared
      contract.
- [x] 4.3 `msg-rate-chart.tsx` and `last-n-messages.tsx`: add a shared freshness indicator without
      changing their historical/redis data sources.

## 5. Global simulation toggle in header
- [x] 5.1 Refactor `simulation-toggle.tsx` to derive the aggregate from
      `trpc.device.list({ orgId, siteGroupId })` instead of `canvas-store.nodeDevices`; keep the
      `device.setSiteGroupSimulation` mutation + optimistic invalidation.
- [x] 5.2 Add a client header-control wrapper and mount it on the right of the title row in
      `sites/[siteId]/layout.tsx` (passing `orgId`, `siteGroupId`).
- [x] 5.3 Remove the toggle from the canvas toolbar (or leave a thin re-export) so there is one
      authoritative control.

## 6. Retire dead code
- [x] 6.1 Grep-confirm zero consumers of `stream.token` / `useSiteStream` (web + any client). If
      confirmed, delete `hooks/use-site-stream.ts` and the `stream.token` procedure in
      `packages/api/src/routers/stream.ts`; keep `siteGroupToken`.
- [x] 6.2 Remove now-unused types/exports left behind (`TelemetryMessage` usage if orphaned).

## 7. Verification
- [x] 7.1 `pnpm typecheck` (or workspace tsc) clean on changed packages.
- [x] 7.2 `pnpm lint` clean on changed files.
- [x] 7.3 `pnpm test` passes; update affected unit tests/snapshots (canvas nodes, simulation-toggle,
      stores).
- [x] 7.4 Manual: with simulation running, open each tab and confirm the SAME device shows a
      consistent live indicator on canvas, dashboard, floor plan, and broker log; switch tabs and
      confirm no blank-out and a single EventSource (devtools Network).
- [x] 7.5 Manual: real-board data lights up the canvas node (not just floor plan).
- [x] 7.6 Manual: start/stop simulation from the header on a non-canvas tab and confirm site-wide
      effect.
- [x] 7.7 `openspec validate add-unified-live-signal-sync --strict` passes.

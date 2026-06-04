# Tasks: Live Telemetry Fan-Out + TSDB History Viewer

## Phase 1 — Live fan-out

### 1. Shared live-telemetry store + provider
- [x] 1.1 Create `apps/web/stores/live-telemetry-store.ts` (zustand): `Map<deviceKey, { latest: SignalValue; series: SignalValue[]; lastTs: number; unit?: string }>` + a raw rolling message ring (cap ~500) of `SiteGroupInboundEvent`. Include `ingestReading(deviceKey, value)`, `ingestRaw(event)`, selectors `getLatest(deviceKey)`, `getSeries(deviceKey)`, `getRawLog()`.
- [x] 1.2 Create `apps/web/hooks/use-site-telemetry.ts`: opens ONE `useSiteInbound({ orgId, siteId })`; builds `canvasNodeId→deviceKey` and `realUuid→deviceKey` maps from `trpc.device.list`; on each message, pushes raw event to the ring and resolves each reading's `sensorId` to a `deviceKey` (sim: canvasNodeId; board: `hwid` from `hwid:channel`) before `ingestReading`.
- [x] 1.3 Create selector hook `useLiveTelemetry(deviceKey)` returning `{ latest, series, lastTs, isFresh }` with a freshness window; throttle re-renders to ~5 Hz and cap series (last 60 within 30s).
- [x] 1.4 Unit-test the resolver (sim canvasNodeId match, board hwid match, unresolved reading dropped from per-device but kept in raw ring, series cap/throttle).

### 2. Broker-log live feed
- [x] 2.1 Add `apps/web/components/brokers/live-broker-log.tsx`: reads the raw ring via `useSiteTelemetry`, renders newest-first rows (`ts · msgType · clientId · sensorId=value …`), each expandable to raw topic + decoded payload (reuse `PayloadViewer`); device/hwid filter.
- [x] 2.2 Mount the live feed on the incoming page alongside the existing static `IncomingDevicesTable` (table + its actions unchanged).
- [x] 2.3 Component test: simulated NDATA produces a top row; expand shows raw payload; filter narrows feed; static table still renders.

### 3. Floor-plan live values (keying fix)
- [x] 3.1 Switch `apps/web/components/floor-plans/floor-plan-device-node.tsx` to read `useLiveTelemetry(deviceKey)` (value+unit, sparkline, freshness dot) instead of the canvas-store-by-canvasNodeId path.
- [x] 3.2 Mount `useSiteTelemetry` in `floor-plan-editor.tsx` (remove/replace its current `updateNodeTelemetry`-by-sensorId wiring).
- [x] 3.3 Test: a placed device receiving readings shows live value + sparkline; stale device shows offline indicator.

### 4. Dashboard — existing widgets + new device-signal widget
- [x] 4.1 Audit `sensor-io-stream`, `last-n-messages`, `msg-rate-chart` against the live site stream; fix any so they reflect simulator traffic.
- [x] 4.2 Create `apps/web/components/dashboard/widgets/device-signal.tsx`: props `widget.bindingV2 = { deviceKey, metric }`; renders live value+unit, sparkline, freshness via `useLiveTelemetry`.
- [x] 4.3 Register `device-signal` in the `WidgetContent` switch in `dashboard-grid.tsx` and in the add-widget palette; ensure `bindingV2` persists in `Dashboard.layout` (no schema change).
- [x] 4.4 Test: add/bind/save/reload a device-signal widget; live value updates.

### 5. Phase 1 verification
- [x] 5.1 `lsp_diagnostics` clean on all changed/new web files; `pnpm --filter @controlai-web/web typecheck` (or build) passes.
- [ ] 5.2 Manual: with the simulator publishing for site `cmpthcav…`, confirm live values on the floor plan, live frames in the broker log, and a live dashboard widget simultaneously — only one EventSource opened.

## Phase 2 — TSDB history viewer

### 6. Harden `telemetry.range`
- [x] 6.1 Update `packages/api/src/routers/telemetry.ts` `range` to return a typed discriminator, e.g. `{ available: boolean; reason?: 'unprovisioned'|'endpoint-missing'|'error'; rows: Reading[] }`, distinguishing daemon 404 (endpoint-missing) from success-with-no-rows and from missing `controlaiTenantId` (unprovisioned). Do NOT swallow all errors to `[]`.
- [x] 6.2 Define the `Reading` row type the viewer codes to (`{ deviceKey?: string; sensorId?: string; value: number; ts: string }`) and adapt the daemon response shape to it.
- [x] 6.3 Test the resolver branches with a mocked daemon client (404 → endpoint-missing; empty array → available+0 rows; no tenant → unprovisioned).

### 7. TSDB viewer tab + page
- [x] 7.1 Add `{ label: 'TSDB', suffix: '/tsdb' }` to the `TABS` array in `apps/web/app/(app)/orgs/[orgId]/projects/[projectId]/sites/[siteId]/layout.tsx`.
- [x] 7.2 Create `…/sites/[siteId]/tsdb/page.tsx`: device multi-select (from `device.list`), time-range presets (1h/6h/24h/7d bounded by retention), run-query button calling `trpc.telemetry.range`.
- [x] 7.3 Render results as a readings table + a line chart (reuse the project's chart lib used by dashboard widgets).
- [x] 7.4 Render the three explicit states: data, "no data in range", and "history unavailable (daemon query endpoint not yet available)".
- [x] 7.5 Component test covering the three states via mocked `telemetry.range`.

### 8. Phase 2 verification
- [x] 8.1 `lsp_diagnostics` clean; web typecheck/build passes; api tests for `telemetry.range` pass.
- [ ] 8.2 Manual: open the TSDB tab — confirm it renders the "history unavailable" state today (daemon endpoint 404) and the device/range controls work; document the daemon `tsdb/query` contract for the daemon team.

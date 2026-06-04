## Context

The real-time pipeline already works for the canvas:

```
simulator :4001  ── SSE /sitegroups/:id/inbound ──▶  useSiteInbound hook
   emits siteGroupInbound { clientId, ts, readings:[{sensorId,value,ts}], source }
        │                                                   │
   (real broker path: mqtt-bridge :4002 ── SSE /sites/:id/stream ──▶ same hook)
        ▼
   canvas.tsx onMessage → updateNodeTelemetry(sensorId, ...) → canvas-store.nodeDevices[canvasNodeId].telemetry[]
        ▼
   canvas node renders status dot + NodeSparkline
```

Reading identity:
- **Simulator** sets `reading.sensorId = sensor.id = the sensor's `canvasNodeId``.
- **Real board** sets `reading.sensorId = `${hwid}:${channel}`` and is matched back to a device via `Device.realUuid` / `Device.canvasNodeId`.

Surfaces other than canvas bind to devices by **`deviceKey`** (floor-plan placements, dashboard `bindingV2.deviceKey`) or by **`hwid`/topic** (broker log). The core problem is that telemetry is currently stored only on the canvas store keyed by `canvasNodeId`, so non-canvas surfaces cannot read it.

## Goals / Non-Goals

- **Goals:** one subscription per site; consistent live readings on broker-log, floor-plan, and dashboard; a per-device live widget; a TSDB viewer tab wired to the daemon; no regressions to the working canvas live view.
- **Non-Goals:** persisting readings in the web DB; implementing the daemon's tsdb query endpoint; per-canvas-node TSDB provisioning on org migration (future); changing the wire protocol or simulator emit format.

## Decisions

### Decision 1: Shared live-telemetry store keyed by `deviceKey`
Add `apps/web/stores/live-telemetry-store.ts` (zustand) holding `Map<deviceKey, { latest: SignalValue; series: SignalValue[]; lastTs: number }>` plus a raw rolling message log `RingBuffer<SiteGroupInboundEvent>` (cap ~500) for the broker-log feed.

A single provider hook `useSiteTelemetry({ orgId, siteId })` opens **one** `useSiteInbound` subscription per mounted site and, for each reading, resolves `sensorId → deviceKey`:
- build a `Map<canvasNodeId, deviceKey>` and `Map<realUuid, deviceKey>` from `trpc.device.list`;
- sim readings: `deviceKey = canvasNodeToDeviceKey.get(reading.sensorId)`;
- board readings: parse `hwid` from `sensorId` (`hwid:channel`), `deviceKey = realUuidToDeviceKey.get(hwid)`.

Surfaces select by `deviceKey`: `useLiveTelemetry(deviceKey)`. The broker-log feed reads the raw message ring.

- **Alternatives considered:** (a) extend canvas-store — rejected, it is canvas-scoped and keyed by canvasNodeId; (b) per-surface subscriptions — rejected, N EventSources per site and duplicate token minting. One shared store is simplest and cheapest.
- **Canvas compatibility:** canvas keeps its existing path; optionally it can later read the shared store, but this change does not modify canvas behavior.

### Decision 2: Broker-log live feed
Add a `LiveBrokerLog` pane to the incoming page that reads the raw message ring from the shared store and renders newest-first rows: `ts · msgType · clientId · sensorId=value, …`, each expandable to the raw topic + CBOR-decoded payload (reuse the existing `PayloadViewer`). A device/hwid filter narrows the feed. The existing static incoming-devices table is unchanged (still query-backed); the live pane sits alongside it.

### Decision 3: Floor-plan keying fix
`floor-plan-device-node.tsx` already renders `latestValue` + `NodeSparkline` + status dot, reading `nodeDevices.get(deviceKey)?.telemetry`. Switch it (and `floor-plan-editor.tsx`'s subscription) to the shared `useLiveTelemetry(deviceKey)` store so values appear. No new UI; only the data source/keying changes.

### Decision 4: Dashboard — both fixes + new widget
- Audit existing widgets (`sensor-io-stream`, `last-n-messages`, `msg-rate-chart`) so they reflect live sim traffic (they subscribe to the same site stream / `telemetry.recent`).
- Add widget type `device-signal`: config `bindingV2 = { deviceKey, metric }`; renders live value + unit, rolling sparkline, freshness dot via `useLiveTelemetry(deviceKey)`. Register in the `WidgetContent` switch and the widget palette; persists in `Dashboard.layout` JSON (no schema change).

### Decision 5: TSDB viewer tab (daemon-backed)
- New tab `{ label: 'TSDB', suffix: '/tsdb' }` in the site layout `TABS` array + route `…/sites/[siteId]/tsdb/page.tsx`.
- UI: device multi-select (from `device.list`), time-range picker (presets: 1h/6h/24h/7d, bounded by tenant retention), readings table + line chart.
- Data: `trpc.telemetry.range({ orgId, siteId, start, end, topic? })` → daemon `POST /v1/tenants/{tenantId}/tsdb/query`.
- **Empty/unavailable state:** because the daemon endpoint currently 404s, the viewer MUST render an explicit "history unavailable (daemon query endpoint not yet available)" state rather than a silent empty table, distinguishing "no data in range" from "endpoint missing". Harden `telemetry.range` to surface a typed `available: boolean` discriminator instead of swallowing all errors to `[]`.

## Risks / Trade-offs

- **Daemon dependency (Phase 2):** viewer ships but shows real history only once the daemon implements `tsdb/query`. Mitigation: explicit unavailable state + the response contract documented here so the daemon team can match it.
- **Render storm:** high-rate readings can thrash React. Mitigation: throttle store-driven re-renders (~5 Hz, matching the existing `sensor-io-stream` throttle) and cap series length (last 60 within 30s, matching canvas).
- **sensorId→deviceKey resolution gaps:** a reading whose `sensorId` maps to no device is dropped from per-device views but still shown in the raw broker-log feed (so nothing is silently lost).

## Migration Plan

No data migration. Phase 1 is additive UI + a new store. Phase 2 adds a route/tab and hardens one tRPC query. Roll out Phase 1, verify live on all three surfaces against the running simulator, then Phase 2.

## Open Questions

- Exact daemon `tsdb/query` response row shape (defer to daemon team; viewer codes to `{ deviceKey|sensorId, value, ts }` and adapts).
- Whether the dashboard `device-signal` widget should support multiple series per widget (start single-device; revisit).

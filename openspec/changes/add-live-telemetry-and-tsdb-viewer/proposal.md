---
plan_status: approved
last_updated: 2026-06-03T22:58:49.174Z
---
# Change: Live Telemetry Fan-Out + TSDB History Viewer

## Why

Simulated (and real-board) device signals now flow into the **canvas** live view, but the same telemetry stream is invisible on every other surface that represents the same devices:

- the **broker log** (incoming-devices) is a static table — live NDATA/NBIRTH frames never appear;
- **floor-plan placed devices** already have value/sparkline UI built, but stay blank because telemetry is stored keyed by `canvasNodeId` while floor-plan nodes read by `deviceKey` (key mismatch);
- **dashboard widgets** are not bound to a specific device's live signal, and existing widgets do not reliably reflect the simulator traffic;
- there is **no way to view historical readings** — readings are never persisted in the web app (Redis is a rolling ~1000-message buffer and is not running locally; the daemon hosts a per-tenant TimescaleDB with 7d retention but exposes no query API yet).

Operators expect a signal to appear consistently across all views of that device, plus a place to inspect stored history. This change fans the existing live stream out to all surfaces and adds a TSDB viewer tab backed by the daemon's per-tenant time-series store.

## What Changes

**Phase 1 — Live fan-out (reuses the existing `useSiteInbound` SSE pipeline):**
- Introduce a single shared **live-telemetry store + subscription** for a site, keyed by `deviceKey`, that resolves incoming readings (`sensorId` = `canvasNodeId` for sim, `hwid:channel` for boards) to the owning device. All surfaces read from it.
- **Broker log:** add a live message feed pane showing NDATA/NBIRTH frames in real time (decoded `sensorId=value` lines with an expandable raw topic/payload view), filterable by device.
- **Floor plan:** fix the keying so placed device nodes display live current value + unit, rolling sparkline, and a freshness status dot.
- **Dashboard:** (a) ensure existing widgets (`sensor-io-stream`, `last-n-messages`, `msg-rate-chart`) reflect the live sim traffic; (b) add a new **per-device live-signal widget** (bind by `deviceKey`) rendering value + sparkline + freshness.

**Phase 2 — TSDB history viewer:**
- Add a **TSDB / DB-viewer tab** to the site nav that queries the daemon's per-tenant TimescaleDB via `telemetry.range`, with device + time-range filters, a readings table, and a chart.
- Harden `telemetry.range` to the daemon's documented contract and render a clear empty/unavailable state when the daemon query endpoint is absent (it currently returns 404 — see Impact).
- **BREAKING:** none.

## Impact

- **Affected specs (new capabilities):** `live-telemetry-views`, `tsdb-history-viewer`.
- **Affected code:**
  - Web: `apps/web/hooks/use-site-inbound.ts` (reuse), a new shared telemetry store/provider, `components/brokers/incoming-devices-table.tsx` + incoming page, `components/floor-plans/floor-plan-device-node.tsx` + `floor-plan-editor.tsx`, `components/dashboard/dashboard-grid.tsx` + a new widget, `app/(app)/.../sites/[siteId]/layout.tsx` (new tab) + new `tsdb/page.tsx`.
  - API: `packages/api/src/routers/telemetry.ts` (`range` hardening).
- **External dependency (out of repo):** the daemon's `POST /v1/tenants/{tenantId}/tsdb/query` endpoint is **not yet implemented** (returns 404). Phase 2 web work delivers the tab, query wiring, and graceful empty state; live historical data is contingent on the daemon shipping that endpoint. The per-tenant TimescaleDB (7d retention) already exists daemon-side.
- **Future (non-goal here):** per-canvas-node TSDB configuration applied during project/org migration; reading persistence inside the web app.
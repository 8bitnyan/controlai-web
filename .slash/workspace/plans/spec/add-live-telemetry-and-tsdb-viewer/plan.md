---
name: "Live Telemetry Fan-Out + TSDB History Viewer"
overview: "Implement OpenSpec change add-live-telemetry-and-tsdb-viewer in two phases. Phase 1 adds a shared zustand live-telemetry store keyed by deviceKey plus a single useSiteTelemetry provider that reuses the existing useSiteInbound SSE pipeline and resolves sensorId→deviceKey, fanning live readings out to the broker log, floor plan, and dashboard (incl. a new device-signal widget). Phase 2 hardens packages/api telemetry.range to a typed {available,reason,rows} discriminator and adds a TSDB viewer tab/page (ECharts line chart + readings table) with explicit data / no-data / history-unavailable states. No wire-protocol, schema, or canvas-behavior changes."
created: "2026-06-04T00:00:00.000Z"
last_updated: "2026-06-04T00:12:00.000Z"
isProject: false
type: "spec"
change_id: "add-live-telemetry-and-tsdb-viewer"
plan_status: "in_progress"
trigger: "Implement approved OpenSpec change add-live-telemetry-and-tsdb-viewer (Phase 1 live fan-out + Phase 2 TSDB viewer) grounded in the real codebase, with a coder fanout that minimizes file collisions."
todos:
  - id: task-1-1-store
    content: "Create live-telemetry-store.ts (zustand) keyed by deviceKey with series cap + raw ring + ingest/selectors"
    status: pending
  - id: task-1-2-provider
    content: "Create use-site-telemetry.ts provider: one useSiteInbound sub, build canvasNodeId/realUuid→deviceKey maps from device.list, resolve + ingest"
    status: pending
  - id: task-1-3-selector
    content: "Create useLiveTelemetry(deviceKey) selector hook with freshness window + ~5Hz throttle + series cap"
    status: pending
  - id: task-1-4-resolver-test
    content: "Unit-test the sensorId→deviceKey resolver + store (sim match, board hwid match, unresolved dropped-but-kept-in-ring, cap/throttle)"
    status: pending
  - id: task-2-1-live-broker-log
    content: "Add components/brokers/live-broker-log.tsx reading the raw ring, newest-first rows, expandable PayloadViewer, device/hwid filter"
    status: pending
  - id: task-2-2-mount-incoming
    content: "Mount the live feed on the incoming page alongside the unchanged static IncomingDevicesTable"
    status: pending
  - id: task-2-3-broker-test
    content: "Component test: simulated NDATA → top row; expand shows raw payload; filter narrows; static table still renders"
    status: pending
  - id: task-3-1-fp-node
    content: "Switch floor-plan-device-node.tsx to read useLiveTelemetry(deviceKey) (value+unit, sparkline-from-series, freshness dot)"
    status: pending
  - id: task-3-2-fp-editor
    content: "Mount useSiteTelemetry in floor-plan-editor.tsx; remove its updateNodeTelemetry-by-sensorId wiring"
    status: pending
  - id: task-3-3-fp-test
    content: "Test: placed device receiving readings shows live value + sparkline; stale device shows offline indicator"
    status: pending
  - id: task-4-1-audit-widgets
    content: "Audit sensor-io-stream/last-n-messages/msg-rate-chart vs live site stream; fix any not reflecting simulator traffic"
    status: pending
  - id: task-4-2-device-signal
    content: "Create dashboard/widgets/device-signal.tsx (bindingV2={deviceKey,metric}) rendering live value+unit, sparkline, freshness via useLiveTelemetry"
    status: pending
  - id: task-4-3-register-widget
    content: "Register device-signal in dashboard-grid WidgetContent switch + add-widget-dialog palette; bindingV2 persists in Dashboard.layout"
    status: pending
  - id: task-4-4-dashboard-test
    content: "Test: add/bind/save/reload a device-signal widget; live value updates"
    status: pending
  - id: task-5-1-phase1-diagnostics
    content: "lsp_diagnostics clean on changed/new web files; pnpm --filter web typecheck passes"
    status: pending
  - id: task-5-2-phase1-manual
    content: "Manual: simulator publishing → live values on floor plan + broker log + dashboard widget simultaneously; only one EventSource"
    status: pending
  - id: task-6-1-range-discriminator
    content: "Harden telemetry.range to typed {available,reason?,rows} distinguishing 404 endpoint-missing / success-empty / unprovisioned; stop swallowing to []"
    status: pending
  - id: task-6-2-reading-type
    content: "Define Reading row type ({deviceKey?,sensorId?,value,ts}) and adapt daemon response shape to it"
    status: pending
  - id: task-6-3-range-test
    content: "API test the range branches with mocked daemon client (404→endpoint-missing; []→available+0 rows; no tenant→unprovisioned)"
    status: pending
  - id: task-7-1-tabs
    content: "Add { label:'TSDB', suffix:'/tsdb' } to the TABS array in the site layout.tsx"
    status: pending
  - id: task-7-2-tsdb-page
    content: "Create sites/[siteId]/tsdb/page.tsx server shell + client viewer: device multi-select, time-range presets, run-query → telemetry.range"
    status: pending
  - id: task-7-3-table-chart
    content: "Render results as a readings table + ECharts line chart (reuse echarts-for-react used by dashboard widgets)"
    status: pending
  - id: task-7-4-three-states
    content: "Render the three explicit states: data, 'no data in range', and 'history unavailable (daemon endpoint not yet available)'"
    status: pending
  - id: task-7-5-tsdb-test
    content: "Component test covering the three states via mocked telemetry.range"
    status: pending
  - id: task-8-1-phase2-diagnostics
    content: "lsp_diagnostics clean; web typecheck/build passes; api tests for telemetry.range pass"
    status: pending
  - id: task-8-2-phase2-manual
    content: "Manual: TSDB tab renders 'history unavailable' today (daemon 404); controls work; document tsdb/query contract for daemon team"
    status: pending
---

# Plan: Live Telemetry Fan-Out + TSDB History Viewer

## Background & Research

All paths absolute under `/Users/8bitnyan/Documents/ThinkTank/controlai-web`. No research subagent files were written; all evidence below is from direct codebase exploration.

### The core bug being fixed (keying mismatch)
Telemetry is currently stored ONLY in the canvas store keyed by `canvasNodeId` (= `sensorId` for sim). Floor-plan nodes read by `deviceKey`, so values never appear. The fix is a NEW shared store keyed by `deviceKey`, populated by a provider that resolves `sensorId → deviceKey`.

- `apps/web/components/floor-plans/floor-plan-device-node.tsx` lines 30-40, 86 — reads by `deviceKey` but the store is written by `canvasNodeId`:
  ```tsx
  // line 31-32
  const telemetry =
    useCanvasStore((s) => s.nodeDevices.get(deviceKey)?.telemetry) ?? EMPTY_TELEMETRY;
  // line 86 — passes deviceKey into a prop literally named canvasNodeId
  <NodeSparkline canvasNodeId={deviceKey} />
  ```
- `apps/web/components/floor-plans/floor-plan-editor.tsx` lines 204-220 — writes telemetry by `sensorId`/`canvasNodeId` (the source of the mismatch):
  ```tsx
  const updateNodeTelemetry = useCanvasStore((s) => s.updateNodeTelemetry);
  useSiteInbound({
    orgId, siteGroupId: siteId, enabled: true,
    onMessage: (msg) => {
      // for each reading: updateNodeTelemetry(reading.sensorId, 'ok', 0, { ts, value })
    },
  });
  ```

### SSE pipeline — reuse, do NOT modify
- `apps/web/hooks/use-site-inbound.ts` lines 1-63 (full). Signature + event union to code against:
  ```ts
  export type SiteInboundEvent =
    | (SseBrokerMessage & { siteGroupId: string; clientId?: string; source?: string; ts?: number;
        payloadSummary?: string; readings?: Array<{ sensorId: string; value: number; ts?: number }> })
    | SseIncomingDeviceUpsertedEvent
    | SiteGroupInboundEvent;

  export function isBrokerMessage(e): e is SseBrokerMessage & { siteGroupId: string }
  export function isIncomingDeviceUpsertedEvent(e): e is SseIncomingDeviceUpsertedEvent

  export function useSiteInbound({ orgId, siteGroupId, enabled = true, onMessage, onStatusChange }: {
    orgId: string; siteGroupId: string; enabled?: boolean;
    onMessage?: (msg: SiteInboundEvent) => void;
    onStatusChange?: (s: 'disconnected'|'connecting'|'connected'|'error') => void }): void
  ```
  - Token minted via `trpc.stream.siteGroupToken.useMutation()`; opens ONE `EventSource`; exp-backoff reconnect (1s→30s). On message it normalizes `brokerMessage.poolId → siteGroupId` (line 46).
  - `SiteGroupInboundEvent` (from `@controlai-web/shared-types`, `packages/shared-types/src/telemetry.ts`): `{ siteGroupId, topic, msgType:'NBIRTH'|'NDATA'|'NDEATH'|string, clientId, ts, payloadSummary, readings?:[{sensorId,value,ts}], decoded?, source:'sim'|'board' }`.
  - **Existing call sites (6)** — the new provider must REPLACE the per-surface subs it owns, not add a 7th for the same surface: `components/canvas/canvas.tsx:192` (leave untouched), `components/floor-plans/floor-plan-editor.tsx:206` (replace), `app/(app)/.../brokers/[brokerId]/incoming/page.tsx:40` (keep its upsert-invalidate use; live feed is additive), `components/dashboard/widgets/sensor-io-stream.tsx:225`, `components/devices/device-tree.tsx:384`, `components/devices/live-broker-log.tsx:232`.

### Existing zustand conventions to mirror (no immer)
- `apps/web/stores/canvas-store.ts` — `create<State>((set, get) => ({...}))`; manual immutability; `Map` cloned via `new Map(...)`.
  - `export type SignalValue = { ts: number; value: number };` (line 55) — REUSE this exact type (import from canvas-store).
  - `updateNodeTelemetry` (lines 386-413) throttle/cap to copy: series filtered to `nowTs - entry.ts <= 30_000` then `.slice(-60)`.
- `apps/web/components/canvas/nodes/node-sparkline.tsx` lines 10-29 — current sparkline is COUPLED to canvas-store: `useCanvasStore((s) => s.nodeDevices.get(canvasNodeId)?.telemetry)`. For the shared store we need a series-driven variant (accept `series: SignalValue[]` as a prop) so floor-plan + device-signal don't read canvas-store. SVG math to reuse: normalize to `viewBox="0 0 120 24"`, `y = 24 - ((v-min)/range)*24`.
- Selector anti-pattern note (line 30 comment in floor-plan-device-node): NEVER inline `?? []` inside a zustand selector (new array each render → infinite loop). Use a module-level `EMPTY` constant.

### device.list (resolver source of truth)
- `packages/api/src/routers/device.ts` lines 8-29 — input uses `siteGroupId` (NOT `siteId`): `{ orgId: cuid, siteGroupId: cuid, registrationState?, deviceTypeId?, parentDeviceKey? }`. Returns raw Prisma `Device[]`.
- Prisma `Device` (packages/db/prisma/schema.prisma ~416-448): has `deviceKey` (id), `canvasNodeId`, `realUuid?`. **No `hwid` on Device** — `hwid` lives on `IncomingDevice`. So board resolution = parse `hwid` from `sensorId` (`hwid:channel`) and match against `Device.realUuid`. Build:
  - `canvasNodeToDeviceKey = Map<canvasNodeId, deviceKey>`
  - `realUuidToDeviceKey = Map<realUuid, deviceKey>` (skip null realUuid)
  - sim reading: `deviceKey = canvasNodeToDeviceKey.get(reading.sensorId)`
  - board reading: `deviceKey = realUuidToDeviceKey.get(reading.sensorId.split(':')[0])`

### Broker-log surfaces
- `apps/web/components/brokers/incoming-devices-table.tsx` — static, query-backed table; `PayloadViewer` (lines 61-130, props `{ value: unknown }`) decodes payload to `<pre>` with copy. REUSE PayloadViewer for the expandable raw view. Table stays UNCHANGED.
- `app/(app)/orgs/[orgId]/projects/[projectId]/sites/[siteId]/brokers/[brokerId]/incoming/page.tsx` lines 1-92 — mounts `IncomingDevicesTable` (68-81); already uses `useSiteInbound` (40-49) to invalidate the incoming list on upsert. The new live feed pane is ADDED alongside.
- **Reference implementation already exists**: `apps/web/components/devices/live-broker-log.tsx` (uses `useSiteInbound` at line 232). The task wants a `components/brokers/live-broker-log.tsx` reading the shared store's raw ring — the coder should reuse the rendering/expand/filter patterns from the existing devices/ component but source rows from `useSiteTelemetry().getRawLog()` instead of a local buffer. (Confirm whether to consolidate vs. duplicate — see Risk Areas.)

### Dashboard
- `apps/web/components/dashboard/dashboard-grid.tsx` lines 183-210 — `WidgetContent` switch over `widget.type`: `msg-rate-chart | status-board | last-n-messages | capacity-gauge | sensor-io-stream`. Widgets receive `orgId, siteGroupId, siteId, instanceId, instanceId` props. Add a `case 'device-signal':`.
- `apps/web/components/dashboard/add-widget-dialog.tsx` lines 15-41 — `WIDGET_META` palette array; add a `device-signal` entry.
- Widget telemetry today: `sensor-io-stream.tsx` (useSiteInbound + `useThrottledListAppender`, 200ms/5Hz, MAX_MESSAGES 100); `msg-rate-chart.tsx` (ECharts, 2Hz, backfills via `trpc.telemetry.range`); `last-n-messages.tsx` (`trpc.telemetry.recent`, 10s poll); `status-board.tsx` (reads canvas-store nodes); `capacity-gauge.tsx` (`trpc.instance.get`, 60s poll).
- **Chart lib = ECharts** via `echarts-for-react`: `import ReactECharts from 'echarts-for-react'` → `<ReactECharts option={option} style={{height:'100%',width:'100%'}} />` (msg-rate-chart.tsx:4, capacity-gauge.tsx:3). Use ECharts for the TSDB line chart. For the small device-signal sparkline, reuse the SVG series-sparkline (cheaper than ECharts per tile).
- `bindingV2` is not a Prisma column — it persists inside `Dashboard.layout` JSON (no schema change). device-signal config = `{ deviceKey, metric }`.

### telemetry.range — current (to harden), `packages/api/src/routers/telemetry.ts` lines 86-134
```ts
range: orgProcedure
  .input(z.object({ orgId: z.string().cuid(), siteId: z.string().cuid(),
    start: z.string().datetime(), end: z.string().datetime(), topic: z.string().optional() }))
  .query(async ({ ctx, input }) => {
    const broker = await ctx.prisma.broker.findFirst({ where: { siteId: input.siteId, site: { project: { orgId: ctx.orgId! } } } });
    if (!broker) throw new TRPCError({ code: 'FORBIDDEN' });
    if (!broker.controlaiTenantId) return { rows: [] };           // ← becomes available:false,reason:'unprovisioned'
    const instance = await resolveInstanceForOrg(ctx.orgId!, ctx.prisma);
    if (!instance) throw new TRPCError({ code: 'PRECONDITION_FAILED', message: 'Admin daemon not configured...' });
    try {
      const rows = await callDaemon<unknown[]>(instance, `/v1/tenants/${broker.controlaiTenantId}/tsdb/query`,
        { method: 'POST', body: JSON.stringify({ start: input.start, end: input.end, topic: input.topic }) });
      return { rows: rows ?? [] };                                  // ← becomes available:true, rows: Reading[]
    } catch { return { rows: [] }; }                                // ← becomes available:false,reason:'endpoint-missing'|'error'
  })
```
- **Backward-compat caution:** `msg-rate-chart.tsx` already consumes `trpc.telemetry.range` (reads `.rows`). The new shape MUST keep a `rows` array (typed `Reading[]`) and ADD `available`/`reason`; update msg-rate-chart's read if its row typing tightens.
- Daemon client: `packages/api/src/lib/daemon-client.ts` lines 23-70 — `callDaemon<T>(instance, path, options)`. Non-2xx throws `DaemonError(statusCode, body, url)` (line 48); 204/empty → `null as T`. In the `catch`, branch: `err instanceof DaemonError && err.statusCode === 404` → `reason:'endpoint-missing'`; otherwise `reason:'error'` (and log). **Coder must confirm the exact exported name + property (`statusCode` vs `status`) in daemon-client.ts before referencing it.**

### Site layout TABS — `app/(app)/orgs/[orgId]/projects/[projectId]/sites/[siteId]/layout.tsx` lines 18-25
```ts
const TABS = [
  { label: 'Canvas', suffix: '' }, { label: 'Dashboard', suffix: '/dashboard' },
  { label: 'Devices', suffix: '/devices' }, { label: 'Gateways', suffix: '/gateways' },
  { label: '브로커', suffix: '/brokers' }, { label: 'Floor Plans', suffix: '/floor-plans' },
] as const;
```
Add `{ label: 'TSDB', suffix: '/tsdb' }`. Sibling route pages are server components reading `params: Promise<{orgId,projectId,siteId}>`, doing session + `organizationMember` membership checks, then delegating to a `'use client'` component (e.g. dashboard/page.tsx → `DashboardGrid`). New `tsdb/page.tsx` mirrors this: server shell → client `<TsdbViewer .../>`.

### Build / test / verification commands
- pnpm@9 turbo monorepo. Web filter `@controlai-web/web`, API `@controlai-web/api`.
- Typecheck: `pnpm --filter @controlai-web/web typecheck` (`tsc --noEmit`); `pnpm --filter @controlai-web/api typecheck`.
- Tests (Vitest v2): web `pnpm --filter @controlai-web/web test` (jsdom + @testing-library/react; setup `apps/web/vitest.setup.ts`); api `pnpm --filter @controlai-web/api test` (node, `src/**/*.test.ts`).
- Build: `pnpm --filter @controlai-web/web build` (`next build`).
- Test patterns: web `**/__tests__/*.test.tsx` (`vi.mock('@/lib/trpc/client')`, `render`, `screen`, `fireEvent`); api `src/**/__tests__/*.test.ts` (`vi.mock('../lib/daemon-client')`, `router.createCaller(mockCtx)`, `expect().rejects.toMatchObject`). Example refs: `apps/web/app/(app)/.../sites/[siteId]/__tests__/site-location-button.test.tsx`, `packages/api/src/routers/__tests__/apply.test.ts`.

## Testing Plan
TDD note: write `task-1-4-resolver-test` and `task-6-3-range-test` BEFORE their implementations (pure logic — resolver + discriminator branches are ideal red→green). Component tests (`2-3`, `3-3`, `4-4`, `7-5`) are authored alongside their components (render-driven, harder to write fully blind).

- [ ] `task-1-4-resolver-test`: Unit test the sensorId→deviceKey resolver + store ingest in `apps/web/stores/__tests__/live-telemetry-store.test.ts`: sim `canvasNodeId` match, board `hwid:channel` → realUuid match, unresolved reading dropped from per-device map BUT present in raw ring, series cap (≤60 / 30s window), throttle behavior. (test-first)
- [ ] `task-6-3-range-test`: API test in `packages/api/src/routers/__tests__/telemetry.test.ts` with `vi.mock('../lib/daemon-client')`: daemon 404 (DaemonError) → `{available:false,reason:'endpoint-missing',rows:[]}`; daemon `[]` → `{available:true,rows:[]}`; broker without `controlaiTenantId` → `{available:false,reason:'unprovisioned'}`; non-404 throw → `reason:'error'`. (test-first)
- [ ] `task-2-3-broker-test`: Component test for `live-broker-log.tsx`: feeding a simulated NDATA event yields a top (newest-first) row; expanding shows the raw payload via PayloadViewer; device/hwid filter narrows; assert static `IncomingDevicesTable` still renders on the page.
- [ ] `task-3-3-fp-test`: Component test for `floor-plan-device-node.tsx`: a placed device receiving readings (via mocked `useLiveTelemetry`) shows live value + sparkline; a stale device (lastTs older than freshness window) shows the offline/UNKNOWN indicator.
- [ ] `task-4-4-dashboard-test`: Component test for `device-signal.tsx`: bound to a `deviceKey`, mocked `useLiveTelemetry` updates push a new value + sparkline point + fresh dot; verify `bindingV2` round-trips through the layout serialization helper.
- [ ] `task-7-5-tsdb-test`: Component test for the TSDB viewer with mocked `trpc.telemetry.range` returning each discriminator: `available:true` + rows → table+chart; `available:true` + `rows:[]` → "no data in range"; `available:false` → "history unavailable…".

## Implementation Plan

### Phase 1 — Live fan-out
- [ ] `task-1-1-store`: Create `apps/web/stores/live-telemetry-store.ts` (zustand, mirror canvas-store style; import `SignalValue` from canvas-store). State: `signals: Map<deviceKey, { latest: SignalValue; series: SignalValue[]; lastTs: number; unit?: string }>` + a raw ring `rawLog: SiteGroupInboundEvent[]` (cap ~500, drop oldest). Actions: `ingestReading(deviceKey, value, unit?)` (append → filter `nowTs-ts<=30_000` → `.slice(-60)`, update latest/lastTs), `ingestRaw(event)` (push + cap 500), `reset()`. Selectors: `getLatest(deviceKey)`, `getSeries(deviceKey)`, `getRawLog()`. Module-level `EMPTY_SERIES` constant.
- [ ] `task-1-2-provider`: Create `apps/web/hooks/use-site-telemetry.ts`: `useSiteTelemetry({ orgId, siteId })` opens ONE `useSiteInbound({ orgId, siteGroupId: siteId })`; loads `trpc.device.list.useQuery({ orgId, siteGroupId: siteId })` and memoizes `canvasNodeToDeviceKey` + `realUuidToDeviceKey`; in `onMessage`, if `isBrokerMessage`, `ingestRaw(event)` then for each `reading` resolve `deviceKey` (sim: `canvasNodeToDeviceKey.get(sensorId)`; board: `realUuidToDeviceKey.get(sensorId.split(':')[0])`) and `ingestReading(deviceKey, { ts, value })`; unresolved readings are skipped for per-device but already captured in the ring. Returns `{ status, getRawLog }` convenience.
- [ ] `task-1-3-selector`: Add `useLiveTelemetry(deviceKey)` (export from the store module or a `apps/web/hooks/use-live-telemetry.ts`) returning `{ latest, series, lastTs, isFresh }`; `isFresh = Date.now()-lastTs <= 30_000`; throttle store-driven re-renders to ~5 Hz (200ms, matching sensor-io-stream) and guarantee series cap. Use a stable `EMPTY_SERIES` to avoid the selector infinite-loop pitfall.
- [ ] `task-2-1-live-broker-log`: Create `apps/web/components/brokers/live-broker-log.tsx`: consume the raw ring via `useSiteTelemetry`/`getRawLog`, render newest-first rows `ts · msgType · clientId · sensorId=value, …`; each row expandable to raw `topic` + decoded payload via the existing `PayloadViewer`; a device/hwid `<select>`/text filter. Reuse render/expand/filter ergonomics from `components/devices/live-broker-log.tsx`.
- [ ] `task-2-2-mount-incoming`: Mount `<LiveBrokerLog .../>` on the incoming page (`…/brokers/[brokerId]/incoming/page.tsx`) ALONGSIDE the unchanged `IncomingDevicesTable`. Ensure only the shared provider opens the EventSource (do not add a second `useSiteInbound` for the same readings — reuse the page's provider context or hoist `useSiteTelemetry`).
- [ ] `task-3-1-fp-node`: Edit `apps/web/components/floor-plans/floor-plan-device-node.tsx` to read `useLiveTelemetry(deviceKey)` instead of `useCanvasStore(...nodeDevices.get(deviceKey)?.telemetry)`. Replace `<NodeSparkline canvasNodeId={deviceKey} />` with a series-driven sparkline fed `series` from the hook (add a small `series` prop to a new/extended sparkline so it no longer reads canvas-store). Keep value+unit display and the freshness dot (drive `isFresh` from the hook).
- [ ] `task-3-2-fp-editor`: Edit `apps/web/components/floor-plans/floor-plan-editor.tsx` to mount `useSiteTelemetry({ orgId, siteId })` and REMOVE the existing `useSiteInbound` + `updateNodeTelemetry(reading.sensorId,…)` wiring (so floor-plan stops writing canvas-store by canvasNodeId). Verify no other floor-plan code depends on the removed canvas writes.
- [ ] `task-4-1-audit-widgets`: Audit `sensor-io-stream.tsx`, `last-n-messages.tsx`, `msg-rate-chart.tsx` against the live site stream; apply minimal fixes so each reflects simulator traffic (e.g. confirm `siteGroupId` plumbing, topic filters, and that `telemetry.recent`/`range` still return expected shapes after Phase 2 typing — keep `rows` present). Document any no-op findings inline in the plan progress.
- [ ] `task-4-2-device-signal`: Create `apps/web/components/dashboard/widgets/device-signal.tsx`: reads `widget.bindingV2 = { deviceKey, metric }`; renders live value+unit, the series sparkline, and a freshness dot via `useLiveTelemetry(deviceKey)`. Empty/unbound state when no `deviceKey`.
- [ ] `task-4-3-register-widget`: Add `case 'device-signal':` to the `WidgetContent` switch in `dashboard-grid.tsx` (pass `orgId/siteGroupId/siteId` + the widget config) and a `device-signal` entry to `WIDGET_META` in `add-widget-dialog.tsx` (+ a sensible default size). Confirm `bindingV2` persists through the existing `Dashboard.layout` JSON save/load (no Prisma change).

### Phase 2 — TSDB history viewer
- [ ] `task-6-1-range-discriminator`: Rewrite `telemetry.range` in `packages/api/src/routers/telemetry.ts` to return `{ available: boolean; reason?: 'unprovisioned'|'endpoint-missing'|'error'; rows: Reading[] }`: no `controlaiTenantId` → `{available:false,reason:'unprovisioned',rows:[]}`; success → `{available:true,rows}`; `catch` → inspect `DaemonError.statusCode===404` → `endpoint-missing` else `error` (log it), each `{available:false,reason,rows:[]}`. Keep `rows` always present for `msg-rate-chart` compat.
- [ ] `task-6-2-reading-type`: Define + export `Reading = { deviceKey?: string; sensorId?: string; value: number; ts: string }` (in telemetry.ts or a shared types module); map the daemon `unknown[]` response into `Reading[]` defensively (tolerate `deviceKey` OR `sensorId`).
- [ ] `task-7-1-tabs`: Add `{ label: 'TSDB', suffix: '/tsdb' }` to the `TABS` array in the site `layout.tsx` (after Floor Plans).
- [ ] `task-7-2-tsdb-page`: Create `…/sites/[siteId]/tsdb/page.tsx` server shell (params + session + membership checks, mirroring dashboard/page.tsx) delegating to a `'use client'` `TsdbViewer` (e.g. `apps/web/components/tsdb/tsdb-viewer.tsx`): device multi-select from `trpc.device.list`, time-range presets (1h/6h/24h/7d, bounded by retention), run-query button calling `trpc.telemetry.range({ orgId, siteId, start, end, topic? })`.
- [ ] `task-7-3-table-chart`: In the viewer, render a readings table + an ECharts line chart (`echarts-for-react`, same pattern as `msg-rate-chart.tsx`) from `result.rows`.
- [ ] `task-7-4-three-states`: Branch on the discriminator: `available && rows.length` → table+chart; `available && !rows.length` → "no data in range"; `!available` → "history unavailable (daemon query endpoint not yet available)" (optionally specialize copy by `reason`).

### Verification
- [ ] `task-5-1-phase1-diagnostics`: `lsp_diagnostics` clean on all changed/new web files; `pnpm --filter @controlai-web/web typecheck` passes.
- [ ] `task-5-2-phase1-manual`: With the simulator publishing for the test site, confirm simultaneous live values on floor plan + broker-log feed + a dashboard device-signal widget, and that only ONE EventSource opens per site.
- [ ] `task-8-1-phase2-diagnostics`: `lsp_diagnostics` clean; `pnpm --filter @controlai-web/web typecheck` + `build` pass; `pnpm --filter @controlai-web/api test` (telemetry.range) passes.
- [ ] `task-8-2-phase2-manual`: Open the TSDB tab — confirm "history unavailable" today (daemon 404), device/range controls function; record the `POST /v1/tenants/{tenantId}/tsdb/query` request/response contract for the daemon team.

## Delegation Notes

### Batch 1 (foundation — run in parallel; NO shared files)
- [ ] Coder A — Live-telemetry store + provider + selector + resolver test → files: `apps/web/stores/live-telemetry-store.ts`, `apps/web/hooks/use-site-telemetry.ts`, `apps/web/hooks/use-live-telemetry.ts` (if separate), `apps/web/stores/__tests__/live-telemetry-store.test.ts`. (Tasks 1.1–1.4. Series-driven sparkline component may be created here as `apps/web/components/canvas/nodes/series-sparkline.tsx` to unblock Batch 2 surfaces.)
- [ ] Coder E — API range hardening (independent of Coder A) → files: `packages/api/src/routers/telemetry.ts`, `packages/api/src/routers/__tests__/telemetry.test.ts`. (Tasks 6.1–6.3. Keep `rows` present for msg-rate-chart compat.)

### Batch 2 (surfaces — run in parallel after Batch 1; NO shared files across coders)
- [ ] Coder B — Broker-log live feed → files: `apps/web/components/brokers/live-broker-log.tsx`, `app/(app)/orgs/[orgId]/projects/[projectId]/sites/[siteId]/brokers/[brokerId]/incoming/page.tsx`, `apps/web/components/brokers/__tests__/live-broker-log.test.tsx`. (Tasks 2.1–2.3.)
- [ ] Coder C — Floor-plan keying fix → files: `apps/web/components/floor-plans/floor-plan-device-node.tsx`, `apps/web/components/floor-plans/floor-plan-editor.tsx`, `apps/web/components/floor-plans/__tests__/floor-plan-device-node.test.tsx`. (Tasks 3.1–3.3. Consumes the series-sparkline from Batch 1.)
- [ ] Coder D — Dashboard widget + registration → files: `apps/web/components/dashboard/widgets/device-signal.tsx`, `apps/web/components/dashboard/dashboard-grid.tsx`, `apps/web/components/dashboard/add-widget-dialog.tsx`, `apps/web/components/dashboard/widgets/__tests__/device-signal.test.tsx`. (Tasks 4.1–4.4. Audit of the 3 existing widgets is read-mostly; if a fix touches `sensor-io-stream.tsx`/`last-n-messages.tsx`/`msg-rate-chart.tsx`, Coder D owns those too — they are not touched by any other coder.)

### Batch 3 (TSDB viewer — after Batch 1 Coder E lands the typed range)
- [ ] Coder F — TSDB tab + page + viewer → files: `app/(app)/orgs/[orgId]/projects/[projectId]/sites/[siteId]/layout.tsx`, `app/(app)/orgs/[orgId]/projects/[projectId]/sites/[siteId]/tsdb/page.tsx`, `apps/web/components/tsdb/tsdb-viewer.tsx`, `apps/web/components/tsdb/__tests__/tsdb-viewer.test.tsx`. (Tasks 7.1–7.5.)

### Verification (after each phase, by the orchestrator)
- After Batch 2: Tasks 5.1–5.2. After Batch 3: Tasks 8.1–8.2.

### Dependencies
- Batch 1 (store/provider/selector + series-sparkline) MUST land before Batch 2 — B/C/D all import `useLiveTelemetry`/`useSiteTelemetry`/series-sparkline.
- Coder E (API) is independent of Coder A and runs concurrently in Batch 1 (different package, no shared files).
- Coder F (Batch 3) depends on Coder E's typed `{available,reason,rows}` return for the three-state UI.

### Risk Areas
- **Single EventSource invariant (Task 5.2):** the incoming page already calls `useSiteInbound` (upsert invalidation) and floor-plan-editor currently does too. Hoist a single `useSiteTelemetry` per mounted site; Coder B must NOT add a second reading subscription on the incoming page. Cross-check call sites listed in Background.
- **Duplicate live-broker-log:** `components/devices/live-broker-log.tsx` already exists. Decide consolidate-vs-duplicate; default per tasks.md is a NEW `components/brokers/live-broker-log.tsx` sourced from the shared ring. Note any de-dup follow-up rather than silently editing the devices/ component (out of Coder B's allowlist).
- **range shape backward-compat:** `msg-rate-chart.tsx` reads `trpc.telemetry.range(...).rows`. Coder E keeps `rows` typed `Reading[]`; if its row typing tightens, Coder D adjusts msg-rate-chart's consumption (Coder D owns that file).
- **DaemonError property name:** confirm `statusCode` vs `status` in `packages/api/src/lib/daemon-client.ts` before branching on 404.
- **Sparkline coupling:** `node-sparkline.tsx` reads canvas-store directly; floor-plan + device-signal need a series-prop variant. Add a new `series-sparkline.tsx` (Batch 1) rather than mutating the canvas one to avoid breaking the canvas surface.

## Done Criteria
- [ ] All `todos` in frontmatter are `status: done` and matching body checklist items are `[x]`.
- [ ] `pnpm --filter @controlai-web/web typecheck` + `build` pass; `pnpm --filter @controlai-web/api test` passes; `lsp_diagnostics` clean on changed files.
- [ ] Phase 1 manual check: live values on floor plan + broker log + dashboard device-signal widget simultaneously; exactly one EventSource per site.
- [ ] Phase 2 manual check: TSDB tab renders the explicit "history unavailable" state against the daemon 404, with working device/range controls; daemon `tsdb/query` contract documented.
- [ ] OpenSpec tasks.md sections 1–8 all satisfied (no canvas regression; no schema/wire-protocol change).

---
name: "Unify live-signal state + global simulation control"
overview: "Consolidate the web app's two divergent live-telemetry pipelines (canvas-store keyed by canvasNodeId vs live-telemetry-store keyed by deviceKey) into one. Mount a single useSiteTelemetry provider in the shared site layout feeding live-telemetry-store; repoint canvas device/gateway/broker nodes to that store via useLiveTelemetry/useLiveTelemetryAggregate through the existing getDeviceByCanvasNodeId resolver; introduce a shared liveness contract (LIVE_FRESHNESS_WINDOW_MS=30_000 + fresh/stale color mapping) reused by StatusDot across canvas/floorplan/dashboard; extend unified live state to dashboard widgets; hoist the simulation toggle into the site header sourced from trpc.device.list; and retire dead stream.token/useSiteStream plus canvas-store telemetry fields. Pure frontend refactor — no DB/daemon/SSE-transport changes. Constraint: each phase must be independently green (typecheck + tests) before the next."
created: "2026-06-04T03:21:18Z"
last_updated: "2026-06-04T03:21:18Z"
isProject: false
type: "spec"
change_id: "add-unified-live-signal-sync"
plan_status: "draft"
trigger: "apply add-unified-live-signal-sync"
todos:
  - id: liveness-contract
    content: "Create shared liveness module (LIVE_FRESHNESS_WINDOW_MS + fresh/stale→color/status mapping) and repoint use-live-telemetry.ts + live-telemetry-store.ts to it."
    status: pending
  - id: aggregate-selector
    content: "Add useLiveTelemetryAggregate() selector over the live store returning { anyFresh, windowCount }."
    status: pending
  - id: live-provider
    content: "Add LiveTelemetryProvider client component calling useSiteTelemetry once, rendering nothing/thin status context."
    status: pending
  - id: layout-mount-provider
    content: "Mount LiveTelemetryProvider in sites/[siteId]/layout.tsx so one SSE subscription serves all tabs."
    status: pending
  - id: test-liveness-helper
    content: "Unit-test the shared liveness helper: fresh/stale boundary at exactly the window edge."
    status: pending
  - id: test-aggregate
    content: "Unit-test useLiveTelemetryAggregate: anyFresh true with ≥1 in-window signal, false when all stale; windowCount counts in-window readings."
    status: pending
  - id: test-resolver
    content: "Extend resolver tests: resolveDeviceKey sim (sensorId==canvasNodeId) and board (<realUuid>:<channel>) both map to correct deviceKey (confirm existing coverage, fill gaps)."
    status: pending
  - id: test-statusdot-fresh
    content: "Unit-test StatusDot freshness-driven mode renders shared fresh/stale colors."
    status: pending
  - id: test-device-node-live
    content: "Component test: canvas device-node reads live store (fresh indicator + sparkline) for a resolved deviceKey; stale when no recent reading."
    status: pending
  - id: test-broker-node-aggregate
    content: "Component test: broker-node shows active when aggregate anyFresh, idle otherwise."
    status: pending
  - id: statusdot-fresh-mode
    content: "Add freshness-driven mode to status-dot.tsx using the shared mapping (keep NodeStatus mode for back-compat)."
    status: pending
  - id: node-sparkline-refactor
    content: "Refactor node-sparkline.tsx to render from the live store (deviceKey series) or delegate to series-sparkline.tsx; remove canvas-store telemetry read."
    status: pending
  - id: canvas-remove-feed
    content: "Remove canvas.tsx's own useSiteInbound telemetry handler + updateNodeTelemetry/updateNodeLastMessage calls; keep graph load/save/autosave; connection status from shared provider."
    status: pending
  - id: device-node-live
    content: "device-node.tsx: resolve deviceKey via getDeviceByCanvasNodeId(id), subscribe with useLiveTelemetry(deviceKey), drive StatusDot + sparkline from { isFresh, latest, series } (device + gateway types)."
    status: pending
  - id: broker-node-aggregate
    content: "Convert broker-node.tsx from re-export into a real component consuming useLiveTelemetryAggregate() for active/idle aggregate indicator."
    status: pending
  - id: canvas-store-cleanup
    content: "Remove status/msgPerSec/telemetry[] node fields, updateNodeTelemetry, updateNodeLastMessage, and dead helpers from canvas-store.ts; update types + canvas-store tests."
    status: pending
  - id: dashboard-device-signal-confirm
    content: "Confirm device-signal.tsx uses useLiveTelemetry + shared window; replace any local threshold with shared constant if present."
    status: pending
  - id: dashboard-status-board
    content: "status-board.tsx: render per-device live/stale from the shared store via the shared contract."
    status: pending
  - id: dashboard-activity-freshness
    content: "Add shared freshness indicator to msg-rate-chart.tsx and last-n-messages.tsx without changing their historical/redis data sources."
    status: pending
  - id: sim-toggle-resource
    content: "Refactor simulation-toggle.tsx to derive aggregate from trpc.device.list({orgId,siteGroupId}) instead of canvas-store.nodeDevices; keep device.setSiteGroupSimulation mutation + optimistic invalidation."
    status: pending
  - id: sim-header-mount
    content: "Mount the simulation toggle (client wrapper) on the right of the title row in layout.tsx (passing orgId, siteGroupId)."
    status: pending
  - id: sim-toggle-remove-canvas
    content: "Remove the toggle from the canvas toolbar so there is one authoritative control."
    status: pending
  - id: retire-stream-token
    content: "Delete hooks/use-site-stream.ts and the stream.token procedure in packages/api/src/routers/stream.ts (keep siteGroupToken/siteToken)."
    status: pending
  - id: retire-orphan-types
    content: "Remove now-orphaned types/exports (TelemetryMessage usage if dead) left after stream.token/useSiteStream deletion."
    status: pending
  - id: verify-all
    content: "Run pnpm typecheck + lint + test on apps/web and packages/api; update affected tests/snapshots; run openspec validate --strict."
    status: pending
---

# Plan: Unify live-signal state + global simulation control

## Background & Research

All evidence below comes from explorer subagents over the real tree. No external/library research was needed (pure in-repo frontend refactor), so there is no `.slash/workspace/research/` artifact for this plan.

### The two pipelines (the bug)
- **canvas-store** (`apps/web/stores/canvas-store.ts`) keyed by `canvasNodeId`. Fed by `canvas.tsx`'s own `useSiteInbound` handler using a `reading.sensorId === node.id` match — works for **sim only**, silently fails for real boards (`sensorId` = `<realUuid>:<channel>`).
- **live-telemetry-store** (`apps/web/stores/live-telemetry-store.ts`) keyed by `deviceKey`. Fed by `hooks/use-site-telemetry.ts` via `resolveDeviceKey(sensorId, source, maps)` which handles **both** sim and board. This is the survivor.

### Shared types & constants (already present)
- `apps/web/stores/canvas-store.ts:55` — `export type SignalValue = { ts: number; value: number };`
- `packages/shared-types/src/telemetry.ts:1-17` — `SiteGroupInboundEvent { siteGroupId; source: 'sim'|'board'; readings?: Array<{ sensorId; value; ts }>; ... }`
- `apps/web/hooks/use-live-telemetry.ts:7` — `const FRESHNESS_WINDOW_MS = 30_000;` (LOCAL — to be replaced by shared const)
- `apps/web/stores/live-telemetry-store.ts:9-11` — `SERIES_WINDOW_MS = 30_000`, `SERIES_CAP = 60`, `RAW_CAP = 500` (SERIES_WINDOW_MS to be repointed to shared const)

### use-site-telemetry.ts (provider hook — already correct)
- `useSiteTelemetry({ orgId, siteId }): { status, getRawLog }` — `hooks/use-site-telemetry.ts:65-116`.
- Calls `useSiteInbound()` at ~line 109; fetches `trpc.device.list.useQuery()` at ~line 83; builds maps via `buildDeviceKeyMaps()` at ~86; resolves at ~101; ingests via `ingestReading`/`ingestRaw` at ~98/103.
- Exported pure helpers (already unit-testable):
```typescript
// hooks/use-site-telemetry.ts:35-44
export function resolveDeviceKey(sensorId: string, source: 'sim' | 'board', maps: DeviceKeyMaps): string | undefined {
  if (source === 'sim') return maps.canvasNodeToDeviceKey.get(sensorId);
  const hwid = sensorId.split(':').at(0);
  if (!hwid) return undefined;
  return maps.realUuidToDeviceKey.get(hwid);
}
// hooks/use-site-telemetry.ts:18-28
export function buildDeviceKeyMaps(devices: Array<{ deviceKey: string; canvasNodeId: string | null; realUuid?: string | null }>): DeviceKeyMaps { /* fills canvasNodeToDeviceKey + realUuidToDeviceKey */ }
```

### use-live-telemetry.ts (consumer hook — already correct shape)
```typescript
// hooks/use-live-telemetry.ts:11-17, 27-62
export interface LiveTelemetrySnapshot { latest: SignalValue | null; series: SignalValue[]; lastTs: number; isFresh: boolean; }
export function useLiveTelemetry(deviceKey: string): LiveTelemetrySnapshot { /* subscribes to store, throttles ~200ms, isFresh = now - lastTs <= FRESHNESS_WINDOW_MS */ }
```
NOTE: uses stable `EMPTY_SERIES` reference to avoid the zustand new-array-each-render infinite loop. Any new selectors MUST follow the same rule (no inline `?? []` / `.map()` inside the selector body).

### live-telemetry-store.ts (the single store)
```typescript
// stores/live-telemetry-store.ts:16-36
export interface LiveSignal { latest: SignalValue; series: SignalValue[]; lastTs: number; unit?: string; }
interface LiveTelemetryState {
  signals: Map<string, LiveSignal>;   // keyed by deviceKey
  rawLog: SiteGroupInboundEvent[];    // ring, cap 500
  ingestReading: (deviceKey, value, unit?) => void;   // 42-60
  ingestRaw: (event) => void;                          // 62-66
  reset: () => void;                                   // 68-70
  getLatest/getSeries/getRawLog;                       // 72-82
}
export const useLiveTelemetryStore = create<LiveTelemetryState>(...);
```

### Canvas layer
- `components/canvas/canvas.tsx`:
  - `useSiteInbound` import at `:31`; store destructuring `:76-96`; **the feed to remove** at `:192-213` (incl. `sensorId === node.id` matcher at `:206-209`); **graph load/save to KEEP** at `:107-142` (load via `trpc.nodeConfig.load`, reset on siteGroupId change, autosave) + `:145-189`.
```typescript
// canvas.tsx:192-213 (REMOVE this onMessage telemetry body; keep connection-status wiring via provider)
useSiteInbound({ orgId, siteGroupId, enabled: true,
  onMessage: (msg) => { /* gateway/sensor updateNodeTelemetry + updateNodeLastMessage using sensorId === node.id */ },
  onStatusChange: setSseStatus });
```
- `components/canvas/nodes/device-node.tsx`: `:74` `const device = useCanvasStore((s)=>s.getDeviceByCanvasNodeId(id));`; `:124` `<StatusDot status={data.status} msgPerSec={data.msgPerSec} />`; `:203` `<NodeSparkline canvasNodeId={id} />`. **device-node is the shared implementation.**
- `components/canvas/nodes/broker-node.tsx` and `gateway-node.tsx` are **3-line re-exports** of `device-node.tsx` (`export { DeviceNode as BrokerNode } from './device-node'` style). So today all three render device-node.
- `components/canvas/nodes/node-sparkline.tsx:10-39`: reads `useCanvasStore((s)=>s.nodeDevices.get(canvasNodeId)?.telemetry) ?? EMPTY_TELEMETRY`; builds SVG path (viewBox 0 0 120 24). Mirror of `series-sparkline.tsx`.
- `components/canvas/nodes/series-sparkline.tsx:17`: `export function SeriesSparkline({ series }: { series: SignalValue[] })` — identical SVG math, takes `series` directly. **Reuse this.**
- `components/canvas/nodes/status-dot.tsx:1-35`:
```typescript
interface StatusDotProps { status: NodeStatus; msgPerSec?: number; className?: string; }
const STATUS_COLORS: Record<NodeStatus,string> = { UNKNOWN:'bg-gray-400', HEALTHY:'bg-green-500', DEGRADED:'bg-yellow-500', UNREACHABLE:'bg-red-500' };
```
- `components/canvas/simulation-toggle.tsx:1-63` (`'use client'`): `SimulationAggregate` type `:10-20`; aggregate derived from `useCanvasStore` `getDevicesBySimulationDesired()`-style over `nodeDevices` `:23-30`; `device.setSiteGroupSimulation` mutation + optimistic `device.list` invalidation `:38-46`.

### canvas-store fields to remove
```typescript
// stores/canvas-store.ts
// :22-35 ManifestCanvasNodeData -> drop status?, msgPerSec?, lastMessage?
// :42-53 DeviceRow -> drop telemetry?: SignalValue[]
// :386-413 updateNodeTelemetry  (REMOVE)
// :415-419 updateNodeLastMessage (REMOVE)
// :489 getDeviceByCanvasNodeId  (KEEP — canvas nodes use it to find deviceKey)
// :491-503 getDevicesBySimulationDesired (KEEP unless only used by old toggle; verify before removing)
// :65 nodeDevices: Map<string, DeviceRow> (KEEP)
```

### Dashboard widgets
- `components/dashboard/widgets/device-signal.tsx`: ALREADY uses `useLiveTelemetry` at `:39` (`const { latest, series, isFresh } = useLiveTelemetry(deviceKey);`), freshness dot `:48-52`. No local threshold — relies on hook's 30s. → confirm-only.
- `components/dashboard/widgets/status-board.tsx:1-78`: renders from `useCanvasStore((s)=>s.nodes)` (`:31`) with tRPC fallback (`:35`), `NodeStatus` STATUS_COLORS `:13-18`, per-device dot `:69-72`. → switch to shared store + shared contract.
- `components/dashboard/widgets/msg-rate-chart.tsx:18`: `MsgRateChart({ orgId, siteId, latestMessage })`; SSE via `latestMessage` `:23-37` + `trpc.telemetry.range` `:40-48`. Add freshness indicator near `:90` header. **Do not change data source.**
- `components/dashboard/widgets/last-n-messages.tsx:12`: `LastNMessages({ orgId, siteId, n=50 })`; `trpc.telemetry.recent` `:13-16` + 10s poll `:19-26`. Add freshness indicator near `:47` table header. **Do not change data source.**

### Parity reference (copy this pattern)
- `components/floor-plans/floor-plan-device-node.tsx`: `useLiveTelemetry(deviceKey)` `:29`; `<StatusDot status={toNodeStatus(isFresh)} .../>` `:48-51`; `toNodeStatus(isFresh): 'HEALTHY'|'UNKNOWN'` `:19-21`; fill `isFresh ? 'bg-green-500' : 'bg-gray-400'` `:36`. Existing test: `components/floor-plans/__tests__/floor-plan-device-node.test.tsx`.

### Site layout
- `app/(app)/orgs/[orgId]/projects/[projectId]/sites/[siteId]/layout.tsx:1-93` — **server component** (`async function SiteGroupLayout`). Params: `const { orgId, projectId, siteId } = await params;` `:28-29`. Title row (h1 + SiteLocationButton) `:59-70`. Tabs via `SiteTabClient` (client) `:73-86`. Provider + header toggle must be **client components** mounted inside this server layout (siteGroupId == siteId in this codebase's wire contract — confirm via `stream.siteToken` which maps siteId→siteGroupId).

### Stream router + dead-code confirmation
- `packages/api/src/routers/stream.ts`: `token` (DEPRECATED) `:24-64` → **DELETE**; `siteGroupToken` `:65-76` → **KEEP** (used by `use-site-inbound.ts`); `siteToken` `:78-89` → **KEEP**. Registered in `packages/api/src/root.ts:37`.
- `hooks/use-site-stream.ts:1-105` → **DELETE** (uses `trpc.stream.token`, parses `TelemetryMessage`).
- **Explorer grep across apps + packages: ZERO matches** for `stream.token`, `streamRouter.token`, `trpc.stream.token`, `useSiteStream`. `TelemetryMessage` exists in shared-types but is not imported by any widget. Deletion is safe — re-run grep at execution time (6.1) before deleting.

### Test infrastructure
- **Vitest**; config `apps/web/vitest.config.ts`, setup `apps/web/vitest.setup.ts`. Colocated `**/__tests__/*.test.ts(x)`.
- Existing relevant tests: `stores/__tests__/live-telemetry-store.test.ts` (211 lines — already covers `resolveDeviceKey`/`buildDeviceKeyMaps` at `:46-68`), `stores/__tests__/canvas-store.test.ts`, `components/canvas/__tests__/simulation-toggle.spec.tsx`, `components/canvas/__tests__/device-node.spec.tsx`, `components/dashboard/widgets/__tests__/device-signal.test.tsx`, `components/floor-plans/__tests__/floor-plan-device-node.test.tsx`.

## Testing Plan
(TDD — write/extend these before or alongside the matching implementation task; all under `apps/web/**/__tests__`.)
- [ ] `test-liveness-helper`: New `lib/live-telemetry/__tests__/liveness.test.ts` — assert `isFresh(lastTs, now)` is true at `now - lastTs === WINDOW` (inclusive boundary) and false at `WINDOW + 1`; assert color/status mapping returns shared values.
- [ ] `test-resolver`: In `stores/__tests__/live-telemetry-store.test.ts` (or new `hooks/__tests__/use-site-telemetry.test.ts`) — confirm/extend `resolveDeviceKey` sim path (`sensorId == canvasNodeId`) and board path (`<realUuid>:<channel>` strips channel) both resolve; unknown → undefined.
- [ ] `test-aggregate`: New `stores/__tests__/live-telemetry-aggregate.test.ts` — seed store via `ingestReading`; `useLiveTelemetryAggregate()`/selector returns `anyFresh:true, windowCount>=1` with an in-window signal, `anyFresh:false` when all `lastTs` older than window; `windowCount` counts in-window readings.
- [ ] `test-statusdot-fresh`: Extend a `status-dot` test — freshness mode (`isFresh` prop or `mode="freshness"`) renders green when fresh, gray when stale, using shared mapping; legacy `status` mode unchanged.
- [ ] `test-device-node-live`: Extend `components/canvas/__tests__/device-node.spec.tsx` — mock `useLiveTelemetry` to return `{ isFresh:true, latest, series }`; assert fresh dot + sparkline render; `isFresh:false` → stale dot.
- [ ] `test-broker-node-aggregate`: New `components/canvas/__tests__/broker-node.spec.tsx` — mock aggregate `{ anyFresh:true }` → active indicator; `{ anyFresh:false }` → idle.

## Implementation Plan
(TDD: matching test task precedes each implementation task. Phase order follows design.md migration plan; each phase must be typecheck+test green before the next.)

### Phase 1 — Shared contract + global provider (foundation)
- [ ] `liveness-contract`: Create `apps/web/lib/live-telemetry/liveness.ts` exporting `LIVE_FRESHNESS_WINDOW_MS = 30_000`, `isFresh(lastTs: number, now?: number): boolean`, and a `freshnessToColor`/`freshnessToStatus` mapping (green/fresh, gray/stale). Repoint `hooks/use-live-telemetry.ts:7` and `stores/live-telemetry-store.ts:9` (SERIES_WINDOW_MS) to import `LIVE_FRESHNESS_WINDOW_MS` (delete the local duplicate consts).
- [ ] `aggregate-selector`: Add `useLiveTelemetryAggregate(): { anyFresh: boolean; windowCount: number }` in `stores/live-telemetry-store.ts` (or a sibling `hooks/use-live-telemetry-aggregate.ts`). Iterate `signals` values; `anyFresh = some(isFresh(lastTs))`; `windowCount = sum of series entries within window`. MUST avoid returning fresh object refs that retrigger renders — compute primitives via `useLiveTelemetryStore` selector + shallow compare, or throttle like `useLiveTelemetry`.
- [ ] `live-provider`: Add `apps/web/components/live-telemetry-provider.tsx` (`'use client'`) — calls `useSiteTelemetry({ orgId, siteId })` once, renders `children` (or `null`) and optionally exposes connection `status` via a thin context. Props: `{ orgId: string; siteId: string; children?: ReactNode }`.
- [ ] `layout-mount-provider`: In `app/(app)/orgs/[orgId]/projects/[projectId]/sites/[siteId]/layout.tsx`, wrap the tab/content region with `<LiveTelemetryProvider orgId={orgId} siteId={siteId}>` so the SSE subscription is mounted once for all tabs (server layout renders the client provider). Verify `siteGroupId` mapping (siteId is the wire siteGroupId here).

### Phase 2 — Canvas → shared store
- [ ] `statusdot-fresh-mode`: `components/canvas/nodes/status-dot.tsx` — add a freshness-driven mode (e.g. optional `isFresh?: boolean`; when provided, color from `freshnessToColor`). Keep the existing `status: NodeStatus` path for back-compat so floor-plan/status-board can migrate incrementally.
- [ ] `node-sparkline-refactor`: `components/canvas/nodes/node-sparkline.tsx` — stop reading `canvas-store` telemetry. Either (a) accept a `series: SignalValue[]` prop and delegate to `SeriesSparkline`, or (b) take `deviceKey` and call `useLiveTelemetry(deviceKey).series`. Prefer (a) so device-node owns the subscription and passes `series` down (single subscription per node).
- [ ] `device-node-live`: `components/canvas/nodes/device-node.tsx` — keep `getDeviceByCanvasNodeId(id)` to get `device.deviceKey`; call `const { isFresh, latest, series } = useLiveTelemetry(device?.deviceKey ?? '')`; drive `StatusDot` (freshness mode) + sparkline (`series`) + latest value from these. Remove reliance on `data.status` / `data.msgPerSec`. Handles both `device` and `gateway` node types (both bind a deviceKey).
- [ ] `broker-node-aggregate`: Convert `components/canvas/nodes/broker-node.tsx` from a re-export into a real component using `useLiveTelemetryAggregate()` → active (fresh) indicator + subtle pulse/tooltip count when `anyFresh`, idle otherwise. (Leave `gateway-node.tsx` re-exporting `device-node` since gateways bind a deviceKey.)
- [ ] `canvas-remove-feed`: `components/canvas/canvas.tsx` — delete the `useSiteInbound` telemetry `onMessage` body + `updateNodeTelemetry`/`updateNodeLastMessage` calls (`:192-213`) and remove now-unused store destructures. KEEP graph load/save/autosave (`:107-189`). Source connection status from the shared provider/store (drop local `setSseStatus` feed if redundant). Remove the `useSiteInbound` import if no longer used here.
- [ ] `canvas-store-cleanup`: `stores/canvas-store.ts` — remove `status`/`msgPerSec`/`lastMessage` from `ManifestCanvasNodeData` (`:22-35`), `telemetry?` from `DeviceRow` (`:42-53`), `updateNodeTelemetry` (`:386-413`), `updateNodeLastMessage` (`:415-419`), and any now-dead helpers/`EMPTY_TELEMETRY`. KEEP `getDeviceByCanvasNodeId`, `nodeDevices`, and (verify usage first) `getDevicesBySimulationDesired`. Update `stores/__tests__/canvas-store.test.ts` to drop removed-field assertions.

### Phase 3 — Dashboard coverage
- [ ] `dashboard-device-signal-confirm`: `components/dashboard/widgets/device-signal.tsx` — confirm it imports the shared window (replace any literal `30_000`/local const with `LIVE_FRESHNESS_WINDOW_MS` via the hook). Likely no change beyond the constant repoint already done in `liveness-contract`.
- [ ] `dashboard-status-board`: `components/dashboard/widgets/status-board.tsx` — derive per-device live/stale from the shared store (resolve each node's `deviceKey`, use `useLiveTelemetry` or a batched store read) and render via the shared `StatusDot` freshness mode + shared mapping, instead of `NodeStatus` off canvas-store nodes.
- [ ] `dashboard-activity-freshness`: `components/dashboard/widgets/msg-rate-chart.tsx` (near `:90`) and `last-n-messages.tsx` (near `:47`) — add a shared freshness dot/badge (using `isFresh` from shared contract against the latest known ts) WITHOUT touching their `trpc.telemetry.range` / `trpc.telemetry.recent` data sources.

### Phase 4 — Global simulation toggle in header
- [ ] `sim-toggle-resource`: `components/canvas/simulation-toggle.tsx` — replace `canvas-store.nodeDevices` aggregate (`:23-30`) with a `trpc.device.list({ orgId, siteGroupId })`-derived `allDesired/allNotDesired/mixed` (read each device's `simulationDesired`). Keep `device.setSiteGroupSimulation` mutation + optimistic `device.list` invalidation (`:38-46`). Accept `orgId`/`siteGroupId` props instead of reading store. (Verify `device.list` returns `simulationDesired`.)
- [ ] `sim-header-mount`: Add a thin client wrapper and mount the toggle on the right of the title row in `layout.tsx` (`:59-70`), passing `orgId` + `siteGroupId` (= siteId).
- [ ] `sim-toggle-remove-canvas`: Remove the toggle from the canvas toolbar (its previous mount site) so there is exactly one authoritative control. Update `components/canvas/__tests__/simulation-toggle.spec.tsx` for the new prop-driven (trpc-sourced) shape.

### Phase 5 — Retire dead code
- [ ] `retire-stream-token`: Re-run grep for `stream.token` / `streamRouter.token` / `trpc.stream.token` / `useSiteStream` (apps + packages). If still zero, delete `hooks/use-site-stream.ts` and the `token` procedure (`packages/api/src/routers/stream.ts:24-64`). KEEP `siteGroupToken` + `siteToken`.
- [ ] `retire-orphan-types`: Remove any now-orphaned exports (`TelemetryMessage` and friends) only if grep confirms no remaining importers. Do not touch types still referenced.

### Phase 6 — Verification
- [ ] `verify-all`: Run the commands in the Verification section; fix typecheck/lint/test fallout; update snapshots; run `openspec validate add-unified-live-signal-sync --strict`.

## Delegation Notes

### Batch 1 (parallel — foundation, disjoint files)
- [ ] Coder A — `liveness-contract` + `test-liveness-helper` -> files: `apps/web/lib/live-telemetry/liveness.ts`, `apps/web/lib/live-telemetry/__tests__/liveness.test.ts`, edits to `apps/web/hooks/use-live-telemetry.ts` (const import only), `apps/web/stores/live-telemetry-store.ts` (SERIES_WINDOW_MS import only).
- [ ] Coder B — `live-provider` -> files: `apps/web/components/live-telemetry-provider.tsx` (new). (Does not edit the store; consumes existing `useSiteTelemetry`.)

> Note: `aggregate-selector` + `test-aggregate` touch `live-telemetry-store.ts`, which Coder A also edits (const import). To keep a strict single-writer rule on that file, fold `aggregate-selector` into **Coder A** (same file) OR sequence it after Batch 1. Recommended: Coder A owns ALL `live-telemetry-store.ts` edits (`liveness-contract` const + `aggregate-selector` + `test-aggregate`).

### Batch 2 (after Batch 1 — provider + contract exist)
- [ ] Coder A2 — `layout-mount-provider` + `sim-header-mount` -> files: `app/(app)/orgs/[orgId]/projects/[projectId]/sites/[siteId]/layout.tsx`, new header wrapper `apps/web/components/site-header-sim-toggle.tsx`. (Single writer on layout.tsx.)
- [ ] Coder B2 — canvas node slice: `statusdot-fresh-mode` + `node-sparkline-refactor` + `device-node-live` + `broker-node-aggregate` + `test-statusdot-fresh` + `test-device-node-live` + `test-broker-node-aggregate` -> files: `components/canvas/nodes/status-dot.tsx`, `node-sparkline.tsx`, `device-node.tsx`, `broker-node.tsx`, and the matching `__tests__` specs. (This whole node cluster is tightly coupled — one coder.)
- [ ] Coder C2 — `sim-toggle-resource` + `sim-toggle-remove-canvas` -> files: `components/canvas/simulation-toggle.tsx`, `components/canvas/__tests__/simulation-toggle.spec.tsx`, and the canvas toolbar file that mounts it (canvas toolbar component — same cluster as canvas.tsx, coordinate with Coder D2 below).

### Batch 3 (after canvas nodes no longer need the old feed)
- [ ] Coder D2 — `canvas-remove-feed` + `canvas-store-cleanup` -> files: `components/canvas/canvas.tsx`, `stores/canvas-store.ts`, `stores/__tests__/canvas-store.test.ts`. MUST run after Coder B2 (device/broker nodes already read the live store) so removing canvas-store telemetry doesn't break rendering.
- [ ] Coder E2 — dashboard slice: `dashboard-device-signal-confirm` + `dashboard-status-board` + `dashboard-activity-freshness` -> files: `components/dashboard/widgets/device-signal.tsx`, `status-board.tsx`, `msg-rate-chart.tsx`, `last-n-messages.tsx` (+ their `__tests__`). Independent of canvas; can run alongside Batch 2/3 once `liveness-contract` lands.

### Batch 4 (last — dead code)
- [ ] Coder F2 — `retire-stream-token` + `retire-orphan-types` -> files: delete `hooks/use-site-stream.ts`, edit `packages/api/src/routers/stream.ts`, remove orphan type exports. Run AFTER everything else so any lingering import is caught.

### Batch 5
- [ ] `verify-all` (single coder or orchestrator) — full typecheck/lint/test + openspec validate.

### Dependencies
- `liveness-contract` is the root dependency for `statusdot-fresh-mode`, all dashboard tasks, and `aggregate-selector`.
- `aggregate-selector` blocks `broker-node-aggregate` + `test-broker-node-aggregate`.
- `live-provider` blocks `layout-mount-provider`.
- Canvas nodes (`device-node-live`, `broker-node-aggregate`) MUST land before `canvas-remove-feed`/`canvas-store-cleanup` (otherwise nodes lose their data source).
- `sim-toggle-resource` blocks `sim-header-mount` (header mounts the refactored toggle) and `sim-toggle-remove-canvas`.
- Dead-code removal (`retire-*`) is last.

### Risk Areas
- **broker-node.tsx / gateway-node.tsx are re-exports of device-node.tsx.** Converting `broker-node.tsx` into a real component is required for the aggregate; do NOT also fork `gateway-node.tsx` (it binds a deviceKey, so the device-node path is correct). Confirm React Flow `nodeTypes` registration still maps `broker`→new component.
- **Zustand selector infinite-loop**: `aggregate-selector` and any new store reads must NOT return fresh object/array references per render (mirror `EMPTY_SERIES` pattern + throttle in `use-live-telemetry.ts`).
- **canvas-store telemetry removal** will break `canvas-store.test.ts` and possibly `node-sparkline`/`status-board` snapshots — update in the same slice.
- **siteGroupId vs siteId**: layout passes `siteId`; the wire contract treats it as `siteGroupId` (`stream.siteToken` maps siteId→siteGroupId). Pass the correct id to provider + toggle; verify `device.list` and `siteGroupToken` accept it.
- **`getDevicesBySimulationDesired`**: only remove if `sim-toggle-resource` no longer uses it AND no other consumer — grep before deleting.
- **Single writer per file**: `live-telemetry-store.ts`, `layout.tsx`, `canvas.tsx`, `simulation-toggle.tsx` each have exactly one owning coder per batch (enforced above).

## Verification Commands
Run from repo root (pnpm workspace). Scope to changed packages where possible:
- `pnpm --filter @controlai-web/web typecheck` (or `pnpm typecheck` workspace-wide) — task 7.1
- `pnpm --filter @controlai-web/web lint` (lint changed files) — task 7.2
- `pnpm --filter @controlai-web/web test` (vitest) and `pnpm --filter @controlai-web/api test` if `stream.ts` changed — task 7.3
- `pnpm --filter @controlai-web/api typecheck` after `retire-stream-token`
- `openspec validate add-unified-live-signal-sync --strict` — task 7.7
- Confirm exact filter package names from `apps/web/package.json` + `packages/api/package.json` `name` fields before running (the `@controlai-web/*` prefix is inferred from `@controlai-web/shared-types`; verify).
- Manual smoke (tasks 7.4–7.6): sim running → same device shows consistent live indicator on canvas/dashboard/floor-plan/broker; tab-switch shows no blank-out + single EventSource in devtools Network; real-board reading lights the canvas node; header toggle starts/stops site-wide from a non-canvas tab.

## Done Criteria
- [ ] All `todos` in frontmatter are `status: done` and matching body checklists are `[x]`.
- [ ] Exactly one telemetry EventSource per site (provider in layout); no per-page subscription; canvas no longer opens its own `useSiteInbound` telemetry feed.
- [ ] Canvas device + gateway nodes render fresh/stale + latest + sparkline from the shared store via `useLiveTelemetry`; broker node shows aggregate activity via `useLiveTelemetryAggregate`; real-board readings light canvas nodes.
- [ ] `StatusDot` freshness mode + shared `LIVE_FRESHNESS_WINDOW_MS` are used by canvas, floor-plan, and dashboard (one constant, one mapping).
- [ ] Dashboard `device-signal` + `status-board` read the shared store; `msg-rate-chart` + `last-n-messages` show a shared freshness indicator with unchanged data sources.
- [ ] Simulation toggle lives in the site header, sourced from `trpc.device.list`, removed from the canvas toolbar; site-wide start/stop preserved.
- [ ] `hooks/use-site-stream.ts` + `stream.token` deleted; `siteGroupToken`/`siteToken` kept; no orphan imports.
- [ ] `canvas-store` no longer has `status`/`msgPerSec`/`telemetry[]`/`updateNodeTelemetry`/`updateNodeLastMessage`.
- [ ] Verification commands pass (typecheck/lint/test on apps/web + packages/api) and `openspec validate add-unified-live-signal-sync --strict` passes.
- [ ] OpenSpec tasks 1.1–7.7 in `openspec/changes/add-unified-live-signal-sync/tasks.md` checked off.

---
name: "Replace dashboard with a configurable multi-tab monitoring widget system"
overview: "Port the typed widget-system architecture from sdi_oc into controlai-web: a typed widget registry + exhaustive renderer dispatcher, discriminated-union per-widget config with a settings sheet, normalized Prisma persistence (DashboardTab/DashboardWidget) replacing Dashboard.layout JSON, a rewritten dashboard tRPC router, multi-tab react-grid-layout shell with edit mode, and six real-data widgets (sensor-graph, gauge, numeric-display, data-table, map via react-leaflet/OSM, alert-indicator) re-skinned to the existing Radix/shadcn + Tailwind HSL design system. BREAKING: deletes the six current widgets and drops Dashboard.layout with no data preservation. Real data only — no mock/synthetic data."
created: "2026-06-07T22:50:21Z"
last_updated: "2026-06-08T00:00:00Z"
isProject: false
type: "spec"
change_id: "add-dashboard-widget-system"
plan_status: "done"
trigger: "slash apply add-dashboard-widget-system — create a detailed implementation plan mirroring tasks.md 1.1..7.6 with real current code shapes, dependency-ordered batches, file allowlists, and verification commands."
todos:
  - id: "1-1"
    content: "Create packages/shared-types/src/dashboard.ts with WidgetType union, WidgetConfigBase, and discriminated-union WidgetConfig variants (with bindings[] where applicable)"
    status: pending
  - id: "1-2"
    content: "Define WidgetDefinition<C> + mapped-type WIDGET_DEFINITIONS registry with label/description/icon/defaultSize/minSize/defaultConfig per type"
    status: pending
  - id: "1-3"
    content: "Add Zod z.discriminatedUnion('type', ...) WidgetConfig schema + safe-parse helper that falls back to registry defaultConfig"
    status: pending
  - id: "1-4"
    content: "Remove old WIDGET_TYPES/WidgetConfigSchema/bindingV2 from apply.ts; wire new dashboard.ts exports through index.ts barrel"
    status: pending
  - id: "1-5"
    content: "Prisma: add DashboardTab + DashboardWidget models, add tabs[] to Dashboard, remove Dashboard.layout; generate migration"
    status: pending
  - id: "1-6"
    content: "Run prisma generate; verify migration drops layout and creates both tables with indexes + cascade deletes"
    status: pending
  - id: "2-1"
    content: "Rewrite dashboard.load to return {id, tabs:[{id,name,order,widgets:[...]}]}, creating a default empty tab when none; remove legacy binding migration"
    status: pending
  - id: "2-2"
    content: "Rewrite dashboard.save to accept {orgId, siteGroupId, tabs:[...]} and transactionally upsert dashboard + replace tabs/widgets; validate config via discriminated-union schema"
    status: pending
  - id: "2-3"
    content: "Update all callers/types of the dashboard router to the new shapes"
    status: pending
  - id: "3-1"
    content: "Create apps/web/components/dashboard/widget-registry.ts mapping each WidgetType to its React component + lucide icon"
    status: pending
  - id: "3-2"
    content: "Create WidgetRenderer dispatcher with exhaustive switch + assertNever, per-type narrowing, no as any; placeholder for unconfigured"
    status: pending
  - id: "3-3"
    content: "Create apps/web/hooks/use-widget-data.ts: single-binding via useLiveTelemetry; multi-binding hybrid via telemetry.range/recent backfill + live append; loading/empty/history-unavailable states; no mock data"
    status: pending
  - id: "3-4"
    content: "Create dashboard state store (tabs+widgets+edit mode+unsaved) with actions setActiveTab/addTab/renameTab/deleteTab(guard last)/reorderTabs/addWidget/removeWidget/updateWidgetConfig/updateWidgetLayout/load/save; ~800ms debounced layout persistence"
    status: pending
  - id: "4-1"
    content: "Rebuild dashboard-grid.tsx as multi-tab react-grid-layout shell: per-tab layout, lazy-mount+keep-alive, inactive tabs visibility:hidden;position:absolute, RAF re-measure on activation, memoized children"
    status: pending
  - id: "4-2"
    content: "Edit-mode toggle wiring dragConfig.enabled/resizeConfig.enabled; read-only gating disables drag/resize/add/remove"
    status: pending
  - id: "4-3"
    content: "Tab bar UI: add/rename/delete/reorder tabs (Radix/shadcn)"
    status: pending
  - id: "4-4"
    content: "Rebuild widget-wrapper.tsx: header (drag handle, title, settings button, remove button), content area, loading skeleton"
    status: pending
  - id: "4-5"
    content: "Rebuild add-widget-dialog.tsx palette generated from WIDGET_DEFINITIONS (label/description/icon/default size)"
    status: pending
  - id: "4-6"
    content: "Create config/widget-config-panel.tsx: common fields (title, refreshInterval) + per-type fields; device dropdown from trpc.device.list + free-text metric; editable multi-binding list"
    status: pending
  - id: "5-1"
    content: "gauge-widget.tsx — ECharts gauge, min/max threshold color zones, single-binding live value, dark-mode theme"
    status: pending
  - id: "5-2"
    content: "numeric-display-widget.tsx — large value + trend + sparkline from live series; no-data state"
    status: pending
  - id: "5-3"
    content: "sensor-graph-widget.tsx — ECharts line/area/bar, one series per binding, hybrid history+live via useWidgetData, time-range selector, notMerge+lazyUpdate, history-unavailable state"
    status: pending
  - id: "5-4"
    content: "data-table-widget.tsx — sortable/paginated readings across bindings, relative timestamps, hybrid data"
    status: pending
  - id: "5-5"
    content: "alert-indicator-widget.tsx — config rules {deviceKey,metric,operator,threshold,severity}, client-side live evaluation, active-breach list, empty state"
    status: pending
  - id: "5-6"
    content: "Map provider abstraction: MapWidgetProps contract + MapProvider context + LeafletMapProvider (react-leaflet + OSM, next/dynamic ssr:false, Leaflet CSS once); add react-leaflet+leaflet deps"
    status: pending
  - id: "5-7"
    content: "map-widget.tsx — markers from Site/Building lat/lng, per-site device online/offline aggregation from live store, hover info; uses default provider"
    status: pending
  - id: "5-8"
    content: "placeholder-widget.tsx — unconfigured state with configure action"
    status: pending
  - id: "6-1"
    content: "Update site dashboard page.tsx to mount new multi-tab grid with orgId/siteGroupId and read-only gating"
    status: pending
  - id: "6-2"
    content: "Delete the six old widget components + their tests and now-dead imports/types"
    status: pending
  - id: "6-3"
    content: "Remove dead references throughout (grep old WIDGET_TYPES values + removed component names)"
    status: pending
  - id: "7-1"
    content: "lsp_diagnostics clean on all changed files (no as any / ts-ignore)"
    status: pending
  - id: "7-2"
    content: "Typecheck + build pass for apps/web and affected packages"
    status: pending
  - id: "7-3"
    content: "Lint passes"
    status: pending
  - id: "7-4-registry"
    content: "Unit test: registry exhaustiveness + config safe-parse fallback"
    status: pending
  - id: "7-4-widget-data"
    content: "Unit test: useWidgetData hybrid + empty + history-unavailable paths"
    status: pending
  - id: "7-4-alert"
    content: "Unit test: alert rule evaluation (operators + severity)"
    status: pending
  - id: "7-4-router"
    content: "Unit test: dashboard load/save round-trip (tabs+widgets)"
    status: pending
  - id: "7-5"
    content: "Manual/E2E sanity: add tabs, add each widget type, configure binding, drag/resize, reload → layout restored; dark-mode render check"
    status: pending
  - id: "7-6"
    content: "openspec validate add-dashboard-widget-system --strict passes"
    status: pending
---

# Plan: Replace dashboard with a configurable multi-tab monitoring widget system

> Mirrors `openspec/changes/add-dashboard-widget-system/tasks.md` (sections 1–7, items 1.1..7.6).
> BREAKING change. Real data only. No `as any` in renderer/panel. TDD: write the unit tests in each phase BEFORE the implementation they cover.

## Environment & Commands (confirmed)

- Package manager: **pnpm@9.15.0**, Turbo monorepo. Node not pinned in package.json (use repo default).
- Versions: React 19, Next 15.1, tRPC 11, Zustand 5.0.13, react-grid-layout ^2.2.3, echarts ^6.1.0, echarts-for-react ^3.0.6, zod ^3.23.8, lucide-react ^0.468.0, TypeScript 5.6, Tailwind 3.4, Vitest 2.1.
- Verification commands (run from repo root):
  - Typecheck: `pnpm typecheck` (turbo) — or scoped `pnpm --filter @controlai-web/shared-types typecheck`, `... @controlai-web/api ...`, `... web ...`
  - Lint: `pnpm lint`
  - Build: `pnpm build`
  - Tests: `pnpm test` (Vitest `vitest run`) — apps/web env=jsdom, packages/api env=node
  - Prisma: `pnpm --filter @controlai-web/db prisma generate` and `... prisma migrate dev --name dashboard-widget-system` (confirm exact db script names with the db package.json before running)
  - Spec validate: `openspec validate add-dashboard-widget-system --strict`
- `cn()` util: `apps/web/lib/utils.ts` (`clsx` + `tailwind-merge`).
- tRPC react client: `apps/web/lib/trpc/client.tsx` exports `trpc = createTRPCReact<AppRouter>()`. Usage: `trpc.device.list.useQuery({ orgId, siteGroupId })`.

## Pre-flight gaps discovered (must be created — not present today)

1. **No `assertNever` helper anywhere.** Create one (e.g. `apps/web/lib/assert-never.ts`): `export function assertNever(x: never): never { throw new Error('Unhandled variant: ' + JSON.stringify(x)); }`. Required by `WidgetRenderer` (3.2) and the config panel switch (4.6).
2. **No ECharts dark-mode theme.** Existing charts (`msg-rate-chart`, `capacity-gauge`) render default theme regardless of `.dark`. Create a shared theme helper (e.g. `apps/web/lib/echarts-theme.ts`) that reads CSS custom properties (HSL tokens, see below) and returns an ECharts option fragment (axis/text/split-line colors). Consumed by 5.1/5.2/5.3 per design D7.
3. **No `sheet.tsx` UI primitive** (config panel is a "settings sheet"). `apps/web/components/ui/` has `dialog.tsx` (built on `@radix-ui/react-dialog`, which IS installed) but no `sheet`. Add a shadcn `sheet.tsx` (built on the SAME `@radix-ui/react-dialog` — **no new dep**) OR render the config panel inside the existing `dialog.tsx`. Decision left to coder; prefer adding `sheet.tsx` for the side-panel UX the spec describes.
4. **No `tabs.tsx` UI primitive** (`@radix-ui/react-tabs` is NOT in deps; `accordion` exists instead). The tab bar (4.3) needs add/rename/delete/reorder — build a **custom** tab bar with `button`/`dropdown-menu`/`input` (all present) rather than pulling Radix Tabs. Avoid adding `@radix-ui/react-tabs` unless the coder finds it materially simpler (then add the dep explicitly).
5. **New deps `react-leaflet` + `leaflet`** (and `@types/leaflet` dev) are NOT installed — added in task 5.6 to `apps/web/package.json`.

## Background & Research (real current shapes — coders need no further exploration)

### A. Old widget types & schema — `packages/shared-types/src/apply.ts` lines 84–96 (TO REMOVE)
```ts
export const WIDGET_TYPES = ['msg-rate-chart', 'status-board', 'last-n-messages', 'capacity-gauge', 'sensor-io-stream', 'device-signal'] as const;
export type WidgetType = (typeof WIDGET_TYPES)[number];

export const WidgetConfigSchema = z.object({
  id: z.string(),
  type: z.enum(WIDGET_TYPES),
  title: z.string().optional(),
  config: z.record(z.unknown()).default({}),
  /** Device-signal binding — persisted inside Dashboard.layout JSON (no Prisma column). */
  bindingV2: z.object({ deviceKey: z.string().min(1), metric: z.string().min(1) }).optional(),
});
export type WidgetConfig = z.infer<typeof WidgetConfigSchema>;
```
Barrel: `packages/shared-types/src/index.ts` re-exports via `export * from './apply';` (line 5). Add `export * from './dashboard';` after the new file lands; remove the widget exports from `apply.ts`. **No `dashboard.ts` exists yet.**

### B. Prisma — `packages/db/prisma/schema.prisma`
`Dashboard` (lines 343–351), **TO MODIFY** (drop `layout`, add `tabs`):
```prisma
model Dashboard {
  id        String   @id @default(cuid())
  siteId    String   @unique @map("siteGroupId")
  layout    Json     @default("[]") // react-grid-layout Layout[]   <-- REMOVE
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt
  site Site @relation(fields: [siteId], references: [id], onDelete: Cascade)
}
```
New models to add (design D4):
```prisma
model DashboardTab {
  id          String @id @default(cuid())
  dashboardId String
  name        String
  order       Int
  dashboard   Dashboard         @relation(fields: [dashboardId], references: [id], onDelete: Cascade)
  widgets     DashboardWidget[]
  @@index([dashboardId])
}
model DashboardWidget {
  id     String @id @default(cuid())
  tabId  String
  type   String   // WidgetType
  title  String
  config Json     // typed WidgetConfig (minus layout)
  layout Json     // { lg:{x,y,w,h,minW,minH}, md?:{...} }
  order  Int
  tab    DashboardTab @relation(fields: [tabId], references: [id], onDelete: Cascade)
  @@index([tabId])
}
```
`Dashboard` gains `tabs DashboardTab[]`. **Coordinates confirmed:** `Site.latitude/longitude/address` (lines 222–224), `Building.latitude/longitude` (254–255), `FloorPlan.latitude/longitude` (548–549). **`Device` (lines 441–473) and `Gateway` (498–535) have NO coordinates** — only `canvasNodeId`. `Device.deviceKey` is the `@id`. Note `Device.brokerId @map("siteId")` and `Device.siteId @map("siteGroupId")` column mappings.

### C. Current dashboard router — `packages/api/src/routers/dashboard.ts` (entire file, TO REWRITE)
- `load` (lines 46–115): `orgProcedure` input `{orgId: cuid, siteGroupId: cuid}`; verifies `site.findFirst({where:{id: siteGroupId, project:{orgId: ctx.orgId}}})` → FORBIDDEN if missing; `dashboard.findUnique({where:{siteId: siteGroupId}})`; returns `null` if none; otherwise runs legacy topic→bindingV2 migration (helpers `parseClientIdFromTopic`, `deriveMetricFromTopic`, `writeAudit`) and persists. **All migration logic is removed in 2.1.**
- `save` (lines 120–145): input `{orgId, siteGroupId, layout: widgetSchema[]}`; same FORBIDDEN guard; `dashboard.upsert({where:{siteId}, create/update layout})`.
- Imports: `import type { Prisma } from '@controlai-web/db'`, `import { router, orgProcedure } from '../trpc'`, `import { writeAudit } from '../lib/audit-writer'`.
- Pattern to keep: the `site.findFirst` org-scoping guard before every read/write.

### D. Telemetry router — `packages/api/src/routers/telemetry.ts`
- `recent` (lines 66–106): input `{orgId: cuid, siteId: cuid, topic: string='#', n: int 1..200 =50}` → `{ messages: Array<{id, timestamp: ISO string, topic, payload: unknown}> }`.
- `range` (lines 119–173): input `{orgId, siteId, start: datetime, end: datetime, topic?}` → discriminated union `{available:true, rows: Reading[]} | {available:false, reason:'unprovisioned'|'endpoint-missing'|'error', rows:[]}`. `Reading = {deviceKey?: string; sensorId?: string; value: number; ts: string}`.
- **Note the param skew:** dashboard/device use `siteGroupId`; telemetry uses `siteId`. They are the SAME `Site` row (`siteId` ≡ `siteGroupId`). `useWidgetData` must pass the site id under the `siteId` key to telemetry calls.

### E. Device router — `packages/api/src/routers/device.ts`
- `list` (lines 17–29): input `{orgId: cuid, siteGroupId: cuid, registrationState?, deviceTypeId?, parentDeviceKey?}` → `Device[]` (full Prisma records; each has `deviceKey`, no coords). Use for the config-panel device dropdown: `trpc.device.list.useQuery({ orgId, siteGroupId })`.

### F. Root router — `packages/api/src/root.ts`
`appRouter` registers `telemetry`, `dashboard`, `device` (and `siteGroup` is an alias of `site`). `export type AppRouter = typeof appRouter;` consumed by the web trpc client. No registration changes needed (router name `dashboard` stays).

### G. Live data layer (REUSED, do not rewrite)
- `apps/web/hooks/use-live-telemetry.ts` (1–56): `useLiveTelemetry(deviceKey)` → `LiveTelemetrySnapshot { latest: SignalValue|null; series: SignalValue[]; lastTs: number; isFresh: boolean }`. Per-device zustand selector + 1 Hz freshness tick; uses stable `EMPTY_SERIES`; `isFreshSignal` from `@/lib/live-telemetry/liveness`.
- `apps/web/stores/live-telemetry-store.ts` (1–149): `useLiveTelemetryStore` keyed by `deviceKey`; `signals: Map<string, LiveSignal>`; `LiveSignal { latest: SignalValue; series: SignalValue[] /*cap 60*/; lastTs; unit? }`; `SignalValue = {ts:number; value:number}` (from canvas-store); actions `ingestReading/ingestRaw/reset/getLatest/getSeries/getRawLog`; constants `SERIES_CAP=60`, `RAW_CAP=500`, `AGGREGATE_THROTTLE_MS=200`; `useLiveTelemetryAggregate` → `{anyFresh, windowCount}`. Map-widget per-site online/offline aggregation can build on `signals` + freshness.

### H. Current frontend dashboard surface — `apps/web/components/dashboard/`
- `dashboard-grid.tsx` (1–213, REBUILD): `ResponsiveGridLayout` from react-grid-layout; breakpoints `{lg:1200, md:768}`, cols `{lg:12, md:6}`, rowHeight 60; drag handle `.drag-handle`; resize gated by `isReadOnly`; calls `trpc.dashboard.load.useQuery({orgId, siteGroupId})` + `trpc.dashboard.save.useMutation()`; per-type size logic; `WidgetContent` switch (lines 197–212) routing each old type. Props: `{ orgId; siteGroupId; instanceId?; siteId?; isReadOnly? }`.
- `widget-wrapper.tsx` (1–53, REBUILD): header drag handle (GripVertical) + title + remove (X) gated by `isReadOnly`. Props `{ title; onRemove; children; className?; isReadOnly? }`. **Add a settings button + loading skeleton in 4.4.**
- `add-widget-dialog.tsx` (1–99, REBUILD): renders `WIDGET_TYPES` via `WIDGET_META` (label/description/emoji); creates config with `crypto.randomUUID()`. Rebuild to source from `WIDGET_DEFINITIONS` + lucide icons.
- `widgets/` (DELETE in 6.2): `msg-rate-chart.tsx`, `status-board.tsx`, `last-n-messages.tsx`, `capacity-gauge.tsx`, `sensor-io-stream.tsx`, `device-signal.tsx` + `widgets/__tests__/{msg-rate-chart,status-board,last-n-messages,device-signal}.test.tsx`.
- ECharts usage example (`widgets/msg-rate-chart.tsx` ~119): `import ReactECharts from 'echarts-for-react'; <ReactECharts option={option} style={{height:'100%',width:'100%'}} notMerge={false} lazyUpdate />`. No theme handling today.

### I. Page — `apps/web/app/(app)/orgs/[orgId]/projects/[projectId]/sites/[siteId]/dashboard/page.tsx` (1–50, UPDATE in 6.1)
Server component. `params: Promise<{orgId, projectId, siteId}>`. Redirects to `/sign-in` when no session; redirects to projects when not a member; `isReadOnly = membership.role === 'MEMBER'`. Renders:
```tsx
<DashboardGrid orgId={orgId} siteGroupId={siteId} instanceId={instanceId} siteId={siteId} isReadOnly={isReadOnly} />
```

### J. Design tokens — `apps/web/app/globals.css` (HSL tokens used as `hsl(var(--token))`)
Light `:root` / Dark `.dark` (key tokens): `--background`, `--foreground`, `--card`, `--muted`, `--muted-foreground`, `--primary`, `--border`, `--destructive`, `--ring`, `--radius:0.5rem`. Widgets must use these (no hardcoded hex; ECharts theme reads them per D7). UI primitives available in `apps/web/components/ui/`: button, dialog, dropdown-menu, select, input, label, badge, skeleton, table, card, command, popover, separator, tooltip, form, accordion. **Missing: sheet, tabs** (see Pre-flight gaps).

### K. Conventions
- Zustand: `create<State>((set, get) => ({...}))`, immutable Map clone before `set`. Example: `apps/web/stores/canvas-store.ts`, `live-telemetry-store.ts`.
- Vitest: apps/web `vitest run` (jsdom, setup `apps/web/vitest.setup.ts` with `@testing-library/jest-dom/vitest` + `cleanup`); packages/api `vitest run` (node, globals). Mock `echarts-for-react` and tRPC with `vi.mock`; assert via `data-testid`. Example: `apps/web/components/dashboard/widgets/__tests__/msg-rate-chart.test.tsx`.
- No external research files were needed (all stack libs already in repo; Leaflet/OSM is keyless). If a coder needs react-leaflet v4 + React 19/Next 15 SSR specifics, spawn a researcher with `SAVE TO: .slash/workspace/research/spec-add-dashboard-widget-system-react-leaflet.md` and cite it here.

## Design / UI note (Interface-Designer)

- `.slash/design/DESIGN.md` **EXISTS** but its scope is the **canvas / broker-node / sites-panel** experience (binding-status badges, multi-site mapping). It does **not** define a visual language for dashboard widgets, gauges, charts, the config sheet, or the tab bar.
- The spec mandates "re-skin all widgets to the existing controlai-web design system (Radix/shadcn + Tailwind HSL tokens + dark mode); sdi_oc neumorphism is not ported."
- **Recommendation (mad-agent's call):** Phases 1–4 (types, persistence, router, architecture, shell scaffolding) need **no** design round — they are typed/data plumbing. Before/around **Phase 5 (widget styling)** and **4.6 (config panel) / 4.3 (tab bar)**, an **Interface-Designer round is advisable** to lock: widget header/empty/loading/error states, gauge & alert severity color mapping onto HSL tokens, ECharts dark-mode palette, and the settings-sheet layout. This is **non-blocking** for kicking off Phases 1–3; coders can apply existing tokens as a baseline if no design round is run.

## Testing Plan (TDD — author these tests in their phase BEFORE/with the implementation)

- [ ] `7-4-router`: dashboard load/save round-trip test in `packages/api/src/routers/__tests__/dashboard.test.ts` (node env) — load with no dashboard creates a default empty tab; save then load returns identical tabs+widgets (order, typed config, per-breakpoint layout); invalid widget `config` falls back to registry default. Write WITH Phase 2.
- [ ] `7-4-registry`: shared-types test `packages/shared-types/src/__tests__/dashboard.test.ts` — every `WidgetType` has a `WIDGET_DEFINITIONS` entry (exhaustiveness via `Object.keys` length == union members); `safeParseWidgetConfig` returns registry `defaultConfig` on malformed input and the parsed config on valid input. Write WITH Phase 1.
- [ ] `7-4-widget-data`: `apps/web/hooks/__tests__/use-widget-data.test.tsx` (jsdom) — single-binding path surfaces `useLiveTelemetry` latest/series; multi-binding hybrid merges `telemetry.range` backfill + live append without duplicates; `available:false` yields history-unavailable state; no-binding yields empty state; asserts NO fabricated points. Mock trpc + store. Write WITH Phase 3 (3.3).
- [ ] `7-4-alert`: `apps/web/components/dashboard/widgets/__tests__/alert-indicator-widget.test.tsx` — rule evaluation for each operator (`> >= < <= == !=`), severity surfacing, breach list ordering, empty state when no breaches. Write WITH 5.5.

## Implementation Plan (dependency-ordered, mirrors tasks.md)

### Section 1 — Foundation (shared-types, registry, persistence)
- [ ] `1-1`: Create `packages/shared-types/src/dashboard.ts` — `WidgetType = 'sensor-graph'|'gauge'|'numeric-display'|'data-table'|'map'|'alert-indicator'`; `WidgetConfigBase {title: string; refreshInterval: number}`; discriminated `WidgetConfig` (one variant per type) with `bindings: {deviceKey:string; metric:string}[]` on the data-bound variants (sensor-graph/data-table multi; gauge/numeric-display single via `bindings[0]`); alert variant carries `rules: {deviceKey;metric;operator:'>'|'>='|'<'|'<='|'=='|'!=';threshold:number;severity:'critical'|'high'|'medium'|'low'}[]`; map variant carries `center/zoom`.
- [ ] `1-2`: In the same file, `WidgetDefinition<C>` (`{type; label; description; icon; defaultSize:{w,h}; minSize:{w,h}; defaultConfig: C}`) + mapped-type `WIDGET_DEFINITIONS: { [K in WidgetType]: WidgetDefinition<Extract<WidgetConfig,{type:K}>> }`. (Icon as a string key here; the runtime lucide component map lives in 3.1 to keep shared-types React-free.)
- [ ] `1-3`: Zod `widgetConfigSchema = z.discriminatedUnion('type', [...])` + `safeParseWidgetConfig(input, type)` helper returning `WIDGET_DEFINITIONS[type].defaultConfig` on failure.
- [ ] `1-4`: Remove `WIDGET_TYPES`/`WidgetType`/`WidgetConfig`/`WidgetConfigSchema`/`bindingV2` from `apply.ts`; add `export * from './dashboard';` to `index.ts`; fix any `apply.ts` internal references.
- [ ] `1-5`: Edit `packages/db/prisma/schema.prisma` — add `DashboardTab` + `DashboardWidget` (per Background B), add `tabs DashboardTab[]` to `Dashboard`, remove `layout`.
- [ ] `1-6`: `prisma generate` + create migration; verify it DROPs `layout` and CREATEs both tables with `@@index` and `onDelete: Cascade`.

### Section 2 — API (dashboard router) — depends on Section 1
- [ ] `2-1`: Rewrite `load` → fetch dashboard with `include:{tabs:{orderBy:{order:'asc'}, include:{widgets:{orderBy:{order:'asc'}}}}}`; if no dashboard or zero tabs, create dashboard + a default tab `{name:'Overview', order:0}`; return `{id, tabs:[{id,name,order,widgets:[{id,type,title,config,layout,order}]}]}`. Delete `legacyBindingSchema`/`bindingV2Schema`/`parseClientIdFromTopic`/`deriveMetricFromTopic`/`writeAudit` migration path. Keep the `site.findFirst` org guard.
- [ ] `2-2`: Rewrite `save` input `{orgId, siteGroupId, tabs:[{id?,name,order, widgets:[{id?,type,title,config,layout,order}]}]}`; validate each widget `config` with `widgetConfigSchema` (reject/fallback per design); inside `ctx.prisma.$transaction`: upsert `Dashboard` by `siteId`, delete tabs/widgets not present (cascade), upsert remaining tabs + widgets with order. Keep org guard.
- [ ] `2-3`: Grep + update callers/types of `trpc.dashboard.load/save` and any imported old `WidgetConfig` types (these now resolve through the new shared-types; fix breakages).

### Section 3 — Architecture (runtime registry, dispatcher, data hook, state) — depends on Sections 1–2
- [ ] (helper) Create `apps/web/lib/assert-never.ts` and `apps/web/lib/echarts-theme.ts` (see Pre-flight gaps 1–2).
- [ ] `3-1`: `apps/web/components/dashboard/widget-registry.ts` — re-export `WIDGET_DEFINITIONS` and map each `WidgetType` → `{ component: React.ComponentType<WidgetProps>, icon: LucideIcon }`. Use `React.lazy`/direct imports of the widget components from Section 5 (build order: scaffold registry with `placeholder-widget` 5.8 first so it compiles, then fill real components as they land).
- [ ] `3-2`: `apps/web/components/dashboard/widget-renderer.tsx` — `switch(widget.type)` returning each component with narrowed config, `default: return assertNever(widget)`. No `as any`. Unconfigured (no bindings/rules) → `PlaceholderWidget`.
- [ ] `3-3`: `apps/web/hooks/use-widget-data.ts` — single-binding: `useLiveTelemetry(bindings[0].deviceKey)`; multi-binding: for each binding hybrid-load history (`trpc.telemetry.range`/`recent`, passing site id as `siteId`) then append store live points (dedupe by `ts`); expose `{ series, rows, isLoading, isEmpty, historyUnavailable }`. Never fabricate data.
- [ ] `3-4`: `apps/web/stores/dashboard-store.ts` (zustand) — state `{ tabs, activeTabId, editMode, dirty }` + actions `setActiveTab/addTab/renameTab/deleteTab(guard ≥1)/reorderTabs/addWidget/removeWidget/updateWidgetConfig/updateWidgetLayout/load/save`; `~800ms` debounced `save` on layout/config mutations (debounce util or `setTimeout` ref).

### Section 4 — Layout shell — depends on Section 3
- [ ] `4-4`: Rebuild `widget-wrapper.tsx` — header: drag handle (`.drag-handle`, hidden when read-only), title, settings button (opens config panel), remove button; content area; `Skeleton` loading state. Props extend with `onOpenSettings`, `isLoading`.
- [ ] `4-5`: Rebuild `add-widget-dialog.tsx` — palette generated from `WIDGET_DEFINITIONS` (label/description/lucide icon/default size); on add, create widget with `crypto.randomUUID()` + registry `defaultConfig` + `defaultSize` layout; calls store `addWidget`.
- [ ] `4-6`: Create `apps/web/components/dashboard/config/widget-config-panel.tsx` — sheet (new `ui/sheet.tsx` or `ui/dialog.tsx`); common fields (title, refreshInterval); per-type fields via switch (+ `assertNever`); device dropdown from `trpc.device.list.useQuery({orgId, siteGroupId})` + free-text metric input; editable multi-binding list (add/remove rows) for sensor-graph/data-table; alert rule editor for alert-indicator; map center/zoom for map. Persists via store `updateWidgetConfig`.
- [ ] `4-3`: Create `apps/web/components/dashboard/tab-bar.tsx` — custom tab bar (button + dropdown-menu + inline input); add/rename/delete(guard last)/reorder; wired to store; read-only hides mutating controls.
- [ ] `4-1`: Rebuild `dashboard-grid.tsx` — multi-tab `ResponsiveGridLayout` (keep breakpoints `{lg:1200,md:768}`, cols `{lg:12,md:6}`, rowHeight 60); per-tab independent layout from store; lazy-mount + keep-alive tabs; inactive tabs `visibility:hidden; position:absolute` (NOT `display:none`); RAF re-measure on activation; memoized children arrays; renders `WidgetRenderer` inside `WidgetWrapper`; mounts `TabBar` + `AddWidgetDialog` + `WidgetConfigPanel`.
- [ ] `4-2`: In `dashboard-grid.tsx`, edit-mode toggle binds `isDraggable`/`isResizable` (react-grid-layout v2 `dragConfig.enabled`/`resizeConfig.enabled`); `isReadOnly` forces edit off and hides add/remove/settings.

### Section 5 — Widgets (real data, design-system skinned) — depends on Section 3
- [ ] `5-8`: `placeholder-widget.tsx` — unconfigured state + "Configure" action (opens settings). (Build FIRST — unblocks registry 3.1.)
- [ ] `5-1`: `gauge-widget.tsx` — ECharts gauge, min/max threshold color zones from config, single-binding live value via `useWidgetData`; dark-mode via `echarts-theme`.
- [ ] `5-2`: `numeric-display-widget.tsx` — large value + trend arrow + sparkline from live series; no-data state.
- [ ] `5-3`: `sensor-graph-widget.tsx` — ECharts line/area/bar, one series per binding, hybrid history+live via `useWidgetData`, time-range selector, `notMerge`+`lazyUpdate`, `sampling:'lttb'`, `animationDuration:0` on live, history-unavailable state.
- [ ] `5-4`: `data-table-widget.tsx` — `ui/table` sortable/paginated readings across bindings, relative timestamps, hybrid data, empty state.
- [ ] `5-5`: `alert-indicator-widget.tsx` — evaluate config `rules` against live store readings client-side, list active breaches (severity badge/device/metric/value/time), empty state.
- [ ] `5-6`: Map provider abstraction — `apps/web/components/dashboard/widgets/map/types.ts` (`MapWidgetProps {center, zoom, markers:[{id,lat,lng,label,status,kind}], onMarkerClick?}`), `MapProvider` context, `LeafletMapProvider` (`react-leaflet` + OSM tiles, loaded via `next/dynamic` `ssr:false`, Leaflet CSS imported once). Add `react-leaflet` + `leaflet` (+ `@types/leaflet` dev) to `apps/web/package.json`.
- [ ] `5-7`: `map-widget.tsx` — markers from `Site`/`Building` lat/lng (via trpc), per-site device online/offline aggregation from live store + freshness, hover info; consumes default provider. ('use client'.)

### Section 6 — Page wiring & removal — depends on Sections 4–5
- [ ] `6-1`: Update `.../sites/[siteId]/dashboard/page.tsx` to mount the new multi-tab grid (pass `orgId`, `siteGroupId={siteId}`, `isReadOnly`); drop `instanceId`/`siteId` props no longer used by the grid (verify).
- [ ] `6-2`: Delete `widgets/{msg-rate-chart,status-board,last-n-messages,capacity-gauge,sensor-io-stream,device-signal}.tsx` + `widgets/__tests__/*` for them.
- [ ] `6-3`: Grep for old `WIDGET_TYPES` string values + deleted component names; remove dead imports/types (incl. `use-site-inbound` usage only if now orphaned — verify before deleting shared hooks).

### Section 7 — Verification
- [ ] `7-1`: `lsp_diagnostics` clean on all changed files; confirm zero `as any`/`@ts-ignore` in renderer/panel/registry.
- [ ] `7-2`: `pnpm typecheck` + `pnpm build` (shared-types, db, api, web) pass.
- [ ] `7-3`: `pnpm lint` passes.
- [ ] `7-4-registry` / `7-4-widget-data` / `7-4-alert` / `7-4-router`: `pnpm test` green (see Testing Plan).
- [ ] `7-5`: Manual/E2E sanity — add tabs, add each widget type, configure binding, drag/resize, reload → layout restored; dark-mode render check.
- [ ] `7-6`: `openspec validate add-dashboard-widget-system --strict` passes.

## Delegation Notes

### Batch 1 (parallel — Foundation; no shared files)
- [ ] Coder A — `1-1`,`1-2`,`1-3`,`1-4` + test `7-4-registry` → files: `packages/shared-types/src/dashboard.ts` (new), `packages/shared-types/src/apply.ts`, `packages/shared-types/src/index.ts`, `packages/shared-types/src/__tests__/dashboard.test.ts` (new).
- [ ] Coder B — `1-5`,`1-6` → files: `packages/db/prisma/schema.prisma` + generated `packages/db/prisma/migrations/**` (+ run prisma generate).

### Batch 2 (after Batch 1 — API)
- [ ] Coder C — `2-1`,`2-2`,`2-3` + test `7-4-router` → files: `packages/api/src/routers/dashboard.ts`, `packages/api/src/routers/__tests__/dashboard.test.ts` (new). (Needs new shared-types + Prisma client from Batch 1.)

### Batch 3 (after Batch 2 — Architecture + leaf primitives; parallel, disjoint files)
- [ ] Coder D — helpers + `3-3` + test `7-4-widget-data` → files: `apps/web/lib/assert-never.ts` (new), `apps/web/lib/echarts-theme.ts` (new), `apps/web/hooks/use-widget-data.ts` (new), `apps/web/hooks/__tests__/use-widget-data.test.tsx` (new).
- [ ] Coder E — `3-4` → files: `apps/web/stores/dashboard-store.ts` (new).
- [ ] Coder F — UI primitives → files: `apps/web/components/ui/sheet.tsx` (new, on `@radix-ui/react-dialog`). (Optional `tabs.tsx` only if 4.3 coder requests it.)

### Batch 4 (after Batch 3 — Widgets; highly parallel, one file each)
- [ ] Coder G — `5-8` then `3-1`,`3-2` → files: `apps/web/components/dashboard/widgets/placeholder-widget.tsx` (new), `apps/web/components/dashboard/widget-registry.ts` (new), `apps/web/components/dashboard/widget-renderer.tsx` (new). (Owns registry/dispatcher; references other widgets by import only.)
- [ ] Coder H — `5-1`,`5-2` → files: `apps/web/components/dashboard/widgets/gauge-widget.tsx`, `numeric-display-widget.tsx` (new).
- [ ] Coder I — `5-3`,`5-4` → files: `apps/web/components/dashboard/widgets/sensor-graph-widget.tsx`, `data-table-widget.tsx` (new).
- [ ] Coder J — `5-5` + test `7-4-alert` → files: `apps/web/components/dashboard/widgets/alert-indicator-widget.tsx` (new) + its `__tests__`.
- [ ] Coder K — `5-6`,`5-7` → files: `apps/web/components/dashboard/widgets/map/**` (new), `apps/web/components/dashboard/widgets/map-widget.tsx` (new), `apps/web/package.json` (add react-leaflet/leaflet — SOLE owner of package.json this batch).

### Batch 5 (after Batches 3–4 — Shell; mostly disjoint, grid integrates last)
- [ ] Coder L — `4-4` → `apps/web/components/dashboard/widget-wrapper.tsx`.
- [ ] Coder M — `4-5` → `apps/web/components/dashboard/add-widget-dialog.tsx`.
- [ ] Coder N — `4-6` → `apps/web/components/dashboard/config/widget-config-panel.tsx` (new).
- [ ] Coder O — `4-3` → `apps/web/components/dashboard/tab-bar.tsx` (new).
- [ ] Coder P — `4-1`,`4-2` → `apps/web/components/dashboard/dashboard-grid.tsx` (integrates L/M/N/O — runs LAST in this batch).

### Batch 6 (after Batch 5 — Page wiring + removal; single coder to avoid cross-file races)
- [ ] Coder Q — `6-1`,`6-2`,`6-3` → files: `apps/web/app/(app)/orgs/[orgId]/projects/[projectId]/sites/[siteId]/dashboard/page.tsx`, delete `apps/web/components/dashboard/widgets/{old six}.tsx` + their `__tests__`, plus any dead-reference cleanups surfaced by grep.

### Batch 7 (Verification — single pass)
- [ ] Coder R — `7-1`..`7-6` (run diagnostics/typecheck/build/lint/test/validate; fix-forward small breakages or report).

### Dependencies
1 → 2 (API needs new types + Prisma client). 1+2 → 3 (hook/store/registry need types & router shapes). 3 → 4 (shell consumes store/renderer/registry). 3 → 5 (widgets consume `useWidgetData`/theme/assertNever). 5.8 precedes 3.1/3.2 (registry needs a compiling component set). 4+5 → 6 (page mounts the finished grid; removal after new code lands). 6 → 7.

### Risk Areas
- **Param skew** (`siteId` vs `siteGroupId`): `useWidgetData` must pass the site id under `siteId` to telemetry; under `siteGroupId` to device/dashboard. Single most likely runtime bug.
- **Grid width-zero on hidden tabs**: enforce `visibility:hidden;position:absolute` + RAF re-measure (D8) — do NOT use `display:none`.
- **Leaflet SSR**: must be `next/dynamic ssr:false` + client guard; CSS imported once (global) to avoid duplicate-marker-icon bug.
- **`package.json` contention**: only Coder K edits `apps/web/package.json` in Batch 4; Coder F adds no dep (sheet reuses installed `@radix-ui/react-dialog`). If `tabs.tsx` needs `@radix-ui/react-tabs`, fold that dep add into Coder K or serialize.
- **Migration is destructive** (drops `layout`): acceptable per spec; ensure no other code reads `Dashboard.layout` (grep) before deleting the column.
- **Exhaustiveness**: every `switch` over `WidgetType` (renderer, config panel) must end in `assertNever` so adding a 7th type fails compilation, not silently renders nothing.

## Done Criteria
- [ ] All `todos` in frontmatter are `status: done` and matching body checklists are `[x]`.
- [ ] `pnpm typecheck`, `pnpm lint`, `pnpm build`, `pnpm test` all pass; `lsp_diagnostics` clean; no `as any`/`@ts-ignore` in renderer/panel/registry.
- [ ] `openspec validate add-dashboard-widget-system --strict` passes.
- [ ] OpenSpec tasks 1.1–7.6 in `tasks.md` checked.
- [ ] Manual sanity (7.5): tabs add/rename/delete/reorder; each of the six widget types renders real data or an explicit empty/no-data/history-unavailable state (never fabricated data); drag/resize persists across reload; dark mode verified.

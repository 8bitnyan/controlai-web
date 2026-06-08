## 1. Foundation — shared types, registry, persistence schema

- [x] 1.1 In `packages/shared-types/src/dashboard.ts` (new), define `WidgetType`
  string-literal union (`sensor-graph`, `gauge`, `numeric-display`, `data-table`,
  `map`, `alert-indicator`), `WidgetConfigBase {title; refreshInterval}`, and the
  discriminated-union `WidgetConfig` variants (one per type) with a
  `bindings: {deviceKey:string; metric:string}[]` field where applicable
- [x] 1.2 Define `WidgetDefinition<C>` and the mapped-type registry
  `WIDGET_DEFINITIONS: { [K in WidgetType]: WidgetDefinition<Extract<WidgetConfig,{type:K}>> }`
  with label/description/icon/defaultSize/minSize/defaultConfig per type
- [x] 1.3 Add a Zod `z.discriminatedUnion('type', ...)` schema for `WidgetConfig`
  plus a safe-parse helper that falls back to registry `defaultConfig`
- [x] 1.4 Replace the old `WIDGET_TYPES`/`WidgetConfigSchema` in
  `packages/shared-types/src/apply.ts` (remove old widget type strings + `bindingV2`)
  and update all exports/imports that referenced them
- [x] 1.5 Prisma: in `packages/db/prisma/schema.prisma` add `DashboardTab` and
  `DashboardWidget` models (per design D4), add `tabs DashboardTab[]` to
  `Dashboard`, remove `Dashboard.layout`; generate the migration
- [x] 1.6 Run `prisma generate`; verify the migration drops `layout` and creates the
  two tables with indexes and cascade deletes

## 2. API — dashboard router rewrite

- [x] 2.1 Rewrite `packages/api/src/routers/dashboard.ts` `load` to return
  `{id, tabs:[{id,name,order, widgets:[{id,type,title,config,layout,order}]}]}`,
  creating a default empty tab when none exist; remove legacy binding migration
- [x] 2.2 Rewrite `save` to accept `{orgId, siteGroupId, tabs:[...]}` and
  transactionally upsert dashboard + replace tabs/widgets; validate widget `config`
  with the discriminated-union schema
- [x] 2.3 Update any callers/types of the dashboard router to the new shapes

## 3. Architecture — registry runtime, dispatcher, data hook, state

- [x] 3.1 Create `apps/web/components/dashboard/widget-registry.ts` mapping each
  `WidgetType` to its React component + lucide icon (re-exported from shared registry)
- [x] 3.2 Create `WidgetRenderer` dispatcher with exhaustive `switch` + `assertNever`,
  narrowing config per type with no `as any`; render placeholder for unconfigured
- [x] 3.3 Create `apps/web/hooks/use-widget-data.ts`: single-binding path via
  `useLiveTelemetry(deviceKey)`; multi-binding hybrid path via
  `trpc.telemetry.range`/`recent` backfill + live append; no mock data; expose
  loading/empty/history-unavailable states
- [x] 3.4 Create dashboard state management (tabs + widgets + edit mode + unsaved
  changes) with actions: setActiveTab, addTab, renameTab, deleteTab (guard last),
  reorderTabs, addWidget, removeWidget, updateWidgetConfig, updateWidgetLayout,
  load/save; debounce (~800ms) layout persistence

## 4. Layout shell — multi-tab grid, wrapper, palette, config panel

- [x] 4.1 Rebuild `dashboard-grid.tsx` as a multi-tab `react-grid-layout` shell:
  per-tab independent layout, lazy-mount + keep-alive tabs, inactive tabs hidden via
  `visibility:hidden; position:absolute` (not `display:none`), RAF re-measure on
  activation, memoized children
- [x] 4.2 Edit-mode toggle wiring `dragConfig.enabled`/`resizeConfig.enabled`;
  read-only gating disables drag/resize/add/remove
- [x] 4.3 Tab bar UI: add/rename/delete/reorder tabs (Radix/shadcn)
- [x] 4.4 Rebuild `widget-wrapper.tsx`: header (drag handle, title, settings button,
  remove button), content area, loading skeleton
- [x] 4.5 Rebuild `add-widget-dialog.tsx` (palette) generated from `WIDGET_DEFINITIONS`
  (label/description/icon/default size)
- [x] 4.6 Create `config/widget-config-panel.tsx`: common fields (title,
  refreshInterval) + per-type fields; device dropdown from `trpc.device.list` +
  free-text metric; editable multi-binding list for multi-binding widgets

## 5. Widgets — six real-data widgets (design-system skinned)

- [x] 5.1 `gauge-widget.tsx` — ECharts gauge, min/max threshold color zones, single
  binding live value; dark-mode theme
- [x] 5.2 `numeric-display-widget.tsx` — large value + trend + sparkline from live
  series; no-data state
- [x] 5.3 `sensor-graph-widget.tsx` — ECharts line/area/bar, one series per binding,
  hybrid history+live via `useWidgetData`, time-range selector, `notMerge`+`lazyUpdate`,
  history-unavailable state
- [x] 5.4 `data-table-widget.tsx` — sortable/paginated readings across bindings,
  relative timestamps, hybrid data
- [x] 5.5 `alert-indicator-widget.tsx` — config rules `{deviceKey,metric,operator,
  threshold,severity}`, evaluate live readings client-side, list active breaches,
  empty state
- [x] 5.6 Map provider abstraction: `MapWidgetProps` contract + `MapProvider` context
  + `LeafletMapProvider` (`react-leaflet` + OSM, `next/dynamic` ssr:false, Leaflet
  CSS once); add `react-leaflet`+`leaflet` deps
- [x] 5.7 `map-widget.tsx` — markers from `Site`/`Building` lat/lng, per-site device
  online/offline aggregation from live store, hover info; uses default provider
- [x] 5.8 `placeholder-widget.tsx` — unconfigured state with configure action

## 6. Page wiring & removal of old widgets

- [x] 6.1 Update the site dashboard page
  (`.../sites/[siteId]/dashboard/page.tsx`) to mount the new multi-tab grid with
  `orgId`/`siteGroupId` and read-only gating
- [x] 6.2 Delete the six old widget components (`msg-rate-chart`, `status-board`,
  `last-n-messages`, `capacity-gauge`, `sensor-io-stream`, `device-signal`) and any
  now-dead imports/types
- [x] 6.3 Remove dead references throughout (grep for old `WIDGET_TYPES` values and
  removed component names)

## 7. Verification

- [x] 7.1 `lsp_diagnostics` clean on all changed files (no `as any`/ts-ignore)
- [x] 7.2 Typecheck + build pass for `apps/web` and affected packages
- [x] 7.3 Lint passes
- [x] 7.4 Unit tests for: registry exhaustiveness/config safe-parse, `useWidgetData`
  hybrid+empty paths, alert rule evaluation, dashboard load/save round-trip
- [ ] 7.5 Manual/E2E sanity: add tabs, add each widget type, configure binding,
  drag/resize, reload → layout restored; dark-mode render check
- [x] 7.6 `openspec validate add-dashboard-widget-system --strict` passes

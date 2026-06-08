## Context

`sdi_oc` has a mature dashboard widget system (typed registry, renderer
dispatcher, per-widget config panel, multi-tab layouts, 7 widget types) built on
the same core stack controlai-web already uses (Next.js + React 19, tRPC v11,
react-grid-layout v2, echarts/echarts-for-react, Zustand, Radix/shadcn). We are
porting the **concept** — not the code verbatim — and rewiring its data layer to
controlai-web's existing telemetry infrastructure.

Key divergences between source and target that this design resolves:

| Concern | sdi_oc (source) | controlai-web (target) |
| --- | --- | --- |
| Live data | own SSE endpoint → `Map<"deviceId:sensorKey", reading>` | single per-site SSE → Zustand `live-telemetry-store` keyed by `deviceKey` |
| Binding | `deviceIds[] + sensorKey` | `deviceKey + metric` (`bindingV2`) |
| History | mock generator / SSE buffer | `telemetry.range` / `telemetry.recent` tRPC + 60-pt live series |
| Persistence | server `widgets[]`/`tabs[]` + `dataBinding`/`chartOptions` JSON | single `Dashboard.layout` JSON array (no tabs, no coords) |
| Map | Naver Maps (Korea, API key) | none yet; `Site`/`Building` have lat/lng, devices do not |
| Styling | neumorphism | Radix/shadcn + Tailwind HSL tokens + dark mode |
| Mock data | yes | **no — real data only** |

Confirmed backend facts (verbatim from code):
- `Dashboard` model: `id`, `siteId @unique @map("siteGroupId")`, `layout Json`,
  one-to-one with `Site` (`packages/db/prisma/schema.prisma:343`).
- Coordinates live on `Site.latitude/longitude`, `Building.latitude/longitude`,
  `FloorPlan.latitude/longitude` (Float?). **`Device` and `Gateway` have none.**
- `telemetry.recent` input `{orgId, siteId, topic='#', n<=200}` → `{messages:[{id,timestamp,topic,payload}]}`.
- `telemetry.range` input `{orgId, siteId, start, end, topic?}` → discriminated
  union `{available:true, rows: Reading[]} | {available:false, reason, rows:[]}`;
  `Reading = {deviceKey?, sensorId?, value:number, ts:string}`.
- `device.list` input `{orgId, siteGroupId, ...filters}` → `Device[]` (has
  `deviceKey`, no coordinates).
- `useLiveTelemetry(deviceKey)` → `{latest:SignalValue|null, series:SignalValue[], lastTs, isFresh}`;
  `SignalValue = {ts:number, value:number}`; freshness window 30s (shared constant).
- dashboard/device procedures use `orgId + siteGroupId`; telemetry uses `orgId + siteId`
  (same `Site` model — `siteId`≡`siteGroupId`).
- Workspace packages: `@controlai-web/shared-types`, `@controlai-web/api`, `@controlai-web/db`.

## Goals / Non-Goals

**Goals**
- Type-safe, extensible widget registry + dispatcher (adding a widget = one
  registry entry + one component + one config schema; exhaustiveness enforced).
- Per-widget config panel driven by the registry; device-dropdown + metric binding.
- Multi-tab dashboards with independent per-tab grids, edit mode, durable
  persistence of tabs + typed config + grid coordinates.
- Six real-data widgets re-skinned to the app design system.
- Swappable map provider defaulting to Leaflet/OSM.

**Non-Goals**
- No control-panel widget (no device-command backend).
- No multiple dashboards per site, no dashboard sharing/permissions, no templates.
- No mock/synthetic data.
- No new telemetry transport (reuse the single existing SSE + tRPC history).
- No metric-enumeration API (metric is free-text in this change).

## Decisions

### D1. Typed registry with mapped-type exhaustiveness
`WidgetType` is a string-literal union. `WidgetConfig` is a discriminated union on
`type` extending `WidgetConfigBase {title; refreshInterval}`. The registry is a
mapped type `{ [K in WidgetType]: WidgetDefinition<Extract<WidgetConfig,{type:K}>> }`
so every type must have an entry and the compiler narrows config for free.
`WidgetRenderer` switches on `type` with an `assertNever(default)` to guarantee
exhaustiveness — **no `as any`** in renderer or panel.
- Alternative: runtime registration map → rejected (loses compile-time exhaustiveness).

### D2. Data hook `useWidgetData`
A single hook adapts the target data layer for widgets:
- Single-binding widgets (`gauge`, `numeric-display`): read `useLiveTelemetry(deviceKey)`
  for latest/series/freshness.
- Multi-binding widgets (`sensor-graph`, `data-table`): accept an array of
  `{deviceKey, metric}`; per binding, hybrid-load history via `telemetry.range`
  (time-ranged) or `telemetry.recent`, then append live points from the store.
- The hook never fabricates data; absence renders placeholder/empty states.
- Binding shape persisted: `bindings: {deviceKey: string; metric: string}[]`
  (single-binding widgets use `bindings[0]`).

### D3. Multi-binding model
`deviceKey + metric` pairs. `sensor-graph` renders one series per binding;
`data-table` groups rows per binding. Config panel manages an editable list of
device(dropdown)+metric(text) pairs.
- Alternative: single binding only → rejected; loses sdi_oc multi-series value.

### D4. Persistence — normalized Prisma tables (migration)
Replace `Dashboard.layout Json` with:
```
model DashboardTab {
  id          String @id @default(cuid())
  dashboardId String
  name        String
  order       Int
  dashboard   Dashboard @relation(fields:[dashboardId], references:[id], onDelete: Cascade)
  widgets     DashboardWidget[]
  @@index([dashboardId])
}
model DashboardWidget {
  id        String @id @default(cuid())
  tabId     String
  type      String          // WidgetType
  title     String
  config    Json            // typed WidgetConfig (minus layout)
  layout    Json            // { lg:{x,y,w,h,minW,minH}, md?:{...} }
  order     Int
  tab       DashboardTab @relation(fields:[tabId], references:[id], onDelete: Cascade)
  @@index([tabId])
}
```
`Dashboard` keeps `id`, `siteId @unique`, timestamps; gains `tabs DashboardTab[]`;
`layout Json` is removed. Migration drops the old column (no legacy data
preservation — BREAKING, accepted). `config` is validated with a Zod
`z.discriminatedUnion('type', ...)`; on parse failure the widget falls back to
the registry `defaultConfig`.
- Alternative: keep one big JSON blob → rejected (user chose proper tables).

### D5. tRPC `dashboard` router rewrite
- `dashboard.load {orgId, siteGroupId}` → `{ id, tabs: [{id,name,order, widgets:[{id,type,title,config,layout,order}]}] }`,
  creating a default empty tab if none exist.
- `dashboard.save {orgId, siteGroupId, tabs:[...]}` → upsert dashboard, diff/replace
  tabs+widgets transactionally. Layout changes from drag/resize are debounced
  (~800ms) client-side before save.
- Legacy `binding`/`bindingV2` topic migration removed.

### D6. Map widget — pluggable provider, Leaflet default
A `MapProvider` context supplies the rendering component; default
`LeafletMapProvider` (`react-leaflet` + OSM tiles, no key). Shared contract
`MapWidgetProps {center, zoom, markers:[{id,lat,lng,label,status,kind}], onMarkerClick?}`.
Markers come from `Site`/`Building` coordinates (real); device live-status is
aggregated per site (online/offline counts) since devices lack coordinates. Naver
or Google can be added later as alternate providers without touching consumers.
- React 19/Next 15: widget is `'use client'`, Leaflet loaded via `next/dynamic`
  `ssr:false`; Leaflet CSS imported once.

### D7. ECharts in resizable grid cells
Use `echarts-for-react` with `autoResize`, `notMerge`+`lazyUpdate` for real-time
`setOption`, rolling window + `sampling:'lttb'`, `animationDuration:0` on live
updates. Register a theme reading CSS custom properties for dark-mode parity.

### D8. Multi-tab grid mounting
Per research: lazy-mount + keep-alive tabs; hide inactive tabs with
`visibility:hidden; position:absolute` (NOT `display:none`) so
`WidthProvider`/ResizeObserver measures non-zero width; re-measure on activation
via `requestAnimationFrame`. Toggle `dragConfig.enabled`/`resizeConfig.enabled`
for edit mode (no component swap). Memoize children arrays.

### D9. Alert widget — client-side rules
Config holds `rules: {deviceKey, metric, operator:'>'|'>='|'<'|'<='|'=='|'!=', threshold:number, severity:'critical'|'high'|'medium'|'low'}[]`.
Widget subscribes to bound signals via the store, evaluates each new reading
against rules, and lists active breaches (severity badge, device, metric, value,
time). No backend.

## Risks / Trade-offs

- **BREAKING data loss**: existing dashboards (old `layout` JSON) are discarded by
  the migration. → Accepted by product decision; document in migration notes.
- **Removing 6 widgets** deletes message-rate/broker/capacity monitors. → Accepted;
  the new sensor-oriented set replaces them.
- **Free-text metric** risks typos/empty widgets. → Mitigated by placeholder/empty
  states + validation that a widget with no resolvable data shows a clear "no data"
  state, not an error.
- **History API may be unprovisioned** (`available:false`). → Time-ranged widgets
  render an explicit "history unavailable" state and still show live series.
- **Leaflet SSR** pitfalls. → `ssr:false` dynamic import + client-only guard.
- **Grid width-zero on hidden tabs**. → `visibility:hidden` technique (D8).

## Migration Plan

1. Add `DashboardTab`/`DashboardWidget` models; remove `Dashboard.layout`. Generate
   Prisma migration (drops column, creates tables). No data backfill (BREAKING).
2. Land new shared-types (registry + discriminated configs) replacing old
   `WIDGET_TYPES`/`WidgetConfig`.
3. Rewrite `dashboard` router load/save for the new schema.
4. Build registry, dispatcher, `useWidgetData`, config panel, multi-tab grid shell.
5. Build the six widgets + Leaflet map provider.
6. Replace the dashboard page wiring; delete the six old widget components.
7. Verify: typecheck, lint, build, tests.

Rollback: revert the migration (recreate `layout Json`, drop new tables) and the
code change set together; no partial state since old/new persistence are disjoint.

## Open Questions

- None blocking. Metric enumeration and a real alerts/command backend are
  explicitly deferred (Non-Goals).

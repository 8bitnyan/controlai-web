# Change: Replace dashboard with a configurable multi-tab monitoring widget system

## Why

The current site dashboard is a fixed set of six purpose-built widgets
(`msg-rate-chart`, `status-board`, `last-n-messages`, `capacity-gauge`,
`sensor-io-stream`, `device-signal`) whose configuration is effectively
hard-coded (`WidgetConfig.config` is an unused `Record<string, unknown>`), with
no per-widget settings UI, no tabs, and grid coordinates that are not durably
persisted. Operators cannot compose their own monitoring views.

We are porting the **proven widget-system architecture** from the `sdi_oc`
project — a typed widget registry, a renderer dispatcher, discriminated-union
per-widget configuration with a settings panel, and multi-tab dashboards — and
adapting its data layer to controlai-web's existing single-subscription
`live-telemetry-store` (`deviceKey + metric`) plus the `telemetry.range` /
`telemetry.recent` history APIs. This gives operators a fully configurable,
real-data monitoring surface.

## What Changes

- **BREAKING — Remove the six existing widgets**: `msg-rate-chart`,
  `status-board`, `last-n-messages`, `capacity-gauge`, `sensor-io-stream`, and
  `device-signal` are deleted along with `WIDGET_TYPES`/`WidgetConfig` in their
  current shape. The monitors they provided are not preserved.
- **Add a typed widget registry** (`WIDGET_DEFINITIONS`) as the single source of
  truth for available widget types, default config, default/min grid size, label,
  description, and icon.
- **Add a `WidgetRenderer` dispatcher** that maps a widget's `type` to its
  component with exhaustive, type-safe narrowing (no `as any`).
- **Add discriminated-union widget configs** + a **config panel** (settings
  sheet) so each widget is configurable, with a device dropdown (from
  `device.list`) + free-text metric input for data binding.
- **Add multi-tab dashboards**: one dashboard per site, many tabs, each tab owns
  an independent react-grid-layout of widgets. Tab add/rename/delete/reorder and
  edit-mode drag/resize.
- **Add six ported widget types** (control-panel intentionally omitted):
  `sensor-graph`, `gauge`, `numeric-display`, `data-table`, `map`,
  `alert-indicator`.
- **Real data only** (no synthetic/mock data): live widgets bind to
  `live-telemetry-store` via `useLiveTelemetry(deviceKey)`; time-ranged widgets
  (`sensor-graph`, `data-table`) use a hybrid of `telemetry.range`/`recent`
  backfill + live append. Empty/placeholder states render when no data.
- **Add a swappable map widget** on `react-leaflet` + OpenStreetMap (no API key)
  behind a thin provider interface; markers are derived from real `Site` /
  `Building` coordinates with per-site live device-status aggregation (devices
  have no coordinates of their own).
- **Add a client-side alert widget** that evaluates per-widget threshold rules
  (`{deviceKey, metric, operator, threshold, severity}`) against live readings.
- **BREAKING — New persistence schema (Prisma migration)**: replace the single
  `Dashboard.layout` JSON array with normalized `DashboardTab` and
  `DashboardWidget` tables (typed config + grid coords per breakpoint), keyed to
  the existing one-`Dashboard`-per-site model. The legacy `layout` JSON and its
  `bindingV2` migration path are removed.
- Re-skin all widgets to the existing controlai-web design system (Radix/shadcn +
  Tailwind HSL tokens + dark mode); the `sdi_oc` neumorphism is not ported.

## Impact

- Affected specs:
  - `dashboard-widgets` (NEW capability)
  - `live-telemetry-views` (MODIFIED — the dashboard live-widget requirement is
    rewritten for the new widget set)
- Affected code:
  - `apps/web/components/dashboard/**` (grid, wrapper, add-widget dialog, all six
    current widgets — replaced)
  - `apps/web/components/dashboard/widgets/**` (new widget components)
  - `apps/web/components/dashboard/config/**` (new config panel)
  - `apps/web/hooks/use-widget-data.ts` (NEW), `apps/web/hooks/use-live-telemetry.ts`
    (reused)
  - `apps/web/stores/live-telemetry-store.ts` (reused; possibly expose metric list)
  - `packages/shared-types/src/apply.ts` (`WIDGET_TYPES`/`WidgetConfig` replaced)
  - `packages/shared-types/src/dashboard.ts` (NEW typed config + registry types)
  - `packages/api/src/routers/dashboard.ts` (load/save rewritten for tabs/widgets)
  - `packages/db/prisma/schema.prisma` (NEW `DashboardTab`, `DashboardWidget`;
    `Dashboard.layout` removed) + migration
  - `apps/web/app/(app)/orgs/[orgId]/projects/[projectId]/sites/[siteId]/dashboard/page.tsx`
  - New dependency: `react-leaflet` + `leaflet`

# Design System: Dashboard Widgets

## System Foundations

This document extends the controlai-web design language to the new multi-tab dashboard widget system. The goal is a data-dense, highly configurable monitoring surface that uses the existing Radix/shadcn and Tailwind HSL tokens. Neumorphism is strictly rejected in favor of the established flat, border-driven aesthetic.

### Depth & Spacing
- **Depth**: Widgets are flat cards using `bg-card` and `border-border`. They do not use heavy shadows.
- **Spacing**: Compact spacing inside widgets. The grid spacing between widgets handles macro-layout. Inside the widget, padding is typically `p-4` for the chrome, but data content extends near the edges or uses `p-2` / `gap-2` for density.
- **Radius**: Standard `var(--radius)` for widget containers.

## Widget Chrome (Anatomy)

Every widget shares a common shell to ensure consistency across the dashboard.

- **Header**: Compact header (height `h-10` or `h-8`).
  - **Drag Handle**: Only visible in Edit Mode. Uses a subtle `grab` cursor and a 6-dot icon (muted).
  - **Title**: `text-sm font-medium`, truncated if too long.
  - **Settings Action**: A gear icon button (ghost, small) to open the config sheet.
  - **Remove Action**: A trash/close icon button (ghost, hover:destructive, small).
- **Content Area**: Fills remaining height. Must handle `overflow-hidden` for charts or `overflow-y-auto` for lists.

## Widget States

Every widget must gracefully handle these four states without breaking the grid:

1. **Loading (Skeleton)**:
   - Visual: `animate-pulse` on a `bg-muted` block, or specific skeleton shapes (e.g., a circle for gauges, lines for tables).
   - Chrome remains visible so the user knows what is loading.
2. **Empty / Unconfigured**:
   - Visual: Centered `text-muted-foreground` with a dashed border inset.
   - Action: A clear "Configure Widget" button that opens the settings sheet.
3. **No Data (Zero State)**:
   - Visual: The widget is configured, but no readings exist yet. Display empty graph axes or a grayed-out placeholder value (`--` or `N/A`) with "Awaiting telemetry..." text.
4. **History Unavailable**:
   - Visual: Relevant to `sensor-graph` and `data-table`. If historical backfill fails (e.g., unprovisioned DB), show a persistent, subtle warning banner (e.g., `bg-accent/50 text-accent-foreground text-xs`) at the top of the content area: "Live data only (History unavailable)".

## ECharts Dark-Mode Palette Mapping

Charts must feel native to the UI, not like embedded external iframes. We map `globals.css` HSL tokens to the ECharts theme object via a shared helper (`apps/web/lib/echarts-theme.ts`).

| ECharts Property | Token Mapping (`hsl(var(--token))`) | Rationale |
| :--- | :--- | :--- |
| `backgroundColor` | `transparent` | Let the `bg-card` from the wrapper show through. |
| `textStyle.color` | `hsl(var(--muted-foreground))` | Axis labels and standard text should not overpower the data. |
| `title.textStyle.color` | `hsl(var(--foreground))` | Chart titles (if used) should be prominent. |
| `axisLine.lineStyle.color` | `hsl(var(--border))` | Subtle axis structure. |
| `splitLine.lineStyle.color` | `hsl(var(--border) / 0.5)` | Very faint grid lines to guide the eye. |
| `tooltip.backgroundColor` | `hsl(var(--popover))` | Native popover feel for tooltips. |
| `tooltip.textStyle.color` | `hsl(var(--popover-foreground))` | Contrast against popover background. |
| `tooltip.borderColor` | `hsl(var(--border))` | Crisp tooltip boundaries. |
| `series.color` (Palette) | `hsl(var(--primary))`, plus variations | Since we don't have an extended data-viz palette, use primary, accent foregrounds, and opacity variations. If multi-series requires distinct hues, we will compute them by rotating the HSL hue of `--primary`. |

## Color Mapping (Alerts & Thresholds)

We map semantic states to existing tokens. **No hardcoded hex values.**

### Alert Severity
- **Critical**: `hsl(var(--destructive))` — Standard red alert.
- **High**: `hsl(var(--destructive) / 0.8)` — Visually slightly softer than Critical, or suggest adding a specific `--warning` token if clarity is poor. (Suggestion: `--warning: 38 92% 50%`).
- **Medium**: `hsl(var(--accent-foreground))` — A strong neutral/highlight, differentiating it from purely destructive items.
- **Low**: `hsl(var(--muted-foreground))` — Informational.

### Gauge Threshold Zones
Gauges map these same concepts to their axis lines:
- Safe: `hsl(var(--muted))` or `hsl(var(--primary) / 0.5)`.
- Warning (High): Mapping to High severity color.
- Danger (Critical): Mapping to Critical severity color.

## Visual Treatment by Widget Type

1. **`sensor-graph`**
   - Clean, axis-minimal ECharts line/area/bar chart.
   - Tooltip snaps to the nearest data point with a vertical crosshair line (`hsl(var(--border))`).
   - No data zoom controls by default (relies on dashboard time ranges).
2. **`gauge`**
   - ECharts gauge. Hides all extraneous details (no inner tick marks, minimal split lines).
   - Large, centered `text-3xl font-mono` value to align with the "Dense tabular data" ethos.
3. **`numeric-display`**
   - Huge typographic value (`text-5xl font-mono tracking-tight`).
   - A tiny sparkline (ECharts line, no axes) at the bottom or background.
   - Trend indicator (arrow up/down) styled with `text-muted-foreground`.
4. **`data-table`**
   - Uses standard shadcn `<Table>`.
   - Extremely dense: `py-1 px-2` cells, `text-xs` or `text-sm`.
   - Sticky header to handle overflow within the grid cell.
5. **`map`**
   - Leaflet container with tiles filtered for dark mode via CSS (e.g., `filter: invert(100%) hue-rotate(180deg) brightness(95%) contrast(90%)` on the `.leaflet-tile-pane`) to avoid needing a custom map provider key while matching the dark theme.
   - Markers use `bg-primary` or severity colors for clustered statuses.
6. **`alert-indicator`**
   - A scrolling list of active breaches.
   - Each row is a compact flex container: `[Severity Badge] [Device] [Metric] [Value] [Time ago]`.
   - Badges use standard shadcn `<Badge variant="destructive">` for criticals, `<Badge variant="outline">` for lows.

## Config Sheet (Settings)

The unified config panel is a standard shadcn `<Sheet>` sliding from the right.

- **Layout**:
  - **Header**: Sheet title ("Configure Widget").
  - **Common Fields**: Widget Title (text input), Refresh Interval (select/number).
  - **Data Bindings Section**:
    - A repeatable field list.
    - Each row: Device Dropdown (combobox of `device.list`) + Metric Name (free-text input) + Delete Action.
    - An "Add Binding" dashed button.
  - **Type-Specific Settings**: E.g., gauge min/max, chart type (line/bar).
  - **Alert Rules Editor**: An expandable section to add threshold rules (`Metric`, `Operator`, `Threshold`, `Severity`).

## Tab Bar & Modes

- **Tab Bar Layout**: Located above the grid. Uses shadcn `<TabsList>` styling natively.
  - **Active Tab**: `bg-background text-foreground shadow-sm`.
  - **Inactive Tab**: `text-muted-foreground hover:bg-muted/50`.
- **Edit Mode vs. Read-Only Mode**:
  - A global toggle (e.g., a "Pencil" button) switches modes.
  - **Read-Only**: Clean chrome. No drag handles, no resize handles. Grid is locked.
  - **Edit Mode**:
    - Widget chrome reveals drag handles (`cursor-grab`).
    - Grid items reveal standard `react-grid-layout` resize handles in the bottom-right corner.
    - Tab bar reveals a "+" button to add tabs, and tabs become reorderable/editable (rename/delete dropdowns).

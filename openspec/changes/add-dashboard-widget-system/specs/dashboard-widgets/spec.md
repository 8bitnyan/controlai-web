## ADDED Requirements

### Requirement: Typed widget registry as single source of truth

The system SHALL define every available dashboard widget type in a single typed
registry (`WIDGET_DEFINITIONS`) that, for each widget type, declares its label,
description, icon, default grid size, minimum grid size, and default
configuration. The set of widget types SHALL be a string-literal union, and the
registry SHALL be a mapped type over that union so that the compiler requires an
entry for every widget type. Widget configuration SHALL be modeled as a
discriminated union on a `type` field extending a common base
(`title`, `refreshInterval`).

#### Scenario: Adding a widget type requires a registry entry
- **WHEN** a developer adds a new value to the widget type union without adding a
  matching registry entry and widget config variant
- **THEN** the TypeScript build SHALL fail due to the mapped-type/exhaustiveness check

#### Scenario: Palette is generated from the registry
- **WHEN** the add-widget UI is opened
- **THEN** it SHALL list exactly the widget types present in `WIDGET_DEFINITIONS`,
  each showing the registry label, description, icon, and default size

#### Scenario: New widget seeded from registry defaults
- **WHEN** an operator adds a widget of a given type
- **THEN** the widget SHALL be created with that type's `defaultConfig` and placed
  using its `defaultSize`/`minSize`

### Requirement: Type-safe widget renderer dispatcher

The system SHALL render widgets through a single dispatcher that maps a widget's
`type` to its component, narrowing the configuration type without unchecked casts.
The dispatcher SHALL be exhaustive over all widget types and SHALL render a
placeholder for an unconfigured widget.

#### Scenario: Each type renders its component
- **WHEN** a widget of type `gauge` is rendered
- **THEN** the dispatcher SHALL render the gauge component with a `GaugeConfig`-typed
  config and no `as any` cast

#### Scenario: Unconfigured widget shows placeholder
- **WHEN** a widget has no resolvable data binding (e.g. no device/metric selected)
- **THEN** the dispatcher SHALL render a placeholder prompting the operator to
  configure the widget

### Requirement: Per-widget configuration panel

The system SHALL provide a configuration panel that lets operators edit a widget's
settings, including the common fields (title, refresh interval) and the
type-specific fields for that widget. Data-binding fields SHALL select a device
from a dropdown populated by the site's device list and SHALL accept a free-text
metric. Saving SHALL update the widget's configuration; the panel SHALL validate
configuration against the widget's schema and fall back to defaults on invalid
persisted config.

#### Scenario: Edit and save widget settings
- **WHEN** an operator opens a widget's config panel, changes its title and binding,
  and saves
- **THEN** the widget SHALL re-render using the updated configuration

#### Scenario: Device dropdown sourced from device list
- **WHEN** the config panel renders a device-binding field
- **THEN** the device options SHALL come from the site's `device.list` and the
  selected device SHALL be stored as its `deviceKey`

#### Scenario: Invalid persisted config falls back to defaults
- **WHEN** a persisted widget config fails schema validation on load
- **THEN** the widget SHALL load with the registry default configuration rather than
  crashing

### Requirement: Multi-tab dashboard with independent per-tab layouts

The system SHALL persist exactly one dashboard per site, containing one or more
tabs, where each tab owns an independent grid layout of widgets. Operators SHALL be
able to add, rename, delete, and reorder tabs, with at least one tab always
present. Switching tabs SHALL preserve each tab's widget layout.

#### Scenario: Each tab has its own layout
- **WHEN** an operator places widgets on Tab A, switches to Tab B, and places
  different widgets there
- **THEN** each tab SHALL retain only its own widgets and their positions when
  switching between tabs

#### Scenario: Cannot delete the last tab
- **WHEN** only one tab remains
- **THEN** the delete-tab action SHALL be unavailable so at least one tab always exists

#### Scenario: Hidden tab grid measures correctly on activation
- **WHEN** an operator switches to a previously inactive tab
- **THEN** that tab's grid SHALL render at the correct width without collapsing to
  zero-width

### Requirement: Edit mode with drag, resize, add, and remove

The system SHALL provide an edit mode in which operators can drag to reposition,
resize, add, and remove widgets within the active tab. Outside edit mode, or for
read-only users, the layout SHALL be locked. Layout changes SHALL be persisted.

#### Scenario: Drag and resize in edit mode
- **WHEN** edit mode is enabled and an operator drags or resizes a widget
- **THEN** the widget's grid coordinates SHALL update and SHALL be persisted

#### Scenario: Read-only users cannot edit
- **WHEN** a read-only user views the dashboard
- **THEN** drag, resize, add, and remove controls SHALL be disabled

### Requirement: Durable persistence of tabs, widget config, and grid coordinates

The system SHALL persist the dashboard's tabs, each widget's type, title, typed
configuration, and grid coordinates in normalized storage keyed to the site's
dashboard. Loading SHALL reconstruct the tabs and widgets; if a dashboard has no
tabs, the system SHALL present a default empty tab. Layout changes SHALL be saved
without requiring a manual save action, debounced to avoid excessive writes.

#### Scenario: Layout survives reload
- **WHEN** an operator arranges widgets across tabs and reloads the page
- **THEN** the same tabs, widgets, configurations, and positions SHALL be restored

#### Scenario: Default tab when empty
- **WHEN** a site's dashboard has no persisted tabs
- **THEN** the dashboard SHALL present one default empty tab ready for widgets

### Requirement: Real-data widget binding via shared telemetry

Dashboard widgets SHALL render only real data. Live single-value widgets SHALL
read from the shared `live-telemetry-store` via `useLiveTelemetry(deviceKey)`.
Time-ranged widgets SHALL load history from the telemetry history API
(`telemetry.range`/`telemetry.recent`) and append live readings from the shared
store. Widgets SHALL NOT generate synthetic or mock data; absence of data SHALL
render an explicit empty/no-data state, and unavailable history SHALL render an
explicit "history unavailable" state.

#### Scenario: Live value reflects shared store
- **WHEN** a bound device receives a fresh reading
- **THEN** the gauge/numeric widget bound to that `deviceKey + metric` SHALL update
  from the shared store

#### Scenario: Time-ranged widget backfills then appends live
- **WHEN** a sensor-graph with a selected time range mounts
- **THEN** it SHALL load historical readings from the history API and then append
  subsequent live readings from the shared store

#### Scenario: No mock data on empty binding
- **WHEN** a widget has a binding with no available readings
- **THEN** it SHALL show a no-data state and SHALL NOT display fabricated values

#### Scenario: History endpoint unavailable
- **WHEN** the history API reports history is unavailable for the site
- **THEN** the widget SHALL show a "history unavailable" state while still rendering
  any live series

### Requirement: Monitoring widget set

The system SHALL provide the following widget types: `sensor-graph` (time-series
line/area/bar over one or more device+metric bindings), `gauge` (single value
against min/max thresholds), `numeric-display` (single value with trend and
sparkline), `data-table` (sortable, paginated readings across one or more
bindings), `map` (geographic markers), and `alert-indicator` (threshold-based
alerts). The control-panel widget SHALL NOT be provided.

#### Scenario: Multi-binding sensor graph
- **WHEN** a `sensor-graph` is configured with multiple `{deviceKey, metric}`
  bindings
- **THEN** it SHALL render one series per binding

#### Scenario: Gauge thresholds
- **WHEN** a `gauge` value crosses configured min/max proportions
- **THEN** the gauge SHALL reflect the corresponding threshold color zone

#### Scenario: Data table across bindings
- **WHEN** a `data-table` is configured with multiple bindings
- **THEN** it SHALL present readings for all bindings with sorting and pagination

### Requirement: Pluggable map widget defaulting to Leaflet/OpenStreetMap

The map widget SHALL render through a swappable map-provider interface whose
default provider uses `react-leaflet` with OpenStreetMap tiles and requires no API
key. Markers SHALL be derived from real `Site` and `Building` coordinates; because
devices have no coordinates, device live status SHALL be aggregated per site
(e.g. online/offline counts). Alternate providers (e.g. Naver, Google) SHALL be
substitutable without changing widget consumers.

#### Scenario: Default Leaflet rendering without API key
- **WHEN** the map widget renders with the default provider
- **THEN** it SHALL display OpenStreetMap tiles and site/building markers without
  requiring any map API key

#### Scenario: Per-site device status aggregation
- **WHEN** a site has devices with live readings
- **THEN** that site's marker SHALL reflect aggregated device online/offline status

#### Scenario: Provider is swappable
- **WHEN** the configured map provider is changed
- **THEN** the map widget SHALL render via the new provider without changes to the
  widget's consuming code

### Requirement: Client-side threshold alert widget

The `alert-indicator` widget SHALL evaluate operator-defined threshold rules,
each specifying a `deviceKey`, `metric`, comparison operator, threshold value, and
severity, against live readings from the shared store, and SHALL list active
breaches with severity, device, metric, value, and time. Alert evaluation SHALL be
entirely client-side with no backend dependency.

#### Scenario: Rule breach produces an alert
- **WHEN** a bound signal's live reading satisfies a rule's operator/threshold
- **THEN** the widget SHALL list an active alert at the rule's severity

#### Scenario: No breach, no alert
- **WHEN** no bound reading satisfies any rule
- **THEN** the widget SHALL show an empty/no-active-alerts state

### Requirement: Widgets conform to the application design system

All dashboard widgets SHALL be rendered using the application's existing
Radix/shadcn components and Tailwind HSL design tokens, including dark-mode
support. The widgets SHALL NOT introduce a separate visual styling system.

#### Scenario: Dark mode parity
- **WHEN** the application is in dark mode
- **THEN** widgets and their charts SHALL render using the application's dark-mode
  tokens

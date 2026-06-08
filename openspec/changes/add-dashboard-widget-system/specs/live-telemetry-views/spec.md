## MODIFIED Requirements

### Requirement: Dashboard live-capable widgets reflect unified live state

Dashboard widgets SHALL render live state from the shared live-telemetry store and
SHALL use the shared freshness contract, so the dashboard agrees with the canvas
and floor plan in real time. Live single-value widgets (e.g. `gauge`,
`numeric-display`) and the live-status portions of other widgets (e.g.
`sensor-graph` live append, `data-table` latest rows, `map` per-site device
status, `alert-indicator` rule evaluation) SHALL read freshness and latest values
from the shared store via the shared `useLiveTelemetry`/freshness window rather
than opening their own subscriptions. Widgets that source historical data from the
telemetry history API SHALL leave that data source unchanged while displaying a
freshness indicator consistent with the shared contract.

#### Scenario: Dashboard agrees with canvas
- **WHEN** a device is live on the canvas
- **THEN** a dashboard widget bound to that device's `deviceKey` SHALL show the same
  live/fresh state using the shared freshness window

#### Scenario: Dashboard liveness without changing historical data sources
- **WHEN** a widget sources historical data from the telemetry history API (TSDB
  range or recent)
- **THEN** its underlying data source SHALL be unchanged but it SHALL display a
  freshness indicator consistent with the shared contract

#### Scenario: No per-widget telemetry subscriptions
- **WHEN** multiple live-capable dashboard widgets are mounted for a site
- **THEN** they SHALL all read the single shared store and SHALL NOT open additional
  telemetry SSE connections

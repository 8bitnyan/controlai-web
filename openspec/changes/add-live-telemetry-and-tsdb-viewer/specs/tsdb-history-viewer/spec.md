## ADDED Requirements

### Requirement: TSDB history viewer tab
The site navigation SHALL include a TSDB (DB viewer) tab that lets operators query historical device readings from the daemon's per-tenant time-series store, filtered by device(s) and time range, rendered as a table and a chart.

#### Scenario: Tab present in site nav
- **WHEN** an operator views a site
- **THEN** a "TSDB" tab is available in the site tab navigation and routes to the site's `/tsdb` page.

#### Scenario: Query by device and range
- **WHEN** the operator selects one or more devices and a time range and runs the query
- **THEN** the viewer calls `telemetry.range` for the site and renders the returned readings in a table and a time-series chart.

#### Scenario: Range bounded by retention
- **WHEN** the operator opens the range picker
- **THEN** preset ranges (e.g. 1h/6h/24h/7d) are offered, bounded by the tenant's configured retention.

### Requirement: Graceful TSDB availability state
The TSDB viewer SHALL distinguish between "no data in the selected range" and "history backend unavailable", and `telemetry.range` SHALL surface that distinction rather than silently returning an empty result for all failures.

#### Scenario: Backend endpoint unavailable
- **WHEN** the daemon's time-series query endpoint is not available (e.g. returns 404)
- **THEN** `telemetry.range` reports an unavailable status
- **AND** the viewer shows an explicit "history unavailable" message naming the daemon dependency, not an empty table.

#### Scenario: Empty range
- **WHEN** the daemon responds successfully with no rows for the selected range
- **THEN** the viewer shows a "no data in range" state distinct from the unavailable state.

#### Scenario: Tenant not provisioned
- **WHEN** the site's broker has no `controlaiTenantId`
- **THEN** the viewer shows that history is unavailable until the site is provisioned.

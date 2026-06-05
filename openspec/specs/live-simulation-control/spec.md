# live-simulation-control Specification

## Purpose
TBD - created by archiving change add-unified-live-signal-sync. Update Purpose after archive.
## Requirements
### Requirement: Global simulation control in the site header

The site-wide simulation start/stop control SHALL be rendered in the shared site header (the title
row of the site layout) so it is available on every tab (Canvas, Dashboard, Devices, Gateways,
Brokers, Floor Plans, TSDB). The control SHALL derive its aggregate state
(`all-running` / `all-stopped` / `mixed`) from the server source of truth (`device.list`) rather
than from any single-tab client store, and SHALL invoke the existing site-group simulation mutation.

#### Scenario: Toggle available on every tab
- **WHEN** an operator is on any tab of a site
- **THEN** the simulation toggle is visible in the header and can start or stop simulation without navigating to the Canvas tab

#### Scenario: Aggregate derived from server truth
- **WHEN** the header toggle computes whether simulation is running
- **THEN** it uses the device list from the server, so the state is correct even on tabs where the canvas store is not populated

#### Scenario: Mixed state indicated
- **WHEN** some devices have simulation enabled and others do not
- **THEN** the header toggle indicates the mixed state

#### Scenario: Site-wide effect preserved
- **WHEN** the operator activates the header toggle
- **THEN** simulation is enabled or disabled for all devices in the site group, matching the prior canvas-only behavior


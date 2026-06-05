# live-telemetry-views Specification

## Purpose
TBD - created by archiving change add-unified-live-signal-sync. Update Purpose after archive.
## Requirements
### Requirement: Single live-telemetry pipeline is the source of truth

The web app SHALL maintain exactly one live-telemetry SSE subscription per active site and SHALL
fan all incoming readings into a single shared store keyed by `deviceKey`. All UI surfaces (canvas,
dashboard, devices, floor plan, broker log) SHALL render live signal state by reading from this
shared store and SHALL NOT open their own telemetry SSE connections. The subscription SHALL be
mounted in the shared site layout so it persists across tab navigation.

#### Scenario: One subscription serves every tab
- **WHEN** an operator opens any tab of a site and then switches between Canvas, Dashboard, Devices, Floor Plans, and TSDB
- **THEN** exactly one telemetry EventSource is open for that site and every surface reflects live state without remounting a per-page subscription

#### Scenario: No duplicate connections when surfaces co-mount
- **WHEN** multiple live-capable surfaces are mounted for the same site
- **THEN** they all read the single shared store and no additional telemetry EventSource is created

#### Scenario: Store warm across tab switches
- **WHEN** an operator switches from a tab that displayed live values to another tab and back
- **THEN** the previously received live values remain available from the shared store without waiting for a fresh subscription handshake

### Requirement: Canvas nodes reflect live signals for both simulation and real-board sources

Canvas device, gateway, and broker nodes SHALL display live signal state resolved through the shared
`sensorId → deviceKey` resolver, so that both simulation readings (`sensorId` equals the
`canvasNodeId`) and real-board readings (`sensorId` is `<realUuid>:<channel>`) update the matching
canvas node. The canvas SHALL NOT rely on direct `sensorId == canvasNodeId` matching.

#### Scenario: Real-board reading updates the canvas node
- **WHEN** a `board`-source reading arrives with `sensorId` `"<realUuid>:1"` for a device bound to a canvas node
- **THEN** that canvas node shows the reading as a live signal (fresh indicator, latest value, sparkline)

#### Scenario: Simulation reading updates the canvas node
- **WHEN** a `sim`-source reading arrives with `sensorId` equal to a canvas node id
- **THEN** that canvas node shows the reading as a live signal

#### Scenario: Stale when no recent reading
- **WHEN** a canvas node has received no reading within the shared freshness window
- **THEN** the node renders the stale state

### Requirement: Canvas broker node shows aggregate live activity

The canvas broker node SHALL reflect aggregate incoming-signal activity for the site derived from
the shared store, indicating that messages are flowing through the broker, consistent with device
nodes.

#### Scenario: Broker node active while readings flow
- **WHEN** any device on the site has a reading within the freshness window
- **THEN** the broker node displays an active/fresh indicator

#### Scenario: Broker node idle when no readings
- **WHEN** no device has a reading within the freshness window
- **THEN** the broker node displays an idle/stale indicator

### Requirement: Consistent live-state indicator contract across surfaces

All surfaces SHALL use one shared definition of liveness: a device is "live/fresh" when its most
recent reading arrived within a single shared freshness window (30 seconds), otherwise "stale". The
fresh/stale visual mapping, latest-value display, and recent-series sparkline SHALL be rendered with
shared components so the same incoming reading appears equivalently on every surface.

#### Scenario: Same reading, same semantics everywhere
- **WHEN** a device receives a reading
- **THEN** the canvas node, the floor-plan node, and the dashboard widget for that device all show the fresh indicator using the same freshness window and color mapping

#### Scenario: Shared freshness window
- **WHEN** the freshness window constant is defined
- **THEN** every surface imports the same constant rather than defining its own threshold

### Requirement: Dashboard live-capable widgets reflect unified live state

Live-capable dashboard widgets (`device-signal`, `status-board`) SHALL render live state from the
shared store, and the activity-oriented widgets (`msg-rate-chart`, `last-n-messages`) SHALL show a
live freshness indicator consistent with the shared contract, so the dashboard agrees with the
canvas and floor plan in real time.

#### Scenario: Dashboard agrees with canvas
- **WHEN** a device is live on the canvas
- **THEN** the corresponding dashboard widget shows the same live/fresh state

#### Scenario: Dashboard liveness without changing historical data sources
- **WHEN** a widget sources historical data from TSDB range or redis recent
- **THEN** its underlying data source is unchanged but it displays a freshness indicator consistent with the shared contract


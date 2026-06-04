## ADDED Requirements

### Requirement: Shared live-telemetry subscription per site
The system SHALL provide a single shared live-telemetry store and one SSE subscription per mounted site, keyed by `deviceKey`, that resolves each incoming reading to its owning device and exposes the latest value and a bounded rolling series to all consuming surfaces.

#### Scenario: Single subscription serves multiple surfaces
- **WHEN** a site page mounts the broker log, floor plan, and a dashboard simultaneously
- **THEN** exactly one EventSource subscription to the site's inbound stream is opened
- **AND** each surface reads live readings for its devices from the shared store without opening its own stream.

#### Scenario: Simulator reading resolved by canvasNodeId
- **WHEN** a reading arrives with `sensorId` equal to a sensor device's `canvasNodeId`
- **THEN** the store records it under that device's `deviceKey` as the latest value and appends it to the device's rolling series.

#### Scenario: Real-board reading resolved by hwid
- **WHEN** a reading arrives with `sensorId` of the form `hwid:channel`
- **THEN** the store resolves `hwid` to a device via `Device.realUuid` and records the value under that device's `deviceKey`.

#### Scenario: Unresolved reading is not lost
- **WHEN** a reading's `sensorId` maps to no known device
- **THEN** it is excluded from per-device views
- **AND** it still appears in the raw broker-log feed.

#### Scenario: Series is bounded
- **WHEN** readings arrive faster than the render budget
- **THEN** store-driven re-renders are throttled (~5 Hz)
- **AND** each device's series retains only the most recent readings within the configured window.

### Requirement: Live broker-log feed
The broker (incoming-devices) page SHALL display a live feed of inbound MQTT frames (NDATA/NBIRTH/NDEATH) for the site in real time, in addition to the existing static incoming-devices table.

#### Scenario: Frames appear live
- **WHEN** the simulator publishes NDATA for the site
- **THEN** a new row appears at the top of the live feed showing timestamp, message type, gateway clientId, and decoded `sensorId=value` pairs.

#### Scenario: Raw payload inspection
- **WHEN** the operator expands a feed row
- **THEN** the raw topic and CBOR-decoded payload are shown.

#### Scenario: Filter by device
- **WHEN** the operator selects a device/hwid filter
- **THEN** the feed shows only frames matching that device.

#### Scenario: Static table preserved
- **WHEN** the live feed is present
- **THEN** the existing incoming-devices table and its actions (link/register/dismiss/pin) continue to function unchanged.

### Requirement: Floor-plan placed devices show live signals
Placed device nodes on a floor plan SHALL display the device's live current value with unit, a rolling sparkline, and a freshness status indicator, sourced from the shared live-telemetry store keyed by `deviceKey`.

#### Scenario: Placed device shows live value
- **WHEN** a device placed on the floor plan is receiving readings
- **THEN** its node shows the latest value and unit and updates in real time.

#### Scenario: Sparkline reflects recent trend
- **WHEN** multiple readings have arrived for a placed device
- **THEN** its node renders a sparkline of the recent series.

#### Scenario: Freshness indication
- **WHEN** no reading has arrived for a placed device within the freshness window
- **THEN** its status indicator reflects a stale/offline state.

### Requirement: Dashboard live device-signal widget
The dashboard SHALL provide a widget type bound to a single device (`bindingV2 = { deviceKey, metric }`) that renders the device's live value, unit, rolling sparkline, and freshness, and existing telemetry widgets SHALL reflect the site's live traffic.

#### Scenario: Per-device live widget
- **WHEN** an operator adds a device-signal widget bound to a device's `deviceKey`
- **THEN** the widget shows that device's live value and a rolling sparkline updating in real time.

#### Scenario: Widget binding persists
- **WHEN** the operator saves the dashboard
- **THEN** the widget's `bindingV2` is persisted in `Dashboard.layout` and restored on reload.

#### Scenario: Existing widgets reflect live traffic
- **WHEN** the simulator is publishing for the site
- **THEN** the existing `sensor-io-stream` and message/rate widgets show the live traffic.

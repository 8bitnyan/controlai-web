## ADDED Requirements

### Requirement: Simulator resolves a gateway's sensors from the saved canvas graph

The gateway simulator SHALL determine which sensor devices a gateway simulates from the site's saved canvas graph (`NodeConfig.nodes` and `NodeConfig.edges`), NOT from `Device.parentDeviceKey` or the `Device.children` relation. For a given site group, the simulator SHALL load simulation-desired devices and the latest `NodeConfig`, then compute, for each gateway, its sensor set via graph adjacency.

#### Scenario: Inverted data-flow topology still simulates

- **WHEN** a site has a gateway node connected to one or more sensor nodes by edges drawn in the data-flow direction `sensor → gateway` (so the persisted `Device.parentDeviceKey` makes the gateway a child of a sensor and leaves source-only sensors with no `parentDeviceKey`)
- **AND** the gateway device has a provisioned `Gateway` row and the devices are `simulationDesired = true`
- **THEN** the simulator SHALL discover the gateway and start its publisher with all graph-adjacent sensor devices as its sensors
- **AND** each sensor's generated reading SHALL be published under the gateway's `modules/{groupId}/NDATA/{clientId}` frame keyed by the sensor's `canvasNodeId`

#### Scenario: Gateway is discovered regardless of hierarchy position

- **WHEN** the gateway device is not a root device (`parentDeviceKey` is non-null) in the persisted `Device` table
- **THEN** the simulator SHALL still identify it as a gateway by its device-type category and start it (subject to the provisioned-`Gateway`-row requirement), rather than requiring the gateway to be a `parentDeviceKey IS NULL` root

### Requirement: Sensor membership is graph-adjacent non-infra nodes

For each gateway node, the simulator SHALL treat as that gateway's sensors exactly the canvas nodes that are directly connected to the gateway node by an edge (in either direction) whose device-type category is neither `gateway` nor an infrastructure category (`broker`, `ingest`, `tsdb`, `monitoring`), and that correspond to a `simulationDesired = true` device. Nodes connected only transitively (through another node) SHALL NOT be members.

#### Scenario: Infrastructure neighbors are excluded

- **WHEN** a gateway node is adjacent to both sensor nodes and infrastructure nodes (e.g. a `broker`, `ingest`, or `tsdb`)
- **THEN** only the sensor (non-infra, non-gateway) neighbors SHALL be included in the gateway's sensor set; the infrastructure neighbors SHALL be excluded

#### Scenario: Non-simulation-desired sensor is excluded

- **WHEN** a sensor node is graph-adjacent to the gateway but its `Device.simulationDesired` is `false` (or it has no `Device`)
- **THEN** that sensor SHALL NOT be included in the gateway's sensor set

#### Scenario: Unknown device-type neighbor is excluded

- **WHEN** an adjacent node references a device-type that has no registered manifest
- **THEN** that node SHALL NOT be included in the gateway's sensor set (it cannot be classified as sensor-like)

#### Scenario: Sensor adjacent to multiple gateways

- **WHEN** a sensor node is graph-adjacent to more than one gateway node
- **THEN** that sensor SHALL be included in the sensor set of each adjacent gateway (each adjacent gateway publishes its readings)

### Requirement: Simulator reads the latest NodeConfig version with no legacy fallback

The simulator SHALL resolve the gateway↔sensor graph from the highest-`version` `NodeConfig` row for the site group, regardless of the row's `isActive` flag. If a site group has simulation-desired devices but no `NodeConfig` row, the simulator SHALL simulate nothing for that site group and SHALL NOT fall back to `parentDeviceKey`-based grouping; any previously-running gateway runtimes for that site group SHALL be stopped.

#### Scenario: Latest saved (unapplied) config drives simulation

- **WHEN** the latest `NodeConfig` for a site is a draft (`isActive = false`) saved after the last Apply, containing newly-added unregistered devices
- **THEN** the simulator SHALL use that latest draft's `nodes`/`edges` to resolve gateway sensors, so unregistered just-saved devices stream without requiring Apply

#### Scenario: No NodeConfig means no simulation

- **WHEN** a site group has `simulationDesired = true` devices but no `NodeConfig` row exists
- **THEN** the simulator SHALL start no gateway publishers for that site group and SHALL stop any stale runtimes for it

### Requirement: Published SensorConfig and gateway lifecycle are preserved

The graph-based resolution SHALL build each `SensorConfig` identically to the previous `parentDeviceKey`-based path — from the sensor device's `config.signal` using the same field mapping and device-type `defaultSignal` defaults, with `id` and `label` set to the sensor's `canvasNodeId` — so MQTT payloads are unchanged. The provisioned-`Gateway`-row requirement, the no-sensors gateway-start fallback, the stop of de-desired gateway runtimes, and the per-site reconcile loop SHALL remain in effect.

#### Scenario: Gateway with no adjacent sensors still starts

- **WHEN** a provisioned gateway has no graph-adjacent sensor nodes
- **THEN** the simulator SHALL still start the gateway publisher (publishing NBIRTH / using the `Gateway.sensors` row) rather than skipping it

#### Scenario: Gateway without a provisioned Gateway row is skipped

- **WHEN** a gateway canvas node maps to a `Device` but has no corresponding `Gateway` row (not yet provisioned)
- **THEN** the simulator SHALL skip it (no publisher started), unchanged from current behavior

### Requirement: Device-category classification has a single shared source of truth

The infrastructure/sensor device-type classification SHALL be defined once in `@controlai-web/shared-types` and consumed by both the Apply pipeline and the simulator. The shared module SHALL export the infrastructure category set and helpers to test whether a device-type is infrastructure or sensor-like. The Apply router SHALL import these instead of maintaining a local copy.

#### Scenario: Apply and simulator agree on categories

- **WHEN** a device-type's category is evaluated for sensor membership (simulator) or reparent eligibility (Apply)
- **THEN** both SHALL use the same shared `INFRA_CATEGORIES` / `isInfraDeviceType` / `isSensorlikeDeviceType` definitions, so a device classified as sensor-like in one path is classified identically in the other

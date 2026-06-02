# device-lifecycle (Delta)

## ADDED Requirements

### Requirement: NodeConfig.nodes JSON entries SHALL pin to a specific DeviceType version

When a node is created on the canvas, its JSON object SHALL include a `deviceTypeVersion: string` field that captures the current version of the DeviceType at the time of creation. The version value SHALL match the regex `/^[0-9]+\.[0-9]+$/` (semantic versioning format `major.minor`).

1. **Canvas write**: When `canvas-store.addNode(deviceTypeId)` is invoked, the store SHALL read the current `DeviceType.currentVersion` for the given `deviceTypeId` and stamp `deviceTypeVersion` on the new node's data object.

2. **Server-side load**: When `nodeConfig.load()` retrieves a NodeConfig on the server, each node's `(deviceTypeId, deviceTypeVersion)` pair SHALL be resolved via `DeviceTypeVersion` lookup to obtain the exact manifest snapshot (port definitions, schema, breaking markers) that was authored at the time the node was created.

3. **Fallback for missing version**: If a node lacks `deviceTypeVersion` (legacy data), it SHALL be treated as if `deviceTypeVersion = DeviceType.currentVersion` at load time; a `NODE_PINNED_TO_UNKNOWN_VERSION` warning SHALL be emitted and the node SHALL be marked for migration on next save (see boot-time migration requirement).

#### Scenario: New node captures current DeviceType version

- **WHEN** a user drops a new node onto the canvas with `deviceTypeId = 'sensor-modbus-rtu'` and `DeviceType.currentVersion = '2.1'`
- **THEN** the canvas store SHALL record `deviceTypeVersion: '2.1'` in the node's data object
- **AND** subsequent saves SHALL include this version field in the NodeConfig JSON

#### Scenario: Server resolves node to versioned manifest snapshot

- **GIVEN** a NodeConfig.nodes entry with `deviceTypeId: 'sensor-modbus-rtu'` and `deviceTypeVersion: '1.0'` created when that DeviceType version had 3 ports (e.g. `modbus-input`, `modbus-output`, `config-port`)
- **AND** the current DeviceType.currentVersion is `'2.0'` with 4 ports (the 3 above plus `diagnostic-data`)
- **WHEN** `nodeConfig.load()` is invoked on the server
- **THEN** the returned node manifest SHALL use the versioned snapshot with 3 ports, not the current 4
- **AND** the port definitions (accepts/provides tags, constraints) SHALL match version 1.0 exactly

#### Scenario: Legacy node without version is backfilled on load

- **GIVEN** a NodeConfig.nodes entry created before the versioning feature with no `deviceTypeVersion` field
- **WHEN** `nodeConfig.load()` is invoked
- **THEN** the API SHALL emit a `NODE_PINNED_TO_UNKNOWN_VERSION` warning
- **AND** the node SHALL be treated as pinned to the current `DeviceType.currentVersion`
- **AND** on next `nodeConfig.save()`, the node's `deviceTypeVersion` SHALL be backfilled (see boot-time migration requirement)

---

### Requirement: Canvas SHALL surface an upgrade-available badge per node whose pinned deviceTypeVersion lags the currentVersion

Each node on the canvas SHALL detect when its pinned `deviceTypeVersion` is older than the DeviceType's `currentVersion` and display a visual upgrade-available indicator. Clicking the indicator SHALL open an upgrade modal showing breaking-change information and offering per-node or bulk-upgrade actions.

1. **Visual indicator**: A node with an outdated version SHALL render an orange dot badge on its header with a tooltip displaying `v{pinned} → v{current} available` (e.g. `v1.0 → v2.1 available`).

2. **Outdated detection**: A node is considered outdated if `deviceTypeVersion < currentVersion` (string-based semver comparison: `1.0 < 2.1` is true).

3. **Upgrade modal**: Clicking the badge SHALL open a modal displaying:
   - The breaking-issue list (sourced from `DeviceTypeVersion.isBreaking` markers and diff analysis between pinned and current versions)
   - Per-node "Upgrade this node" action
   - Bulk "Upgrade all {count} nodes of this type" action (if multiple nodes of the same deviceTypeId are outdated)

4. **Up-to-date nodes**: Nodes where `deviceTypeVersion === currentVersion` SHALL NOT render the badge.

#### Scenario: Outdated node shows upgrade badge

- **GIVEN** a canvas node with `deviceTypeId: 'sensor-modbus-rtu'`, `deviceTypeVersion: '1.0'`
- **AND** the current `DeviceType.currentVersion = '2.1'`
- **WHEN** the canvas renders
- **THEN** the node header SHALL display an orange dot badge
- **AND** hovering over the badge SHALL show the tooltip "v1.0 → v2.1 available"

#### Scenario: Upgrade modal lists breaking issues

- **WHEN** the user clicks the upgrade badge on a node pinned to `v1.0` and the current version is `v2.1`
- **THEN** the upgrade modal SHALL open
- **AND** it SHALL display a list of breaking changes (e.g. "Port 'modbus-input' direction changed from 'out' to 'bidir'", "Port 'legacy-status' removed")
- **AND** it SHALL display two action buttons: "Upgrade this node" and "Upgrade all {N} nodes of type sensor-modbus-rtu"

#### Scenario: Up-to-date node does not show badge

- **GIVEN** a canvas node with `deviceTypeId: 'sensor-modbus-rtu'`, `deviceTypeVersion: '2.1'`
- **AND** the current `DeviceType.currentVersion = '2.1'`
- **WHEN** the canvas renders
- **THEN** the node header SHALL NOT display an upgrade badge

#### Scenario: Bulk upgrade updates all nodes of that type

- **GIVEN** a canvas with 3 nodes all of `deviceTypeId: 'sensor-modbus-rtu'` and `deviceTypeVersion: '1.0'`, and the current version is `'2.1'`
- **WHEN** the user opens the upgrade modal and clicks "Upgrade all 3 nodes of type sensor-modbus-rtu"
- **THEN** all 3 nodes SHALL have their `deviceTypeVersion` updated to `'2.1'`
- **AND** the upgrade-available badges SHALL disappear from all 3 nodes
- **AND** the canvas state SHALL be marked dirty (`isDirty = true`)

---

### Requirement: Upgrade flow SHALL surface a port-id rename mapping UI when the diff includes port-id renames

When upgrading a node from an older `deviceTypeVersion` to `currentVersion`, if the DeviceType diff contains one or more port-id renames (e.g. `child-rs485-1` → `child-modbus-1`), the upgrade modal SHALL present a mapping UI allowing the user to reassign edges or drop them.

1. **Mapping table**: The modal SHALL display a table with two columns:
   - Column 1: Old port id (with a count of currently-attached edges in the canvas displayed parenthetically, e.g. `modbus-input (2 edges)`)
   - Column 2: Dropdown menu of available new port ids (pre-filled by similarity heuristic; see below)

2. **Similarity heuristic**: The dropdown pre-selection SHALL use a simple heuristic: if exactly one new port id contains all non-numeric segments of the old port id (case-insensitive substring match), that new port id SHALL be pre-selected. Otherwise, the dropdown defaults to empty. Example: old `child-rs485-1` matches new `child-modbus-1` if no better match exists; heuristic prefers `child-modbus-*` over `gateway-rs485-*`.

3. **Drop option**: The dropdown SHALL always include a "Drop" option. Selecting "Drop" marks the corresponding edges for deletion.

4. **Edge rewriting**: On upgrade confirmation:
   - For each old port id with a mapping to a new port id, every edge connected to the old port SHALL be rewritten (sourceHandle or targetHandle replaced with the new port id).
   - For mappings set to "Drop", all edges attached to the old port id SHALL be removed from the canvas state.
   - The canvas state SHALL be marked dirty (`isDirty = true`).

5. **Non-renamed ports**: Edges attached to ports that were not renamed SHALL remain untouched; the upgrade SHALL be transparent for those connections.

#### Scenario: Port rename mapping UI appears when rename detected

- **GIVEN** a canvas node with 2 edges: one connected to port `child-rs485-1` (state: source) and one to `modbus-output` (state: target)
- **AND** upgrading from `deviceTypeVersion: '1.0'` to `'2.0'` involves a rename: `child-rs485-1` → `child-modbus-1`
- **WHEN** the user clicks "Upgrade this node"
- **THEN** the upgrade modal SHALL display a mapping table with one row: `child-rs485-1 (1 edge)` | [dropdown pre-filled with `child-modbus-1`]
- **AND** the `modbus-output` port (unchanged) SHALL NOT appear in the mapping table

#### Scenario: Similarity heuristic prefills best-match port id

- **GIVEN** an old port id `child-rs485-1` with 3 new candidates in the manifest: `child-modbus-1`, `child-rs232-1`, `gateway-485-uplink`
- **WHEN** the upgrade modal's mapping table is rendered
- **THEN** the dropdown for `child-rs485-1` SHALL be pre-filled with `child-modbus-1` (as it matches the segment pattern `child-*-1` better than the others)
- **AND** the user MAY override this selection by clicking the dropdown

#### Scenario: Drop removes edges from canvas

- **GIVEN** a canvas edge from `port: modbus-input` on the old manifest
- **AND** the upgrade mapping sets `modbus-input` → "Drop"
- **WHEN** the user confirms the upgrade
- **THEN** any edge attached to `modbus-input` SHALL be removed from the canvas state
- **AND** the canvas `isDirty` flag SHALL be set to true
- **AND** on next save, the edge SHALL be persisted as deleted

#### Scenario: Non-renamed ports preserve their edges

- **GIVEN** a canvas edge from port `config-port` to another node (this port exists in both v1.0 and v2.0 with the same id)
- **WHEN** the upgrade occurs with renames only for other ports
- **THEN** the edge attached to `config-port` SHALL remain unchanged and connected

---

### Requirement: Boot-time NodeConfig.nodes migration SHALL backfill deviceTypeVersion for legacy entries lacking the field

A lazy migration process SHALL run in the API layer (NOT a SQL migration) whenever a NodeConfig is loaded. Any node lacking a `deviceTypeVersion` field SHALL be stamped with the current `DeviceType.currentVersion` at load time and the NodeConfig SHALL be marked dirty for next save. This migration is idempotent: subsequent loads of the same saved NodeConfig produce no further changes.

1. **Lazy migration trigger**: The migration runs during `nodeConfig.load()`, after fetching the NodeConfig row from the database, before returning to the caller.

2. **Backfill logic**: For each node in `NodeConfig.nodes[]` that has no `deviceTypeVersion` field:
   - Look up the `DeviceType` row by the node's `deviceTypeId`
   - Stamp the node's data object with `deviceTypeVersion: DeviceType.currentVersion`
   - Flag the NodeConfig as needing a save (return it with `isDirty: true` or equivalent client-side marker)

3. **Idempotence**: Once a node has a `deviceTypeVersion` field, re-loading the same NodeConfig does not re-apply the backfill. The migration runs only on nodes that lack the field.

4. **Persistence**: When the client saves a backfilled NodeConfig (via `nodeConfig.save()`), the new `deviceTypeVersion` fields are persisted to the database, so future loads do not repeat the backfill.

#### Scenario: Legacy NodeConfig loads and stamps version on each node

- **GIVEN** a NodeConfig row in the database with nodes lacking `deviceTypeVersion`:
  ```json
  { "id": "node-1", "data": { "deviceTypeId": "sensor-modbus-rtu" }, ... }
  { "id": "node-2", "data": { "deviceTypeId": "gateway-core" }, ... }
  ```
- **AND** `DeviceType['sensor-modbus-rtu'].currentVersion = '2.1'`, `DeviceType['gateway-core'].currentVersion = '1.0'`
- **WHEN** `nodeConfig.load(siteGroupId)` is invoked
- **THEN** the returned NodeConfig SHALL have the nodes backfilled:
  ```json
  { "id": "node-1", "data": { "deviceTypeId": "sensor-modbus-rtu", "deviceTypeVersion": "2.1" }, ... }
  { "id": "node-2", "data": { "deviceTypeId": "gateway-core", "deviceTypeVersion": "1.0" }, ... }
  ```

#### Scenario: Backfilled NodeConfig is saved and subsequent load is idempotent

- **GIVEN** the migration in the prior scenario has backfilled and the client calls `nodeConfig.save(nodes)`
- **WHEN** the mutation persists the nodes to the database with their new `deviceTypeVersion` fields
- **THEN** a second `nodeConfig.load()` on the same NodeConfig SHALL return nodes with identical `deviceTypeVersion` values (no re-stamping)
- **AND** no additional changes SHALL be made

---

## MODIFIED Requirements

### Requirement: Every canvas node SHALL have a corresponding Device row with an immutable device_key

The Prisma `Device` model SHALL be the authoritative record for every physical-or-logical entity dropped on the canvas. For each entry in a SiteGroup's NodeConfig `nodes[]`, there SHALL be exactly one `Device` row with matching `siteGroupId` and `canvasNodeId`. The `Device.deviceKey` column (CUID) is the primary key and is IMMUTABLE for the lifetime of the row; no procedure, migration, or admin action defined in this spec or any future spec SHALL update it.

When a Device row's `deviceTypeId` references a DeviceType row that has been soft-deleted (`DeviceType.deletedAt IS NOT NULL`), the Device SHALL still resolve to the exact DeviceType version that was active at the time the Device was created. To support this, a new column `Device.deviceTypePinnedVersion` (text, default `''`) SHALL store the pinned major.minor version string. When a Device is created via `device.create()`, the current `DeviceType.currentVersion` SHALL be copied to `deviceTypePinnedVersion`. When resolving a Device's type manifest on the server, if the `DeviceType` row has been deleted, the `(deviceTypeId, deviceTypePinnedVersion)` pair SHALL be used to look up the correct `DeviceTypeVersion` snapshot instead of failing.

#### Scenario: Canvas drop creates Device row

- **WHEN** a user drops a node onto the canvas and `nodeConfig.save` succeeds
- **THEN** the server SHALL invoke `device.create({ siteGroupId, canvasNodeId, deviceTypeId, ... })`
- **AND** a new `Device` row SHALL be persisted with `deviceKey = createId()`, `shadowUuid = deviceKey`, `registrationState = 'UNREGISTERED'`, `simulationDesired = true`, `realUuid = null`, `deviceTypePinnedVersion = <current DeviceType.currentVersion>`
- **AND** the canvas client SHALL receive the row and store it in `useCanvasStore.nodeDevices` keyed by `canvasNodeId`

#### Scenario: Device row creation fails — canvas surfaces a pending state

- **GIVEN** `nodeConfig.save` succeeded but `device.create` failed (e.g. DB write timeout)
- **WHEN** the canvas re-renders the affected node
- **THEN** the node SHALL show a "Device row pending — Retry" overlay
- **AND** the canvas store SHALL NOT contain a Device row for that canvasNodeId
- **AND** clicking Retry SHALL re-invoke `device.create` with the same payload

#### Scenario: device_key is never updated by registration

- **GIVEN** a Device row in state `UNREGISTERED` with `deviceKey = 'ck0001'`, `shadowUuid = 'ck0001'`, `realUuid = null`, `deviceTypePinnedVersion = '1.0'`
- **WHEN** spec 3's registration handshake completes successfully and sets `realUuid = '2C004A001351353230363438'`
- **THEN** the row's `deviceKey` SHALL still be `'ck0001'`
- **AND** the row's `shadowUuid` SHALL still be `'ck0001'`
- **AND** the row's `deviceTypePinnedVersion` SHALL still be `'1.0'`
- **AND** the row's `realUuid` SHALL be `'2C004A001351353230363438'`

#### Scenario: Device resolves to pinned version when DeviceType is deleted

- **GIVEN** a Device row with `deviceTypeId = 'sensor-old-type'`, `deviceTypePinnedVersion = '1.5'`, created when that type was active
- **AND** the `DeviceType['sensor-old-type']` row is later soft-deleted (`deletedAt = <timestamp>`)
- **WHEN** the server resolves the Device's manifest (e.g. for schema validation or canvas rendering)
- **THEN** instead of failing with "DeviceType not found", the server SHALL query `DeviceTypeVersion('sensor-old-type', '1.5')` and return that snapshot
- **AND** the Device SHALL remain functional with the pinned manifest

---

## REMOVED Requirements

[No requirements removed. The existing device-lifecycle spec does not contain a requirement about LEGACY_TYPE_MAP migration; that migration path is now superseded by DB-backed Device.deviceTypeId enforcement via assertKnownDeviceType on write.]

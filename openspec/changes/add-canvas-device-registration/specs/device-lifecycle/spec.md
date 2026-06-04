## ADDED Requirements

### Requirement: Unregistered canvas nodes SHALL render a construction-line indicator

Every device node on the pipeline canvas whose backing `Device.registrationState` is `UNREGISTERED` SHALL render a non-interactive diagonal hatch ("construction line") overlay in addition to its existing dashed border, so operators can distinguish nodes still awaiting hardware at a glance. Nodes in any other registration state SHALL NOT render the overlay.

#### Scenario: Unregistered node shows the construction overlay

- **GIVEN** a canvas device node bound to a `Device` in state `UNREGISTERED`
- **WHEN** the node renders
- **THEN** a `pointer-events-none` diagonal hatch overlay SHALL be visible over the node card
- **AND** the node SHALL keep its dashed border

#### Scenario: Registered node has no construction overlay

- **GIVEN** a canvas device node bound to a `Device` in state `REGISTERED` (or `REGISTERING`)
- **WHEN** the node renders
- **THEN** no construction hatch overlay SHALL be present
- **AND** the node SHALL use a solid border

### Requirement: Canvas SHALL list strictly type-matched discovered devices for an unregistered node

The system SHALL expose a query `incomingDevice.listMatchesForNode({ orgId, siteGroupId, deviceKey })` that returns the live discovered devices (`IncomingDevice` rows with status `NEW`) in the node's broker pool whose firmware type strictly matches the node's device type. A discovered device matches a node device type `T` if and only if the firmware code in `IncomingDevice.lastPayloadSnippet.type` resolves, via the device-type registry's `firmwareTypeIds`, to `T`. Discovered rows lacking a resolvable firmware code SHALL be excluded.

#### Scenario: Returns only firmware-type matches in the pool

- **GIVEN** a `Device` node of type `daejak-vm` (which declares firmware id `MODULES_VM`/`DAEJAK_VM`) in a site group
- **AND** discovered `IncomingDevice` rows in that site group's broker pool: one with `lastPayloadSnippet.type` resolving to `daejak-vm`, one resolving to a gateway type, and one with no `type`
- **WHEN** `incomingDevice.listMatchesForNode` is called for that node's `deviceKey`
- **THEN** only the row whose firmware type resolves to `daejak-vm` SHALL be returned
- **AND** each returned item SHALL include `id`, `hwid`, `firmwareTypeCode`, and `lastSeenAt`

#### Scenario: Gateway node matches a discovered gateway board

- **GIVEN** a gateway `Device` node whose device type declares the gateway firmware id
- **AND** a discovered `IncomingDevice` whose `lastPayloadSnippet.type` resolves to that gateway device type
- **WHEN** `incomingDevice.listMatchesForNode` is called for the gateway node
- **THEN** the discovered gateway board SHALL be returned as a match

### Requirement: Canvas SHALL assign a discovered device to an unregistered node

The system SHALL expose a mutation `incomingDevice.assignToNode({ orgId, deviceKey, incomingId })` that binds a chosen discovered device to an `UNREGISTERED` canvas node. The mutation SHALL reject the request unless: the target `Device` is `UNREGISTERED` with `realUuid === null`; the `IncomingDevice` has status `NEW`; the `IncomingDevice` pool root is a broker under the device's site group; and the discovered device's firmware type strictly matches the node's `deviceTypeId`. On success it SHALL, within a single transaction, set the `Device` to `realUuid = IncomingDevice.hwid`, `registrationState = REGISTERED`, stamp `registeredAt` and `registeredByUserId`, set the `IncomingDevice` to `status = LINKED` with `linkedDeviceId = deviceKey`, and write an audit log row with action `device.assign-discovered`.

#### Scenario: Successful assignment registers the device

- **GIVEN** an `UNREGISTERED` `Device` node and a strictly matching `NEW` `IncomingDevice` in its pool
- **WHEN** `incomingDevice.assignToNode({ orgId, deviceKey, incomingId })` is invoked
- **THEN** the `Device` SHALL become `registrationState = REGISTERED` with `realUuid` equal to the discovered device's `hwid`
- **AND** `registeredAt` and `registeredByUserId` SHALL be set
- **AND** the `IncomingDevice` SHALL become `status = LINKED` with `linkedDeviceId` equal to the device key
- **AND** an `AuditLog` row with action `device.assign-discovered` SHALL be written

#### Scenario: Rejects a type mismatch

- **GIVEN** an `UNREGISTERED` sensor node and a `NEW` `IncomingDevice` whose firmware type resolves to a different device type
- **WHEN** `incomingDevice.assignToNode` is invoked with that pair
- **THEN** the mutation SHALL throw a `BAD_REQUEST` error
- **AND** neither the `Device` nor the `IncomingDevice` SHALL be modified

#### Scenario: Rejects an already-registered node

- **GIVEN** a `Device` already in state `REGISTERED`
- **WHEN** `incomingDevice.assignToNode` is invoked for it
- **THEN** the mutation SHALL throw a `BAD_REQUEST` error and make no changes

#### Scenario: Rejects an already-linked discovered device

- **GIVEN** an `IncomingDevice` whose status is not `NEW` (e.g. already `LINKED`)
- **WHEN** `incomingDevice.assignToNode` is invoked with it
- **THEN** the mutation SHALL throw an error and make no changes

## MODIFIED Requirements

### Requirement: Device registrationState SHALL follow a strict state machine

The `Device.registrationState` enum has four values (`UNREGISTERED`, `REGISTERING`, `REGISTERED`, `ORPHANED`) and the database SHALL only permit the following transitions:

- `UNREGISTERED → REGISTERING` (only via spec 3's registration initiator)
- `REGISTERING → REGISTERED` (only via spec 3's registration commit)
- `REGISTERING → UNREGISTERED` (registration abort or timeout)
- `UNREGISTERED → REGISTERED` (atomic live-discovery binding via `incomingDevice.assignToNode` from the canvas, or the admin `incomingDevice.link` path; no board handshake to gate on)
- `UNREGISTERED → ORPHANED` (via `device.delete` while unregistered AND user chose soft-archive instead of hard delete)
- `REGISTERED → ORPHANED` (via `device.delete` on a registered device)

`device.update` SHALL refuse any patch that attempts to set `registrationState` directly; the field is mutated exclusively through `device.create`, `device.delete`, spec 3's procedures, and the discovered-device assignment/link procedures.

#### Scenario: device.update rejects direct registrationState changes

- **WHEN** a caller invokes `device.update({ deviceKey, patch: { registrationState: 'REGISTERED' } })`
- **THEN** Zod validation SHALL strip the field (it is not part of the patch schema)
- **AND** the `Device` row SHALL be unchanged

#### Scenario: device.delete soft-archives a REGISTERED device

- **GIVEN** a Device row in state `REGISTERED`
- **WHEN** `device.delete({ deviceKey })` is invoked
- **THEN** the row SHALL be UPDATED to `registrationState = 'ORPHANED'`
- **AND** the row SHALL NOT be physically deleted
- **AND** an `AuditLog` row SHALL be written with action `device.soft-archive` and metadata containing the prior `realUuid`

#### Scenario: device.delete hard-deletes an UNREGISTERED device

- **GIVEN** a Device row in state `UNREGISTERED`
- **WHEN** `device.delete({ deviceKey })` is invoked
- **THEN** the row SHALL be physically deleted from the database
- **AND** an `AuditLog` row SHALL be written with action `device.hard-delete`

#### Scenario: Canvas assignment registers an unregistered device in one step

- **GIVEN** a Device row in state `UNREGISTERED` with `realUuid = null`
- **WHEN** `incomingDevice.assignToNode` binds a matching discovered device to it
- **THEN** the row SHALL transition directly to `registrationState = 'REGISTERED'` without passing through `REGISTERING`

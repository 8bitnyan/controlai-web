## MODIFIED Requirements

### Requirement: Device registrationState SHALL follow a strict state machine

The `Device.registrationState` enum has four values (`UNREGISTERED`, `REGISTERING`, `REGISTERED`, `ORPHANED`) and the database SHALL only permit the following transitions:

- `UNREGISTERED → REGISTERING` (only via spec 3's registration initiator)
- `REGISTERING → REGISTERED` (only via spec 3's registration commit)
- `REGISTERING → UNREGISTERED` (registration abort or timeout)
- `UNREGISTERED → ORPHANED` (via `device.delete` while unregistered AND user chose soft-archive instead of hard delete)
- `REGISTERED → ORPHANED` (via `device.delete` on a registered device)
- `REGISTERED → UNREGISTERED` (only via the canvas unregister procedure `incomingDevice.unbindNode`; a logical/DB-only release that keeps the canvas node)

`device.update` SHALL refuse any patch that attempts to set `registrationState` directly; the field is mutated exclusively through `device.create`, `device.delete`, spec 3's procedures, and `incomingDevice.unbindNode`.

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

#### Scenario: Unregister returns a REGISTERED device to UNREGISTERED

- **GIVEN** a Device row in state `REGISTERED` with `realUuid` set
- **WHEN** `incomingDevice.unbindNode({ orgId, siteGroupId, deviceKey })` is invoked
- **THEN** the row SHALL be UPDATED to `registrationState = 'UNREGISTERED'`, `realUuid = null`, `registeredAt = null`, `registeredByUserId = null`, `simulationDesired = true`
- **AND** the row SHALL NOT be physically deleted
- **AND** the `deviceKey` SHALL be unchanged

## ADDED Requirements

### Requirement: Canvas SHALL unregister a registered node back to UNREGISTERED

The canvas Node Detail surface SHALL let an org member reverse a node's registration without deleting it, via a `REGISTERED`-only "등록 해제" affordance backed by `incomingDevice.unbindNode`. The procedure is a logical (DB-only) release: it returns the `Device` to `UNREGISTERED`, releases any `LINKED` `IncomingDevice` back to `NEW`, resumes simulation, preserves the canvas node, and performs no daemon/hardware deprovisioning. The action SHALL be available only for `REGISTERED` nodes when org/siteGroup/deviceKey context is present.

#### Scenario: Unregister releases the bound discovered device

- **GIVEN** a `REGISTERED` Device whose `realUuid` matches an `IncomingDevice` that is `LINKED` to its `deviceKey` within the site group's broker pool
- **WHEN** `incomingDevice.unbindNode({ orgId, siteGroupId, deviceKey })` succeeds
- **THEN** that `IncomingDevice` SHALL be UPDATED to `status = 'NEW'` and `linkedDeviceId = null`
- **AND** the procedure SHALL return `released = true` with the released `incomingId`
- **AND** an `AuditLog` row SHALL be written with action `device.unregister` and metadata containing the prior `realUuid`

#### Scenario: Unregister with no linked discovered device still succeeds

- **GIVEN** a `REGISTERED` Device with no `IncomingDevice` `LINKED` to its `deviceKey`
- **WHEN** `incomingDevice.unbindNode({ orgId, siteGroupId, deviceKey })` is invoked
- **THEN** the Device SHALL be returned to `UNREGISTERED`
- **AND** the procedure SHALL return `released = false`

#### Scenario: Unregister rejects a non-registered device

- **WHEN** `incomingDevice.unbindNode` is invoked for a Device whose `registrationState` is not `REGISTERED` (e.g. `UNREGISTERED` or `ORPHANED`)
- **THEN** the procedure SHALL throw `TRPCError({ code: 'BAD_REQUEST' })` with a Korean message
- **AND** no `Device` or `IncomingDevice` rows SHALL be modified

#### Scenario: Unregister section is shown only for registered nodes

- **GIVEN** a canvas Node Detail dialog opened with org/siteGroup/deviceKey context
- **WHEN** the node's Device is `REGISTERED`
- **THEN** a destructive-styled "등록 해제" section with an unregister button SHALL be rendered
- **AND** when the node's Device is `UNREGISTERED` or `ORPHANED`, that section SHALL NOT be rendered

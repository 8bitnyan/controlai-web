## MODIFIED Requirements

### Requirement: Device registrationState SHALL follow a strict state machine

The `Device.registrationState` enum has four values (`UNREGISTERED`, `REGISTERING`, `REGISTERED`, `ORPHANED`) and the database SHALL only permit the following transitions:

- `UNREGISTERED → REGISTERING` (only via spec 3's registration initiator)
- `REGISTERING → REGISTERED` (only via spec 3's registration commit)
- `REGISTERING → UNREGISTERED` (registration abort or timeout)
- `UNREGISTERED → REGISTERED` (atomic live-discovery binding via `incomingDevice.assignToNode` from the canvas, or the admin `incomingDevice.link` path)
- `REGISTERING → ORPHANED` / `REGISTERED → ORPHANED` (only via the gateway registration-rejection path `gateway.commitRegistration`; NOT via `device.delete`)

`device.delete` (and the `nodeConfig.save` removed-node path that calls the same internal helper) SHALL NOT transition a device to `ORPHANED`. Regardless of prior state, `device.delete` SHALL physically delete the `Device` row after releasing any linked board (see "Node deletion SHALL release the linked board back to the registration list"). The `ORPHANED` state is reachable only through gateway registration rejection, and an `ORPHANED` row is recovered exclusively through `incomingDevice.resetOrphanedBinding`.

`device.update` SHALL refuse any patch that attempts to set `registrationState` directly; the field is mutated exclusively through `device.create`, `device.delete`, and spec 3's procedures.

#### Scenario: device.update rejects direct registrationState changes

- **WHEN** a caller invokes `device.update({ deviceKey, patch: { registrationState: 'REGISTERED' } })`
- **THEN** Zod validation SHALL strip the field (it is not part of the patch schema)
- **AND** the `Device` row SHALL be unchanged

#### Scenario: device.delete hard-deletes a REGISTERED device and releases its board

- **GIVEN** a Device row in state `REGISTERED` with a linked `IncomingDevice` (`status = LINKED`, `linkedDeviceId = deviceKey`)
- **WHEN** `device.delete({ deviceKey })` is invoked
- **THEN** within a single transaction the linked `IncomingDevice` SHALL be set to `status = 'NEW'` with `linkedDeviceId = null`
- **AND** the `Device` row SHALL be physically deleted from the database
- **AND** no row SHALL be left in state `ORPHANED` as a result of this deletion
- **AND** an `AuditLog` row SHALL be written with action `device.delete-released` and metadata containing the prior `realUuid` and the released `IncomingDevice` `hwid`

#### Scenario: device.delete hard-deletes an UNREGISTERED device

- **GIVEN** a Device row in state `UNREGISTERED` with no linked `IncomingDevice`
- **WHEN** `device.delete({ deviceKey })` is invoked
- **THEN** the row SHALL be physically deleted from the database
- **AND** an `AuditLog` row SHALL be written with action `device.delete-hard`

#### Scenario: Deleting a device with a stray linked board still releases it

- **GIVEN** a Device row in state `UNREGISTERED` that nonetheless has a linked `IncomingDevice` (`status = LINKED`)
- **WHEN** `device.delete({ deviceKey })` is invoked
- **THEN** the linked `IncomingDevice` SHALL be set to `status = 'NEW'` with `linkedDeviceId = null`
- **AND** the `Device` row SHALL be physically deleted

## ADDED Requirements

### Requirement: Node deletion SHALL release the linked board back to the registration list

When a canvas node is deleted, the backing `Device` is removed through `deleteDeviceInternal`. If that `Device` has a linked discovered board (`IncomingDevice` with `linkedDeviceId = deviceKey`), the system SHALL return that board to the registration candidate pool by setting its `status = 'NEW'` and `linkedDeviceId = null`, so the same physical board re-appears in `incomingDevice.listClaimCandidates` and `incomingDevice.listMatchesForNode` and can be registered again from a new node without any manual reset step. The board's identity (`hwid`) SHALL remain the source of truth; the deleted `Device.realUuid` SHALL NOT be preserved on any row.

#### Scenario: Released board re-appears as a NEW candidate

- **GIVEN** a `REGISTERED` `Device` bound to a node, with a linked `IncomingDevice` (`status = LINKED`) in the site group's broker pool
- **WHEN** the node is deleted and `nodeConfig.save` processes the removed node
- **THEN** the `IncomingDevice` SHALL have `status = 'NEW'` and `linkedDeviceId = null`
- **AND** a subsequent `incomingDevice.listClaimCandidates` for that site group SHALL include the board
- **AND** the original `Device` row SHALL no longer exist

#### Scenario: New node can re-register the released board

- **GIVEN** a board released to `status = 'NEW'` after its original node was deleted
- **WHEN** an operator creates a new `UNREGISTERED` node of the matching device type and assigns the board via `incomingDevice.assignToNode`
- **THEN** the assignment SHALL succeed and the new `Device` SHALL become `REGISTERED` with `realUuid = IncomingDevice.hwid`

### Requirement: Deleting a parent node SHALL preserve RS-485 child devices

Deleting a node whose `Device` is the RS-485 parent of one or more child devices SHALL NOT delete the child `Device` rows. The hard-delete of the parent SHALL only sever the parent association by nulling each child's `parentDeviceKey` (via the existing `onDelete: SetNull` foreign key). Each child SHALL retain its own `registrationState`, `realUuid`, and linked `IncomingDevice` unchanged.

#### Scenario: Children survive parent deletion with registration intact

- **GIVEN** a `REGISTERED` parent `Device` and two child `Device` rows whose `parentDeviceKey` references the parent, each `REGISTERED` with its own `realUuid`
- **WHEN** the parent node is deleted
- **THEN** the parent `Device` row SHALL be physically deleted
- **AND** both child `Device` rows SHALL still exist
- **AND** each child SHALL have `parentDeviceKey = null`
- **AND** each child's `registrationState`, `realUuid`, and linked `IncomingDevice` SHALL be unchanged

### Requirement: Canvas SHALL confirm node deletion with a Dialog stating released devices

The pipeline canvas SHALL confirm node deletion using the application's Radix `Dialog` component (not a native `window.confirm`). Before deletion proceeds, the system SHALL count the selected nodes whose backing device is not `UNREGISTERED` (using `getDeviceByCanvasNodeId`). When that count is greater than zero, the dialog SHALL state how many registered devices will be released back to the registration list. Confirming SHALL proceed with deletion; cancelling SHALL make no change.

#### Scenario: Deleting registered nodes warns about released boards

- **GIVEN** a canvas selection containing 2 nodes whose devices are `REGISTERED` and 1 node that is `UNREGISTERED`
- **WHEN** the operator triggers delete
- **THEN** a `Dialog` SHALL open stating that 2 registered devices will be released back to the registration list
- **AND** confirming SHALL delete the selected nodes
- **AND** cancelling SHALL leave all nodes in place

#### Scenario: Deleting only unregistered nodes shows a plain confirmation

- **GIVEN** a canvas selection containing only `UNREGISTERED` nodes
- **WHEN** the operator triggers delete
- **THEN** a `Dialog` SHALL open with a plain delete confirmation and no released-device warning
- **AND** confirming SHALL delete the selected nodes

## MODIFIED Requirements

### Requirement: Device registrationState SHALL follow a strict state machine

The `Device.registrationState` enum has four values (`UNREGISTERED`, `REGISTERING`, `REGISTERED`, `ORPHANED`) and the database SHALL only permit the following transitions:

- `UNREGISTERED → REGISTERING` (only via spec 3's registration initiator)
- `REGISTERING → REGISTERED` (only via spec 3's registration commit)
- `REGISTERING → UNREGISTERED` (registration abort or timeout)
- `UNREGISTERED → REGISTERED` (atomic live-discovery binding via `incomingDevice.assignToNode` from the canvas, or the admin `incomingDevice.link` path)
- `REGISTERED → UNREGISTERED` (only via `device.unregister`; a logical, DB-only release that keeps the canvas node and returns any linked board to the registration pool)
- `REGISTERING → ORPHANED` / `REGISTERED → ORPHANED` (only via the gateway registration-rejection path `gateway.commitRegistration`; NOT via `device.delete`)

`device.delete` (and the `nodeConfig.save` removed-node path that calls the same internal helper) SHALL NOT transition a device to `ORPHANED`. Regardless of prior state, `device.delete` SHALL physically delete the `Device` row after releasing any linked board (see "Node deletion SHALL release the linked board back to the registration list"). The `ORPHANED` state is reachable only through gateway registration rejection, and an `ORPHANED` row is recovered exclusively through `incomingDevice.resetOrphanedBinding`.

`device.unregister` SHALL revert a `REGISTERED` device to `UNREGISTERED` within a single transaction: it nulls `realUuid`, `registeredAt`, and `registeredByUserId`, releases any linked `IncomingDevice` back to `status = NEW` with `linkedDeviceId = null`, and preserves the `Device` row (its immutable `deviceKey` and canvas node remain intact). It is the logical inverse of the `UNREGISTERED → REGISTERED` binding. `device.unregister` SHALL reject any device whose `registrationState` is not `REGISTERED`.

`device.update` SHALL refuse any patch that attempts to set `registrationState` directly; the field is mutated exclusively through `device.create`, `device.delete`, `device.unregister`, and spec 3's procedures.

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

#### Scenario: device.unregister reverts a REGISTERED device and releases its board

- **GIVEN** a Device row in state `REGISTERED` with `realUuid` set and a linked `IncomingDevice` (`status = LINKED`, `linkedDeviceId = deviceKey`)
- **WHEN** `device.unregister({ deviceKey })` is invoked
- **THEN** within a single transaction the linked `IncomingDevice` SHALL be set to `status = 'NEW'` with `linkedDeviceId = null`
- **AND** the `Device` row SHALL be UPDATED to `registrationState = 'UNREGISTERED'`, `realUuid = null`, `registeredAt = null`, `registeredByUserId = null`
- **AND** the `Device` row SHALL NOT be physically deleted and its `deviceKey` SHALL be unchanged
- **AND** an `AuditLog` row SHALL be written with action `device.unregister-released` and metadata containing the prior `realUuid` and the released `IncomingDevice` `hwid`

#### Scenario: device.unregister with no linked board still reverts the device

- **GIVEN** a Device row in state `REGISTERED` with no linked `IncomingDevice`
- **WHEN** `device.unregister({ deviceKey })` is invoked
- **THEN** the `Device` row SHALL be reverted to `UNREGISTERED` with `realUuid`, `registeredAt`, and `registeredByUserId` nulled
- **AND** an `AuditLog` row SHALL be written with action `device.unregister`

#### Scenario: device.unregister rejects a non-registered device

- **WHEN** `device.unregister({ deviceKey })` is invoked for a Device whose `registrationState` is not `REGISTERED` (e.g. `UNREGISTERED` or `ORPHANED`)
- **THEN** the procedure SHALL throw `TRPCError({ code: 'CONFLICT' })`
- **AND** no `Device` or `IncomingDevice` rows SHALL be modified

## ADDED Requirements

### Requirement: Canvas SHALL offer an unregister action for registered nodes

The canvas Node Detail dialog SHALL let an org member reverse a node's registration without deleting the node, via a `REGISTERED`-only "등록 해제" affordance backed by `device.unregister`. The action SHALL be rendered only when the node's backing `Device` is `REGISTERED` and org/siteGroup/deviceKey context is present. Confirming SHALL call `device.unregister`, then invalidate the `device.list`, `incomingDevice.listClaimCandidates`, and `incomingDevice.listForSiteGroup` queries so the reverted node and re-published board appear immediately.

#### Scenario: Unregister section shown only for registered nodes

- **GIVEN** a canvas Node Detail dialog opened with org/siteGroup/deviceKey context
- **WHEN** the node's Device is `REGISTERED`
- **THEN** a destructive-styled "등록 해제" section with an unregister button SHALL be rendered
- **AND** when the node's Device is `UNREGISTERED` or `ORPHANED`, that section SHALL NOT be rendered

#### Scenario: Confirming unregister reverts the node and refreshes candidates

- **GIVEN** a `REGISTERED` node's detail dialog with the "등록 해제" section visible
- **WHEN** the operator clicks the unregister button and the `device.unregister` mutation succeeds
- **THEN** the client SHALL invalidate `device.list`, `incomingDevice.listClaimCandidates`, and `incomingDevice.listForSiteGroup`
- **AND** the node SHALL subsequently render as `UNREGISTERED` with the released board available as a connection candidate

### Requirement: A bulk unregister maintenance action SHALL revert all registered devices

A one-time maintenance script SHALL be provided that reverts every `REGISTERED` `Device` across the database to `UNREGISTERED`, applying the same release semantics as `device.unregister` (null `realUuid`/`registeredAt`/`registeredByUserId`, release any linked `IncomingDevice` to `status = NEW` / `linkedDeviceId = null`). The script SHALL be idempotent — re-running when no `REGISTERED` devices remain SHALL be a no-op — and SHALL report the count of devices unregistered and boards released.

#### Scenario: Bulk unregister reverts every registered device

- **GIVEN** a database containing one or more `REGISTERED` Device rows, some with linked `IncomingDevice` boards
- **WHEN** the bulk unregister script is run
- **THEN** every such Device SHALL be UPDATED to `registrationState = 'UNREGISTERED'` with `realUuid`, `registeredAt`, and `registeredByUserId` nulled
- **AND** each linked `IncomingDevice` SHALL be set to `status = 'NEW'` with `linkedDeviceId = null`
- **AND** a subsequent run SHALL report zero devices to unregister

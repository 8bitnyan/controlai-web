---
slash_convergence_launched_at: 2026-06-05T08:45:26.190Z
---
# Change: Canvas Device Unregister — Release a Registered Node Back to UNREGISTERED

## Why

The canvas can now bind a discovered device to an `UNREGISTERED` node (`incomingDevice.bindCandidateToNode`, `REGISTERED → ` via `UNREGISTERED`), and it can reset an `ORPHANED` binding (`incomingDevice.resetOrphanedBinding`). But once a node is `REGISTERED` there is **no in-canvas way to undo that registration** without deleting the node entirely (`device.delete`, which soft-archives to `ORPHANED`). Operators who bound the wrong physical board, or who want to re-bind a node to different hardware, have no reversible "등록 해제" affordance. This change adds a one-click unregister path on the canvas Node Detail dialog that returns a `REGISTERED` node to `UNREGISTERED` while keeping the canvas node intact and re-enabling simulation.

## What Changes

- **New state-machine transition** `REGISTERED → UNREGISTERED`: a registered device MAY be returned to `UNREGISTERED` via the new unregister procedure. This is a logical (DB-only) release — no daemon/hardware deprovisioning is performed. (Updates the device-lifecycle state machine, which today enumerates only `REGISTERED → ORPHANED`.)
- **New tRPC mutation** `incomingDevice.unbindNode` (orgProcedure): given `{ orgId, siteGroupId, deviceKey }`, requires the device be `REGISTERED`, then in one transaction:
  - clears `realUuid = null`, sets `registrationState = UNREGISTERED`, clears `registeredAt = null` and `registeredByUserId = null`, and sets `simulationDesired = true` (resume simulation);
  - if an `IncomingDevice` row is `LINKED` to this `deviceKey` within the site group's broker pool, returns it to `status = NEW` with `linkedDeviceId = null` so the board reappears as a connection candidate;
  - writes an `AuditLog` row with action `device.unregister` and metadata containing the prior `realUuid`.
- **Unregister section in the Node Detail dialog**: when a `REGISTERED` node is opened and org/siteGroup/deviceKey context is present, the detail dialog SHALL render a destructive-styled "등록 해제" section mirroring the existing `OrphanSection`, with a confirm-styled button that calls `unbindNode`, invalidates `device.list` / `incomingDevice.listClaimCandidates` / `incomingDevice.listForSiteGroup`, and closes on success.
- **Tests**: unit coverage for the new mutation (success returns device to UNREGISTERED + relinks IncomingDevice to NEW; rejects non-`REGISTERED` devices) and component coverage for the section (renders for REGISTERED, hidden for UNREGISTERED/ORPHANED, button triggers mutation + invalidations).

Non-goals:
- No DB schema migration (reuses existing `Device`, `IncomingDevice`, `IncomingDeviceStatus`).
- No daemon/hardware deprovisioning (cert/group-id teardown is out of scope; DB binding release only).
- Does not change `device.delete` (which still soft-archives `REGISTERED → ORPHANED`); unregister is a distinct, non-destructive path that keeps the canvas node.
- No bulk unregister; one node at a time, user-initiated.

## Impact

- Affected specs: `device-lifecycle` (new `REGISTERED → UNREGISTERED` transition + canvas unregister requirement).
- Affected code:
  - `packages/api/src/routers/incomingDevice.ts` (new `unbindNode` mutation)
  - `packages/api/src/routers/__tests__/incomingDevice.test.ts` (new coverage)
  - `apps/web/components/canvas/nodes/node-detail-dialog.tsx` (new `UnregisterSection` + gating)
  - `apps/web/components/canvas/nodes/__tests__/node-detail-dialog.claim-action.spec.tsx` (or sibling) component coverage
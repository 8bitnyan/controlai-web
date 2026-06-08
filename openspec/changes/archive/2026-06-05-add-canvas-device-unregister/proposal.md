# Change: Canvas device unregister — release a REGISTERED node back to UNREGISTERED

## Why

The canvas can bind a discovered board to an `UNREGISTERED` node (`incomingDevice.bindCandidateToNode`), and it can reset an `ORPHANED` binding (`incomingDevice.resetOrphanedBinding`). But once a node is `REGISTERED` there is **no in-canvas way to undo that registration** while keeping the node. The only way to un-register today is to delete the node entirely (`device.delete`, which now hard-deletes the row and releases the board). Operators who bound the wrong physical board, or who want to re-bind the same node to different hardware, have no reversible "등록 해제" affordance. This change adds the true inverse of `bindCandidateToNode`: a one-click unregister that returns a `REGISTERED` node to `UNREGISTERED`, releases its linked board back to the candidate pool, and keeps the canvas node intact so it can be re-bound.

## What Changes

- **New state-machine transition `REGISTERED → UNREGISTERED`** via the new `device.unregister` procedure. This is a logical, DB-only release — no daemon/hardware deprovisioning. (The device-lifecycle state machine today enumerates only `REGISTERED → ORPHANED` via the gateway path and `REGISTERED →` deletion.)
- **New internal helper `unregisterDeviceInternal`** (`packages/api/src/lib/device-internal.ts`), the inverse of `bindCandidateToNode`: it rejects any non-`REGISTERED` device (`CONFLICT`), then in a single `$transaction` releases any linked `IncomingDevice` (`status = NEW`, `linkedDeviceId = null`) and updates the `Device` to `registrationState = UNREGISTERED` with `realUuid`, `registeredAt`, and `registeredByUserId` nulled. The `Device` row and its immutable `deviceKey` are preserved.
- **New tRPC mutation `device.unregister`** (orgProcedure): `{ orgId, deviceKey }` → calls `unregisterDeviceInternal`, returns `{ ok: true }`.
- **Audit trail**: action `device.unregister-released` with metadata `{ priorRealUuid, releasedIncomingId, releasedHwid }` when a board was released; action `device.unregister` when no board was linked.
- **Unregister section in the Node Detail dialog**: when a `REGISTERED` node is opened with org/siteGroup/deviceKey context, the dialog renders a destructive-styled "등록 해제" section mirroring the existing `OrphanSection`, whose button calls `device.unregister`, invalidates `device.list` / `incomingDevice.listClaimCandidates` / `incomingDevice.listForSiteGroup`, and closes on success.
- **One-time bulk release**: a maintenance script (`packages/db/scripts/unregister-all-registered-devices.ts`, `pnpm --filter @controlai-web/db db:unregister-all`) reverts every `REGISTERED` device in the database to `UNREGISTERED`, releasing all linked boards. Idempotent. Used once to clear the current registration state at the product owner's request.
- **Tests**: unit coverage for `unregisterDeviceInternal` (REGISTERED-with-board release+revert, REGISTERED-without-board revert, non-REGISTERED → `CONFLICT`, missing → `NOT_FOUND`) and component coverage for the Node Detail unregister section (renders for `REGISTERED`, hidden otherwise, button triggers the mutation).

Non-goals:
- No DB schema migration (reuses existing `Device`, `IncomingDevice`, `IncomingDeviceStatus`).
- No daemon/hardware deprovisioning (cert/group-id teardown out of scope; DB binding release only).
- Does not change `device.delete` (still hard-deletes + releases the board).
- Does not change `simulationDesired` on unregister (matches the no-op-on-simulation behavior of the forward bind path).

## Impact

- Affected specs: `device-lifecycle` (MODIFIED state machine: add `REGISTERED → UNREGISTERED` + `device.unregister` scenarios; ADDED canvas unregister requirement).
- Affected code:
  - `packages/api/src/lib/device-internal.ts` (`unregisterDeviceInternal`)
  - `packages/api/src/routers/device.ts` (`device.unregister`)
  - `packages/api/src/lib/__tests__/device-internal.test.ts` (unit coverage)
  - `apps/web/components/canvas/nodes/node-detail-dialog.tsx` (`UnregisterSection` + gating)
  - `apps/web/components/canvas/__tests__/node-detail-dialog.spec.tsx` (component coverage)
  - `packages/db/scripts/unregister-all-registered-devices.ts` + `packages/db/package.json` (`db:unregister-all`)

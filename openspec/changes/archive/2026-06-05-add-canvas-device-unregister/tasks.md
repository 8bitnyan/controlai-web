## 1. Backend — unregister helper + procedure

- [x] 1.1 Add `unregisterDeviceInternal({ deviceKey, db, orgId, userId })` to `packages/api/src/lib/device-internal.ts`: throw `NOT_FOUND` if missing; throw `CONFLICT` if `registrationState !== 'REGISTERED'`; in a single `$transaction` release any linked `IncomingDevice` (`status = NEW`, `linkedDeviceId = null`) and update the `Device` to `UNREGISTERED` with `realUuid`/`registeredAt`/`registeredByUserId` nulled.
- [x] 1.2 Write the `AuditLog`: action `device.unregister-released` with metadata `{ priorRealUuid, releasedIncomingId, releasedHwid }` when a board was released; action `device.unregister` when none was linked.
- [x] 1.3 Add `device.unregister` orgProcedure to `packages/api/src/routers/device.ts` (`{ orgId, deviceKey }` → calls the helper → `{ ok: true }`).

## 2. Frontend — Node Detail unregister section

- [x] 2.1 Add an `UnregisterSection` to `apps/web/components/canvas/nodes/node-detail-dialog.tsx` mirroring `OrphanSection`, gated by `showUnregisterSection` (`registrationState === 'REGISTERED'` AND org/siteGroup/deviceKey present).
- [x] 2.2 Button calls `device.unregister`, invalidates `device.list` / `incomingDevice.listClaimCandidates` / `incomingDevice.listForSiteGroup`, shows success/error toasts, and closes on success. Add `data-testid` hooks.

## 3. Bulk maintenance script

- [x] 3.1 Add `packages/db/scripts/unregister-all-registered-devices.ts` reverting every `REGISTERED` device to `UNREGISTERED` (release linked board to NEW). Idempotent; logs per-device + final counts.
- [x] 3.2 Add `db:unregister-all` to `packages/db/package.json` scripts.

## 4. Tests

- [x] 4.1 Unit tests for `unregisterDeviceInternal`: REGISTERED-with-board release+revert; REGISTERED-without-board revert; non-`REGISTERED` → `CONFLICT`; missing → `NOT_FOUND`.
- [x] 4.2 Component test in `node-detail-dialog.spec.tsx`: section renders for `REGISTERED`, hidden for `UNREGISTERED`, button fires the `device.unregister` mutation.

## 5. Verification

- [x] 5.1 Typecheck clean on changed packages.
- [x] 5.2 Targeted unit + component tests pass.
- [x] 5.3 `openspec validate add-canvas-device-unregister --strict` passes.
- [x] 5.4 Run the bulk script once against the database and confirm zero REGISTERED devices remain.

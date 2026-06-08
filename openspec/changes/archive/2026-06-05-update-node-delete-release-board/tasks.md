## 1. Backend — release + hard-delete in deleteDeviceInternal

- [x] 1.1 In `packages/api/src/lib/device-internal.ts`, rewrite `deleteDeviceInternal` so that, within a single `prisma.$transaction`: look up the linked `IncomingDevice` (`where: { linkedDeviceId: deviceKey }`); if found, update it to `status = 'NEW'`, `linkedDeviceId = null`; then physically `delete` the `Device` row — for ALL prior states (remove the `ORPHANED` soft-archive branch).
- [x] 1.2 Write the `AuditLog` row: action `device.delete-released` with metadata `{ priorRealUuid, releasedIncomingId, releasedHwid }` when a board was released; action `device.delete-hard` (existing) when no board was linked.
- [x] 1.3 Confirm `nodeConfig.save` removed-node loop (`packages/api/src/routers/nodeConfig.ts:219-236`) passes the context `deleteDeviceInternal` needs (orgId/userId already passed); no behavioral change needed there beyond inheriting the new helper.
- [x] 1.4 Confirm `device.delete` (`packages/api/src/routers/device.ts:121-126`) inherits the new behavior unchanged.

## 2. Backend — verify RS-485 child preservation

- [x] 2.1 Verify (no code change expected) that `Device.parentDeviceKey` remains `onDelete: SetNull` in `packages/db/prisma/schema.prisma`; children must not cascade-delete.

## 3. Frontend — Dialog confirmation

- [x] 3.1 In `apps/web/components/canvas/canvas.tsx`, replace the `window.confirm()` in `handleDelete` with a controlled Radix `Dialog` (import from `apps/web/components/ui/dialog.tsx`), mirroring the building/floor delete dialog pattern.
- [x] 3.2 Compute `releasedCount` from the selection via `getDeviceByCanvasNodeId` (device present AND `registrationState !== 'UNREGISTERED'`); render the released-devices warning only when `releasedCount > 0`, otherwise a plain delete confirmation.
- [x] 3.3 Wire Cancel (close, no-op) and Delete (proceed to `deleteElements`) buttons; preserve existing keyboard delete entry point so it routes through the same dialog.

## 4. Tests

- [x] 4.1 Update `packages/api/src/__tests__/nodeConfig.test.ts` (around 417-435): replace the soft-archive-to-ORPHANED expectation with release + hard-delete; assert linked `IncomingDevice` becomes `NEW`/`linkedDeviceId = null` and the `Device` row is deleted.
- [x] 4.2 Update `packages/api/src/routers/__tests__/incomingDevice.test.ts` as needed so it no longer assumes the delete path produces `ORPHANED`.
- [x] 4.3 Add a `deleteDeviceInternal` unit test covering: REGISTERED-with-board release+delete, UNREGISTERED-no-board hard delete, UNREGISTERED-with-stray-board release+delete, and RS-485 child preservation (children survive, `parentDeviceKey = null`, registration intact).
- [x] 4.4 Add a canvas component test asserting the Dialog opens, shows the released-count message for registered selections, and only deletes on confirm.

## 5. Verification

- [x] 5.1 `pnpm lint` and typecheck clean on changed packages.
- [x] 5.2 Targeted unit tests for `device-internal`, `nodeConfig`, `incomingDevice`, and the canvas dialog pass.
- [x] 5.3 `openspec validate update-node-delete-release-board --strict` passes.

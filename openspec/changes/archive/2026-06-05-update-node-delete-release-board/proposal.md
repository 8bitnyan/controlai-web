# Change: Release the discovered board back to the registration list when a node is deleted

## Why

Today, deleting a canvas node that backs a `REGISTERED` device **soft-archives** the `Device` to `ORPHANED` (`deleteDeviceInternal`, `packages/api/src/lib/device-internal.ts:76-108`). The board's `IncomingDevice` link is left as-is (`onDelete: SetNull` only nulls `linkedDeviceId`, the `status` stays `LINKED`), so the physical board **never re-appears in any registration candidate list**. The only recovery is the rarely-wired `incomingDevice.resetOrphanedBinding` path. The result: a deleted-then-recreated node cannot re-claim its own hardware, and `ORPHANED` rows accumulate as zombies that permanently squat their `realUuid`.

A UUID is the identity of a **physical board**, not of a canvas node. Deleting the node should free the board so the same hardware can be registered again from a new node. This change makes node deletion *release the board* and *hard-delete the orphaned `Device` row*, and upgrades the canvas delete confirmation from a native `window.confirm()` to a proper Dialog that tells the operator exactly what will be released.

## What Changes

- **BREAKING (behavior): `device.delete` on a `REGISTERED` device no longer soft-archives to `ORPHANED`.** Instead it (a) releases the linked `IncomingDevice` back to the candidate pool (`status = NEW`, `linkedDeviceId = null`) and (b) **hard-deletes** the `Device` row in one transaction. `realUuid` is not preserved on any row — the board's identity lives on its `IncomingDevice.hwid`, which is the source of truth.
- **Board re-publication**: because the released `IncomingDevice` returns to `status = NEW`, it re-appears in `incomingDevice.listClaimCandidates` / `listMatchesForNode`, so the same physical board can be re-registered from a new node with no manual reset step.
- **UNREGISTERED deletion unchanged but hardened**: still a hard-delete; additionally, if (rarely) a linked `IncomingDevice` exists it is released the same way.
- **RS-485 children are preserved, only unlinked**: deleting a parent node SHALL NOT delete its child `Device` rows. The existing `parentDeviceKey` `onDelete: SetNull` severs the parent link; children keep their own registration (`REGISTERED`, `realUuid`, board link) intact.
- **Canvas delete confirmation upgraded to a Dialog**: the native `window.confirm()` in `apps/web/components/canvas/canvas.tsx` is replaced with the project's Radix `Dialog` pattern (mirroring the building/floor delete dialogs). When the selection includes nodes whose device is not `UNREGISTERED`, the dialog SHALL state how many registered devices will be released back to the registration list.
- **Audit trail**: the release path SHALL write an `AuditLog` row recording the released board's `hwid` and the prior `realUuid`.
- **Tests**: unit coverage for the new `deleteDeviceInternal` release+hard-delete behavior (registered, unregistered-with-board, child-preservation), the `nodeConfig.save` removed-node path, and the canvas delete-confirmation dialog; update existing `nodeConfig.test.ts` / `incomingDevice.test.ts` expectations that asserted the old soft-archive behavior.

Non-goals:
- No DB schema migration (reuses existing `Device`, `IncomingDevice`, `IncomingDeviceStatus`, FK rules).
- Does not remove the `ORPHANED` enum value or the `resetOrphanedBinding` procedure — `ORPHANED` is still produced by the gateway registration-rejection path (`gateway.commitRegistration`) and that recovery flow is untouched.
- No bulk board management UI; this is strictly the node-deletion lifecycle.
- Factory-unclaimed boards (daemon-side) are out of scope — they are not represented by an org `IncomingDevice` row and are unaffected.

## Impact

- Affected specs: `device-lifecycle` (MODIFIED state machine + delete scenarios; ADDED node-deletion board-release, child-preservation, and delete-confirmation requirements).
- Affected code:
  - `packages/api/src/lib/device-internal.ts` (`deleteDeviceInternal` — release + hard-delete)
  - `packages/api/src/routers/nodeConfig.ts` (removed-node loop already calls `deleteDeviceInternal`; verify pool/broker context is available for release)
  - `packages/api/src/routers/device.ts` (`device.delete` — inherits new behavior)
  - `apps/web/components/canvas/canvas.tsx` (`handleDelete` — Dialog confirmation + released-count messaging)
  - `apps/web/stores/canvas-store.ts` (`getDeviceByCanvasNodeId` reused to count registered nodes in selection)
  - `apps/web/components/ui/dialog.tsx` (reused, no change)
  - Tests: `packages/api/src/__tests__/nodeConfig.test.ts`, `packages/api/src/routers/__tests__/incomingDevice.test.ts`, new `device-internal` test, canvas component test.

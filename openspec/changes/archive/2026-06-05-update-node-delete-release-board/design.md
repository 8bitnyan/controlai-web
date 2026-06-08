## Context

`deleteDeviceInternal` (`packages/api/src/lib/device-internal.ts:76-108`) is the single choke point for device removal, called by both `device.delete` (`packages/api/src/routers/device.ts:121-126`) and the `nodeConfig.save` removed-node loop (`packages/api/src/routers/nodeConfig.ts:219-236`). Current behavior:

- `UNREGISTERED` → hard delete (`device.delete-hard` audit).
- anything else → `UPDATE registrationState = 'ORPHANED'` (`device.soft-archive` audit), `Device` row kept, `realUuid` kept, linked `IncomingDevice.status` stays `LINKED` (only `linkedDeviceId` nulls via FK `SetNull`).

The board therefore never returns to the candidate list. `incomingDevice.resetOrphanedBinding` (`incomingDevice.ts:296-328`) is the only thing that flips a board back to `NEW`, and it is not invoked anywhere in the deletion path.

Decisions below were confirmed with the product owner:

```mermaid
flowchart TD
    A[Node deleted + autosave] --> B[nodeConfig.save detects removed]
    B --> C[deleteDeviceInternal per device]
    C --> D{linked IncomingDevice?}
    D -->|yes| E[IncomingDevice.status=NEW<br/>linkedDeviceId=null<br/>= board re-published]
    D -->|no| F[skip release]
    E --> G[Hard-delete Device row]
    F --> G
    G --> H[FK SetNull nulls children parentDeviceKey<br/>children survive, registration intact]
    G --> I[AuditLog device.delete-released]
```

## Goals / Non-Goals

- Goals
  - Deleting a node frees its physical board so the same hardware can be re-registered from a new node with zero manual reset.
  - No zombie `ORPHANED` rows produced by the deletion path; `realUuid` ownership lives only on `IncomingDevice.hwid`.
  - RS-485 children are never deleted as a side effect of deleting their parent; only the parent link is severed.
  - Operators get an explicit, on-brand confirmation dialog stating how many registered devices will be released.
- Non-Goals
  - Removing the `ORPHANED` enum value or `resetOrphanedBinding` (still used by the gateway registration-rejection path).
  - Any DB schema migration.
  - Factory-unclaimed (daemon-side) board handling.

## Decisions

- **Decision: collapse the soft-archive path into release + hard-delete.** In `deleteDeviceInternal`, for **every** state, first look up the linked `IncomingDevice` (`where: { linkedDeviceId: deviceKey }`); if present, set `status = 'NEW'`, `linkedDeviceId = null`. Then `DELETE` the `Device` row. Wrap both in a single `prisma.$transaction`. This makes `UNREGISTERED` and `REGISTERED` deletion converge on one code path (UNREGISTERED simply usually has no linked board).
  - Alternatives considered: (a) keep ORPHANED + auto-call `resetOrphanedBinding` from the delete loop — rejected: leaves zombie rows squatting `realUuid`, exactly the problem. (b) clear `realUuid` and keep the row as `UNREGISTERED` for reuse — rejected: two sources of truth for board identity; the product owner chose "IncomingDevice is the only source of truth, the Device row goes away."
- **Decision: children are preserved by the existing FK.** `Device.parentDeviceKey` is `onDelete: SetNull` (`schema.prisma:450-451`). Hard-deleting a parent automatically nulls each child's `parentDeviceKey` and leaves the child row, its `registrationState`, `realUuid`, and `IncomingDevice` link untouched. No extra code is required for children beyond an explicit test asserting it.
- **Decision: audit as `device.delete-released`** with metadata `{ priorRealUuid, releasedIncomingId, releasedHwid }` when a board was released, falling back to the existing `device.delete-hard` action when no board was linked. (Naming kept descriptive; the old `device.soft-archive` action is retired from this path.)
- **Decision: canvas confirmation Dialog.** Replace `window.confirm()` in `canvas.tsx:handleDelete` with a controlled Radix `Dialog` (same components as `buildings/[buildingId]/page.tsx:476-506`). Compute `releasedCount = selectedNodes.filter(n => { const d = getDeviceByCanvasNodeId(n.id); return d && d.registrationState !== 'UNREGISTERED'; }).length`. If `releasedCount > 0`, the dialog body states the boards will be released back to the registration list; otherwise a plain delete confirmation. Confirm proceeds to `deleteElements()` exactly as today (server release happens later on autosave/`nodeConfig.save`).
- **Decision: release timing = server-side on `nodeConfig.save`.** No new client mutation. The removed-node loop already calls `deleteDeviceInternal`, so the new behavior is picked up transactionally there, avoiding a race with autosave.

## Risks / Trade-offs

- **Risk: telemetry/registration history for a deleted board is lost** (hard delete, no ORPHANED tombstone). → Accepted by product owner (model A). Audit log retains `priorRealUuid`/`hwid` for forensic trace.
- **Risk: a board released mid-flight while still publishing could immediately re-appear as a `NEW` candidate.** → Acceptable and arguably correct; it is genuinely unclaimed again. No live-session invariant depends on `LINKED`.
- **Risk: existing tests assert soft-archive (`nodeConfig.test.ts:417-435`, `incomingDevice.test.ts:355-376`).** → These are updated as part of this change to assert release + hard-delete and child preservation.
- **Trade-off: `device.delete` callers that expected an `ORPHANED` row to remain queryable** will no longer find it. Grep confirms the delete path is the canvas/admin delete only; the gateway-rejection ORPHANED producer is a separate code path and is untouched.

## Migration Plan

- Pure behavior change; no data migration. Pre-existing `ORPHANED` rows from prior deletions remain and are still recoverable via `resetOrphanedBinding`; they are simply no longer produced by future deletions.
- Rollback: revert `deleteDeviceInternal` to the soft-archive branch and restore the prior tests; the Dialog change is independently revertible.

## Open Questions

- None blocking. (Whether to also add a one-off cleanup for pre-existing `ORPHANED` zombies is explicitly out of scope for this change.)

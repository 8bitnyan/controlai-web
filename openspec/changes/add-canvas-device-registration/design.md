## Context

Two device‑discovery mechanisms already exist:

1. **Gateway serial board‑CLI** → `RegistrationProposal` + `proposeRegistrationMatch` (capability `gateway-board-provisioning`). Heavyweight, multi‑step, gateway‑scoped.
2. **Live MQTT discovery** → the `mqtt-bridge` upserts `IncomingDevice` rows (status `NEW`) for any hwid it sees that no `Device.realUuid` already claims. The board firmware emits a top‑level `type` field (e.g. `MAIN`, `MODULES_VM`) which the bridge stores in `IncomingDevice.lastPayloadSnippet.type`. This is the "discovered" bucket surfaced in the Device Tree.

Canvas nodes are `Device` rows keyed by `(siteId, canvasNodeId)`. An unregistered node has a `Device` with `registrationState = UNREGISTERED`, `realUuid = null`. Binding = give it the real hwid + flip to `REGISTERED`. The admin `incomingDevice.link` mutation already does this binding but requires `Device.brokerId` to be pre‑set (canvas‑created devices have it null) and performs **no type matching**, so it is unsuitable for the canvas flow as‑is.

## Goals / Non-Goals

- Goals: register a device from the canvas with one click on a strictly type‑matched discovered device; make unregistered nodes visually unmistakable.
- Non-Goals: schema changes, fuzzy matching, bulk assign, replacing the board‑CLI flow.

## Decisions

- **Decision: Matching key = firmware `type` → `deviceTypeId`.** Reuse the device‑type registry: a discovered device with firmware code `C` matches node device type `T` iff some manifest `T` has `C ∈ firmwareTypeIds`. Extract `C` from `IncomingDevice.lastPayloadSnippet.type` (string; null/absent → unmatchable, excluded). This is exactly how `device-tree.tsx` already derives the firmware pill and how `registration-matcher.ts` resolves children, so we promote that logic to a single shared helper `firmwareToDeviceTypeId(code): string | null` in `@controlai-web/shared-types`.
  - Alternatives considered: matching by port `provides/accepts` tags — rejected; discovered devices carry no port metadata, only a firmware `type`. Matching by `reportedTypeLabel` — that field only exists on the board‑CLI `DiscoveredChild`, not on live `IncomingDevice`.

- **Decision: Pool scoping mirrors `listForSiteGroup`.** Candidate `IncomingDevice` rows are those whose `rootBrokerId` is a `Broker.id` under the node's `SiteGroup` (same query `incomingDevice.listForSiteGroup` uses), status `NEW`. This keeps the canvas query consistent with the Device‑Tree discovered list and avoids the `brokerId`‑on‑device requirement that blocks `incomingDevice.link`.

- **Decision: New dedicated procedures rather than extending `incomingDevice.link`.**
  - `incomingDevice.listMatchesForNode({ orgId, siteGroupId, deviceKey })` → query. Loads the node's `Device`, resolves its `deviceTypeId`, lists `NEW` `IncomingDevice` rows in the site‑group pool, filters to those whose `firmwareToDeviceTypeId(snippet.type) === device.deviceTypeId`. Returns `[{ id, hwid, firmwareTypeCode, lastSeenAt, lastTopic }]`.
  - `incomingDevice.assignToNode({ orgId, deviceKey, incomingId })` → mutation. Guards: device exists, `registrationState === 'UNREGISTERED'`, `realUuid === null`; incoming exists, `status === 'NEW'`; incoming pool root is under the device's site‑group; strict firmware‑type match holds. Then in a `$transaction`: update `Device` → `{ realUuid: incoming.hwid, registrationState: 'REGISTERED', registeredAt: now, registeredByUserId }`; update `IncomingDevice` → `{ status: 'LINKED', linkedDeviceId: deviceKey }`. Write audit `device.assign-discovered`.
  - Both use `ownerAdminProcedure` like the rest of `incomingDevice`.

- **Decision: Direct `UNREGISTERED → REGISTERED` transition is explicitly allowed for this path.** The `device-lifecycle` state‑machine requirement is updated (MODIFIED) to permit `UNREGISTERED → REGISTERED` via canvas discovered‑device assignment (and the analogous existing admin `incomingDevice.link`), without passing through `REGISTERING`. Rationale: live‑discovery binding is atomic — there is no async board handshake to gate on.

- **Decision: UI — assign section lives in `NodeDetailDialog`.** `DeviceNode` already opens `NodeDetailDialog` on click and already has `orgId`/`siteGroupId` via `useCanvasContext()`. Pass those + `device.deviceKey` into the dialog. When `device?.registrationState === 'UNREGISTERED'`, render an "Assign device" section that runs `incomingDevice.listMatchesForNode`; each row shows hwid (short), firmware code, last‑seen, and an **Assign** button → `assignToNode` → on success invalidate `device.list` + `incomingDevice.listForSiteGroup` and close. Empty state: "No matching discovered devices yet — power on the hardware so it announces itself." Only rendered for unregistered nodes.

- **Decision: Construction‑line overlay.** In `DeviceNode`, when unregistered, render an absolutely‑positioned, `pointer-events-none`, rounded, low‑opacity diagonal hatch overlay (CSS `repeating-linear-gradient`) above the card background but below the content, using the existing muted/border tokens. Keep the existing dashed border. Gated strictly on `isUnregistered` so registered nodes are visually unchanged.

## Risks / Trade-offs

- **Firmware `type` missing on a discovered row** (bridge captured a payload without `type`) → that row is simply excluded from matches. Mitigation: empty‑state copy nudges the operator; the Device Tree still shows the raw row.
- **Stale candidate** (device powered off after discovery) → assignment still succeeds (binds hwid); telemetry liveness will show it stale. Acceptable; matches existing `link` behavior.
- **Concurrent assignment** of the same incoming row to two nodes → second `assignToNode` fails its `status === 'NEW'` guard (already `LINKED`). Transaction + guard prevents double‑bind.

## Migration Plan

No data migration. New procedures are additive; `firmwareToDeviceTypeId` extraction is a pure refactor with identical behavior verified by unit tests. Rollback = revert the change; no persisted state shape changes.

## Open Questions

- None blocking. (Auto‑refresh of the match list via the existing `incoming-device-upserted` SSE sidecar is a possible follow‑up but out of scope; the query refetches on dialog open.)

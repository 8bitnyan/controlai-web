---
slash_convergence_launched_at: 2026-06-04T07:29:22.445Z
---
# Change: Canvas Device Registration — Assign Discovered Devices to Nodes

## Why

Today the only way to bind a real (discovered) device to a canvas node is the gateway serial board‑CLI flow (`gateway-board-provisioning`) or the admin Device‑Tree `incomingDevice.link` path. There is **no way to register a device directly from the pipeline canvas**, where operators actually model their topology. Operators see an `UNREGISTERED` node but cannot tell at a glance that it still needs hardware, nor can they pick a matching live‑discovered device for it. This change adds an in‑canvas registration affordance and a clear "under construction" visual for unregistered nodes.

## What Changes

- **Construction‑line visual for unregistered nodes**: every `UNREGISTERED` device node on the canvas SHALL render a diagonal hatch / hazard‑stripe overlay (in addition to the existing dashed border) so it visibly reads as "under construction / awaiting hardware". Registered/registering nodes are unaffected.
- **Assign‑discovered‑device section in the Node Detail dialog**: when an `UNREGISTERED` node is opened, the detail dialog SHALL show an "Assign device" section listing the live **discovered** devices (`IncomingDevice` rows, status `NEW`) in the node's broker pool whose firmware type **strictly matches** the node's device type (e.g. a `MODULES_VM` discovered device matches a VM‑sensor node; a gateway/`MAIN` board matches a gateway node). Each match has an **Assign** action.
- **Strict tag/type matching**: a discovered device matches a node only when the firmware `type` captured in `IncomingDevice.lastPayloadSnippet` resolves — via the device‑type registry's `firmwareTypeIds` — to the node's `deviceTypeId`. No non‑matching devices are offered.
- **New tRPC query** `incomingDevice.listMatchesForNode`: returns the strictly‑matching discovered devices for a given node's `Device` row.
- **New tRPC mutation** `incomingDevice.assignToNode`: binds a chosen discovered device to the node's `UNREGISTERED` `Device` — sets `realUuid = incoming.hwid`, `registrationState = REGISTERED`, stamps `registeredAt`/`registeredByUserId`, marks the `IncomingDevice` `LINKED`, and writes an audit row. Covers both sensor and gateway nodes.
- **Shared helper** `firmwareToDeviceTypeId(code)` exported from `@controlai-web/shared-types`, replacing the private copy in `registration-matcher.ts` and the inline copy in `device-tree.tsx`.
- **Tests**: unit coverage for the matcher helper, the two new tRPC procedures (match listing + assignment guards), and the construction‑line / assign‑section rendering; one Playwright happy‑path stub extending the existing canvas/register E2E.

Non‑goals:
- No DB schema migration (reuses existing `Device`, `IncomingDevice`, `IncomingDeviceStatus`).
- Does not replace or alter the gateway serial board‑CLI registration flow (`gateway-board-provisioning`); this is an additional, complementary path.
- No bulk / auto‑assign; assignment is one device to one node, user‑initiated.
- No new "fuzzy"/heuristic matching — strict firmware‑type match only.

## Impact

- Affected specs: `device-lifecycle` (new canvas‑registration requirements + state‑machine transition clarification).
- Affected code:
  - `packages/api/src/routers/incomingDevice.ts` (new query + mutation)
  - `packages/api/src/lib/list-unregistered-devices-in-pool.ts` / new matcher lib helper
  - `packages/api/src/lib/registration-matcher.ts` (use shared helper)
  - `packages/shared-types/src/device-types/*` (export `firmwareToDeviceTypeId`)
  - `apps/web/components/canvas/nodes/device-node.tsx` (construction overlay + pass context to dialog)
  - `apps/web/components/canvas/nodes/node-detail-dialog.tsx` (assign section)
  - `apps/web/components/devices/device-tree.tsx` (use shared helper)
  - `.slash/design/DESIGN.md` tokens reused for the hatch overlay.
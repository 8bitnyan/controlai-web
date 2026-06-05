---
name: "Board Claim Flow — bind incoming real boards to canvas nodes"
overview: "Implementation plan for OpenSpec change add-board-claim-flow: add MODULES_VM to the daejak-vm manifest; build a merged claimable-candidate pool (org IncomingDevice NEW + factory-qa-unclaimed) tRPC procedure; add an org-member (no admin gate) bind procedure that DB-binds a candidate to an UNREGISTERED canvas node; parse main-board NBIRTH info.devices[] into gateway+children canvas nodes; extend the canvas node detail dialog with an Assign/Claim section + Create-nodes-from-payload action; and reuse BOARD_PROVISION_SEQUENCE Web Serial for USB reprovision/default-cert injection of factory boards. Additive only, no schema migration. Builds on the sibling (approved, not-yet-implemented) change add-canvas-device-registration."
created: "2026-06-05T00:00:00.000Z"
last_updated: "2026-06-05T07:50:00.000Z"
isProject: false
type: "spec"
change_id: "add-board-claim-flow"
plan_status: "done"
trigger: "slash apply add-board-claim-flow — create a detailed implementation plan grounded in real files/symbols, with parallelization, TDD ordering, exact paths, and verification commands."
todos:
  - id: vm-manifest-firmware-ids
    content: "Add 'MODULES_VM' to firmwareTypeIds in daejak-vm.ts (keep 'DAEJAK_VM')."
    status: done
  - id: vm-snapshot-test
    content: "Update daejak.spec.ts case + regenerate snapshot for daejak-vm firmwareTypeIds."
    status: done
  - id: vm-resolution-assertion
    content: "Add assertion that firmwareToDeviceTypeId('MODULES_VM') resolves to 'daejak-vm'."
    status: done
  - id: pool-merge-tests
    content: "Write unit tests (red) for listClaimCandidates merge/de-dup/tag + daemon-degradation."
    status: done
  - id: pool-merge-procedure
    content: "Implement incomingDevice.listClaimCandidates merging org NEW IncomingDevice + factory-unclaimed, hwid-deduped, source-tagged."
    status: done
  - id: pool-graceful-degradation
    content: "Ensure daemon-unavailable path returns only org-discovered candidates without throwing."
    status: done
  - id: bind-tests
    content: "Write unit tests (red) for bind: org-discovered happy path, non-UNREGISTERED rejection, any-org-member allowed."
    status: done
  - id: bind-procedure
    content: "Add org-member (orgProcedure) bind procedure: set Device.realUuid, UNREGISTERED→REGISTERED, IncomingDevice.status=LINKED."
    status: done
  - id: bind-guards
    content: "Guard: reject when target node registrationState !== UNREGISTERED; enforce org-scoping only (no admin gate)."
    status: done
  - id: payload-parser-tests
    content: "Write unit tests (red) for the NBIRTH info.devices[] → gateway+children topology parser."
    status: done
  - id: payload-parser
    content: "Implement payload-topology parser reusing idBufferToHex/children-normalization from parseInboundEvent/extractChildren."
    status: done
  - id: usb-reprovision-sequence-tests
    content: "Write tests (red) for org-tenant reprovision command sequencing + default-cert injection."
    status: done
  - id: usb-reprovision-action
    content: "Reuse BOARD_PROVISION_SEQUENCE to push org group_id + broker URL + system-default cert + reboot for factory-unclaimed boards."
    status: done
  - id: usb-default-cert-util
    content: "Add standalone 'inject default cert' Web Serial utility action (group_id + broker + system-default cert/key/CA + reboot)."
    status: done
  - id: default-bundle-source
    content: "Resolve/confirm the system-default cert + org group_id + broker source for reprovision (server query)."
    status: done
  - id: canvas-create-from-payload-action
    content: "Add canvas-store action createNodesFromPayload consuming the parser (gateway addNode + per-child insertAutoCreatedNode)."
    status: done
  - id: canvas-create-from-payload-tests
    content: "Tests: gateway + N children generated from a representative DAEJAK_MAIN payload."
    status: done
  - id: dialog-assign-section
    content: "Extend node-detail-dialog with an Assign/Claim section listing merged candidates for UNREGISTERED nodes."
    status: done
  - id: dialog-bind-org-discovered
    content: "Selecting an org-discovered candidate binds DB-only and flips node to REGISTERED (invalidate queries, toast)."
    status: done
  - id: dialog-factory-usb-flow
    content: "Selecting a factory-unclaimed candidate launches USB reprovision before/at bind, then polls for org reappearance."
    status: done
  - id: dialog-create-from-payload-button
    content: "Add 'Create node(s) from payload' action button for candidates carrying a main-board payload."
    status: done
  - id: devices-tab-surface
    content: "(Secondary) Surface the merged candidate list + bind on the Devices tab."
    status: done
  - id: dialog-assign-tests
    content: "Component tests for the Assign/Claim section (renders for UNREGISTERED, hidden for REGISTERED, bind triggers mutation+invalidations)."
    status: done
  - id: verify-typecheck-build
    content: "pnpm -F web typecheck + changed-package builds pass."
    status: done
  - id: verify-tests
    content: "Unit/component tests for §1–§6 pass across shared-types, api, web."
    status: done
  - id: verify-manual-and-spec
    content: "Manual smoke per tasks §7.3 + openspec validate add-board-claim-flow --strict."
    status: done
  - id: daemon-move-contract
    content: "Confirm daemon move/clean contract for factory-qa-unclaimed; record answer in design.md Open Questions (mad-agent edits OpenSpec)."
    status: done
---

# Plan: Board Claim Flow — bind incoming real boards to canvas nodes

## Background & Research

### CRITICAL dependency — `add-canvas-device-registration` (sibling, approved, NOT yet in code)
`openspec/changes/add-canvas-device-registration/tasks.md` is `plan_status: approved` but **its code does not exist yet** — `rg "listMatchesForNode|assignToNode"` returns **NOT FOUND** in `packages/api` / `apps/web`. The board-claim design references `incomingDevice.listMatchesForNode` / `assignToNode` and the node-detail "Assign device" section as if they exist; they do not. Two facts drive this plan:
1. The **real, existing** DB-bind primitive today is `incomingDevice.link` (see below) — it already implements the exact spec bind (set `realUuid`, `UNREGISTERED→REGISTERED`, `IncomingDevice.status=LINKED`). This plan builds the claim bind by **extending the `link` pattern** rather than depending on the not-yet-built `assignToNode`.
2. The node-detail dialog Assign section + prop wiring (`orgId`, `siteGroupId`, `deviceKey`) is owned by `add-canvas-device-registration` §4. This plan **assumes that wiring may be absent** and includes the prop-passing as part of its own UI tasks so it is self-contained. If `add-canvas-device-registration` lands first, the UI coder reconciles (extends the existing section) instead of creating it.

### Verification / package facts (discovered)
- pnpm@9.15.0, turbo. Per-package scripts: every target package has `test: "vitest run"` and `typecheck: "tsc --noEmit"`.
- Package names: `@controlai-web/shared-types`, `@controlai-web/api`, web app is just `web`.
- Commands: `pnpm -F @controlai-web/shared-types test`, `pnpm -F @controlai-web/api test`, `pnpm -F web test`, `pnpm -F web typecheck`. Snapshot update: `pnpm -F @controlai-web/shared-types test -- -u`.

### §1 MODULES_VM — device-type registry
- `packages/shared-types/src/device-types/manifests/daejak/daejak-vm.ts` line 9:
  ```ts
  firmwareTypeIds: ['DAEJAK_VM'],
  ```
  Full manifest is `registerDeviceType({ id:'daejak-vm', displayName:'DAEJAK VM', manufacturer:'DAEJAK', model:'VM', category:'sensor', firmwareTypeIds:['DAEJAK_VM'], visual:{...}, ports:[], defaultSignal:{...}, constraints:{...} })`.
- Snapshot test `packages/shared-types/src/device-types/__tests__/manifests/daejak.spec.ts` lines 3-6 `cases` array carries `{ id:'daejak-vm', category:'sensor', firmwareTypeIds:['DAEJAK_VM'], modulePath:'../../manifests/daejak/daejak-vm' }`; line ~20 asserts `manifest?.firmwareTypeIds).toEqual(firmwareTypeIds)` then `toMatchSnapshot()`.
- Snapshot file `…/__snapshots__/daejak.spec.ts.snap` lines 60-62 hold `firmwareTypeIds: ["DAEJAK_VM"]` — regenerate with `-u`.
- Firmware→deviceType resolver `packages/api/src/lib/registration-matcher.ts` lines 11-19:
  ```ts
  function firmwareToDeviceTypeId(firmwareTypeCode: string): string | null {
    const candidates = listDeviceTypes({ category: 'sensor' })
      .filter((m) => m.firmwareTypeIds.includes(firmwareTypeCode))
      .map((m) => m.id).sort();
    ...
    return candidates[0] ?? null;
  }
  ```
  Once `'MODULES_VM'` is in the array, `firmwareToDeviceTypeId('MODULES_VM')` returns `'daejak-vm'` automatically — assert this in `packages/api/src/lib/__tests__/registration-matcher.test.ts`.

### §2/§3 Candidate pool + bind — API
- `packages/api/src/routers/incomingDevice.ts` (lines 1-187). **All procedures currently use `ownerAdminProcedure`** (import line 6). Procedure base types available in `packages/api/src/trpc.ts`: `publicProcedure` (24), `protectedProcedure` (45), `orgProcedure` = `isOrgMember` (88), `ownerAdminProcedure` = `isOwnerOrAdmin` (134), `systemAdminProcedure` (144). **Bind MUST use `orgProcedure`** (any org member, org-scoped, no admin gate) per spec "Any org member may bind".
- Existing bind primitive `incomingDevice.link` (lines 81-112): input `{ orgId, incomingId, deviceId }`; validates device `UNREGISTERED` + `realUuid===null`; `$transaction`: `Device.update({ realUuid: incoming.hwid, registrationState: 'REGISTERED' })` + `IncomingDevice.update({ status: 'LINKED', linkedDeviceId })`. **This is the template for the new bind.**
- `listForSiteGroup` (lines 40-71): input `{ orgId, siteGroupId, status?, take?, skip? }`; resolves `siteGroupId → brokerIds` (pool roots) then queries `IncomingDevice` — reuse this brokers-under-siteGroup pattern for the org half of the merged pool, filtering `status: 'NEW'`.
- Factory half — `packages/api/src/routers/admin.ts`: `listUnclaimedBoards()` (lines 21-39) resolves the org `ControlaiInstance`, calls `callDaemon<DaemonUnclaimedSite[]>(instance, '/v1/tenants/factory-qa-unclaimed/sites')`, maps `realUuid|real_uuid`, `lastSeenAt|last_seen_at`, `lastSignalPreview|last_signal_preview` → `UnclaimedSiteRow`, filters empty `realUuid`, and **catches all errors → returns `[]` (graceful degradation already built-in)**. `unclaimedBoards.list` (lines 43-54) is the `ownerAdminProcedure` wrapper. Reuse `listUnclaimedBoards()` directly inside `listClaimCandidates`.
- Daemon client `packages/api/src/lib/daemon-client.ts` `callDaemon<T>(instance, path, options?)` (lines 23-70): decrypts bearer token, 30s timeout, throws `DaemonError` on failure (already wrapped by `listUnclaimedBoards`).
- De-dup key: org row `hwid` vs factory `realUuid` (board UUID). Prefer org-discovered on collision (spec). Tag `source: 'org-discovered' | 'factory-unclaimed'`.

### Prisma models (`packages/db/prisma/schema.prisma`)
- `Device` (416-448): `deviceKey` PK, `siteId`(→Site, "siteGroupId"), `canvasNodeId`, `brokerId`, `deviceTypeId`, `registrationState` enum, `realUuid?`, `parentDeviceKey?` self-FK, `portBindings` Json, `registeredAt`, `registeredByUserId`. Unique `(siteId, canvasNodeId)`.
- `IncomingDevice` (450-469): `id` PK, `rootBrokerId`, `hwid`, `lastPayloadSnippet` Json (carries firmware `type` + NBIRTH payload), `status` enum, `linkedDeviceId?` unique. Unique `(rootBrokerId, hwid)`.
- Enums: `DeviceRegistrationState` = UNREGISTERED|REGISTERING|REGISTERED|ORPHANED (346-351); `IncomingDeviceStatus` = NEW|LINKED|DISMISSED|PINNED (360-365).

### §4 Payload → topology
- Children live in NBIRTH `info.devices[]`. Two existing normalizers (NO shared module yet — reuse the *logic*, optionally extract):
  - `apps/simulator/src/manager.ts` `parseInboundEvent` (186-284): reads `decoded.info.devices[]` (217-220), normalizes each child `{ ...obj, idHex }` via `idBufferToHex(obj.id)` (231); `idBufferToHex` (152-161) → 12-byte uppercase hex.
  - `apps/mqtt-bridge/src/mqtt-manager.ts` `extractChildren(parsed, parentHwid)` (91-115) + `idBufferToHex` (61): same shape, tags `_parentHwid`.
  - Per-child fields observed: `id` (buffer/array → `idHex`), `type` (firmware code, e.g. `'DAEJAK_VM'`/`'MODULES_VM'`), plus firmware-defined extras.
- USB-discovered analogue `apps/web/lib/board-cli/parse-status-output.ts` `parseStatusOutput` (31) → `bus485.children: Array<{ raw, reportedTypeLabel }>` — not the payload path but the same child concept; `parse-discovered-child.ts` `parseDiscoveredChild` (12) decodes address/firmwareType/serial from a raw hex child.
- Canvas store `apps/web/stores/canvas-store.ts`: `addNode(deviceTypeId, position)` (218) creates a node (random UUID); `insertAutoCreatedNode(spec:{deviceTypeId,parentNodeId,label}, gatewayPosition, idx)` (292) creates a child node + edge `{ source: parentNodeId, target: childNodeId }` (311-316), returns new node id. `nodeDevices: Map<string, DeviceRow>` (60) maps canvasNodeId→device; `DeviceRow` (39-49) has `registrationState`, `realUuid`, `parentDeviceKey`, `deviceTypeId`.

### §5 UI
- `apps/web/components/canvas/nodes/node-detail-dialog.tsx` (1-188): `NodeDetailDialog({ open, onClose, manifest, data, device, identity, onEditConfig })`. Reads `device.registrationState` (119), `device.deviceKey` (123), `identity` (121) as read-only. Insert Assign/Claim section after the identity block (~line 125, before Inputs at 129). Currently **purely presentational, no tRPC** — UI coder must pass `orgId`/`siteGroupId`/`deviceKey` props from the parent (`device-node.tsx` / `canvas.tsx`).
- Devices tab `apps/web/components/devices/devices-client.tsx` (1-144): `DevicesClient({ orgId, projectId, siteGroupId })`, table cols at 97-100; uses `trpc.device.list.useQuery()` (57). Secondary candidate surface.
- Page `apps/web/app/(app)/orgs/[orgId]/projects/[projectId]/sites/[siteId]/page.tsx` renders `Canvas` with orgId/projectId/siteGroupId/siteId.

### §6 USB reprovision
- Sequence `packages/api/src/lib/board-cli-spec.ts` `BOARD_PROVISION_SEQUENCE` (57-69):
  ```ts
  [
    { kind:'single', itemId:'group_id', commandWord:'group_id' },
    { kind:'single', itemId:'broker',   commandWord:'broker' },
    { kind:'chunked', itemId:'certca',     openCommand:'certca set',     closeCommand:'certca end' },
    { kind:'chunked', itemId:'certclient', openCommand:'certclient set', closeCommand:'certclient end' },
    { kind:'chunked', itemId:'certkey',    openCommand:'certkey set',    closeCommand:'certkey end' },
    { kind:'plain', itemId:'reboot', command:'reboot' },
  ]
  ```
  Plus timing/regex constants (`BOARD_INTER_CHUNK_DELAY_MS=50`, `BOARD_POST_CHUNK_OPEN_DELAY_MS=200`, `BOARD_POST_CHUNK_CLOSE_DELAY_MS=300`, `BOARD_INTER_COMMAND_DELAY_MS=250`, `BOARD_PRE_REBOOT_DELAY_MS=500`, `BOARD_PROMPT_REGEX`, `BOARD_CHUNKED_SUCCESS_REGEX`).
- Driver `apps/web/lib/board-cli/use-provisioning.ts` (1-304): imports `BOARD_PROVISION_SEQUENCE` from `@controlai-web/api` (line 8); fetches `utils.gateway.getProvisioningBundle.fetch()` (93) → `{ groupId, endpointURL, rootCaHex, clientCertHex, clientKeyHex }`; iterates the sequence (178) sending via `CliSession.sendCommand()` (`cli-session.ts` line 80).
- Adapter `apps/web/lib/board-cli/web-serial-adapter.ts` `webSerialAdapter.requestPort()` (54) / `getGrantedPorts()` (67) over `navigator.serial`.
- Bundle source `packages/api/src/routers/gateway.ts` `getProvisioningBundle` (798-838): returns **per-gateway** certs (`Gateway.{groupId, endpointURL, *PemEnc}`). **GAP:** spec needs the *system-default* cert + *org* group_id/broker for a board that has no gateway yet. See Risk Areas + `default-bundle-source` todo.

### §8 Open dependency
- Daemon has no device-move endpoint (design.md Open Questions). §8.1 requires recording the answer in `design.md` — **OpenSpec edit, owned by mad-agent, NOT the planner/coders.**

## Testing Plan
(TDD: write the listed test first where a `*-tests` id exists, watch it fail, then implement the paired code id.)
- [x] `vm-snapshot-test`: Update `daejak.spec.ts` `cases` daejak-vm entry to `firmwareTypeIds: ['DAEJAK_VM','MODULES_VM']`; run `pnpm -F @controlai-web/shared-types test -- -u` to regenerate `daejak.spec.ts.snap`; confirm both ids snapshotted.
- [x] `vm-resolution-assertion`: In `packages/api/src/lib/__tests__/registration-matcher.test.ts` assert `firmwareToDeviceTypeId('MODULES_VM') === 'daejak-vm'` AND `firmwareToDeviceTypeId('DAEJAK_VM') === 'daejak-vm'` (regression).
- [x] `pool-merge-tests`: In `packages/api/src/routers/__tests__/incomingDevice.test.ts` (reuse `makePrisma`/`makeCaller`, `vi.mock('../../lib/daemon-client')`): org NEW + factory rows merged; hwid collision keeps the org-discovered entry; each result tagged correct `source`; daemon-throw path yields only org rows (no throw / no error surfaced).
- [x] `bind-tests`: org-discovered bind happy path (asserts `Device.realUuid=hwid`, `registrationState='REGISTERED'`, `IncomingDevice.status='LINKED'`); non-`UNREGISTERED` node → rejection error; bind invoked by a **non-admin org member** session succeeds (org-scope only).
- [x] `payload-parser-tests`: feed a representative DAEJAK_MAIN NBIRTH (`info.devices[]` with N children incl. a `MODULES_VM`) → assert one gateway spec + N child specs with normalized `idHex` + resolved `deviceTypeId`.
- [x] `canvas-create-from-payload-tests`: `apps/web/stores/__tests__/…` store test — `createNodesFromPayload(payload)` yields 1 gateway node + N child nodes + N parent→child edges.
- [x] `usb-reprovision-sequence-tests`: extend `apps/web/lib/board-cli/__tests__/provisioning-reducer.test.ts` / `cli-session.test.ts` patterns — org-tenant reprovision emits `group_id`→`broker`→cert chunks→`reboot` in order with default-cert material; default-cert utility emits the same minus claim context.
- [x] `dialog-assign-tests`: `apps/web/components/canvas/__tests__/node-detail-dialog.spec.tsx` (mock tRPC) — section renders candidates for UNREGISTERED, hidden for REGISTERED, bind button fires mutation + invalidates `device.list` + `incomingDevice.listClaimCandidates`/`listForSiteGroup`.

## Implementation Plan

### §1 Device-type registry — MODULES_VM
- [x] `vm-manifest-firmware-ids`: Edit `packages/shared-types/src/device-types/manifests/daejak/daejak-vm.ts` line 9 → `firmwareTypeIds: ['DAEJAK_VM', 'MODULES_VM']`.
- [x] `vm-snapshot-test`: Update `…/__tests__/manifests/daejak.spec.ts` daejak-vm case; regenerate snapshot (`-u`).
- [x] `vm-resolution-assertion`: Add `MODULES_VM → daejak-vm` (and DAEJAK_VM regression) assertions in `packages/api/src/lib/__tests__/registration-matcher.test.ts`.

### §2 Candidate pool (API)
- [x] `pool-merge-tests`: Author the merge/de-dup/tag + degradation unit tests in `incomingDevice.test.ts` (red).
- [x] `pool-merge-procedure`: Add `incomingDevice.listClaimCandidates` (`orgProcedure`) in `packages/api/src/routers/incomingDevice.ts`: input `{ orgId, siteGroupId }`; org half via the `listForSiteGroup` brokers-under-siteGroup pattern filtered `status:'NEW'`; factory half via imported `listUnclaimedBoards(orgId, prisma)` from `admin.ts` (extract/export it if currently private); merge + de-dup by `hwid`/`realUuid` (prefer org-discovered) + tag `source`. Return shape `{ hwid, source, firmwareTypeCode?, lastSeenAt, lastTopic?, hasPayload }[]`.
- [x] `pool-graceful-degradation`: Rely on `listUnclaimedBoards`' existing try/catch→`[]`; assert no throw when daemon down (covered by `pool-merge-tests`).

### §3 Bind board → canvas node (API)
- [x] `bind-tests`: Author bind unit tests (red).
- [x] `bind-procedure`: Add `incomingDevice.bindCandidateToNode` (`orgProcedure`) modeled on `link` (81-112): input `{ orgId, siteGroupId, deviceKey, hwid }`; `$transaction` sets `Device.{ realUuid: hwid, registrationState:'REGISTERED', registeredAt, registeredByUserId }` and upserts the matching `IncomingDevice.{ status:'LINKED', linkedDeviceId }` (match by `(rootBrokerId∈pool, hwid)`). org-discovered = DB-only (no USB).
- [x] `bind-guards`: Reject (`BAD_REQUEST`/`CONFLICT`) when `Device.registrationState !== 'UNREGISTERED'` or `realUuid !== null`; enforce org-scoping via `orgProcedure` only — **no admin gate**.

### §4 Create canvas nodes from payload (parser + store action)
- [x] `payload-parser-tests`: Author parser test (red) in `packages/api/src/lib/__tests__/payload-topology.test.ts`.
- [x] `payload-parser`: New `packages/api/src/lib/payload-topology.ts` exporting `parsePayloadTopology(payload): { gateway:{...}, children:Array<{ idHex, deviceTypeId|null, label }> }`; reuse `idBufferToHex` logic + `info.devices[]` extraction (mirror `parseInboundEvent` 217-231) and `firmwareToDeviceTypeId` for each child `type`.
- [x] `canvas-create-from-payload-action`: In `apps/web/stores/canvas-store.ts` add `createNodesFromPayload(payload, gatewayPosition)` — call `addNode` for the gateway then `insertAutoCreatedNode` per child (importing `parsePayloadTopology` from `@controlai-web/api`).
- [x] `canvas-create-from-payload-tests`: Store test asserting gateway + N children + edges.

### §5 Assign/Claim UI (canvas node detail dialog)
- [x] `dialog-assign-section`: In `node-detail-dialog.tsx` (+ pass `orgId`/`siteGroupId`/`deviceKey` props from `device-node.tsx`) render an Assign/Claim section (only when `registrationState==='UNREGISTERED'`) calling `incomingDevice.listClaimCandidates`; list `hwid`(short)/`source`/`firmwareTypeCode`/`lastSeenAt`; empty-state copy.
- [x] `dialog-bind-org-discovered`: org-discovered candidate → call `incomingDevice.bindCandidateToNode`; on success toast + invalidate `device.list` & `incomingDevice.listClaimCandidates`/`listForSiteGroup` + close.
- [x] `dialog-factory-usb-flow`: factory-unclaimed candidate → launch USB reprovision (§6) first; after reboot poll `listClaimCandidates` until it appears as org-discovered, then bind.
- [x] `dialog-create-from-payload-button`: For candidates with `hasPayload`, add "Create node(s) from payload" → `createNodesFromPayload`.
- [x] `devices-tab-surface`: (Secondary) Add the merged candidate list + bind affordance to `devices-client.tsx`.
- [x] `dialog-assign-tests`: Component tests (mock tRPC) per Testing Plan.

### §6 USB reprovision + default-cert injection (web)
- [x] `default-bundle-source`: Add/confirm a server query for **system-default** cert + **org** group_id + broker (the reprovision target). Options: extend `gateway.ts` with `getDefaultProvisioningBundle({ orgId, siteGroupId })` sourcing org `ControlaiInstance` broker + the system-default cert (see `add-default-daemon-sandbox`). **Confirm where the system-default cert is stored before coding** (Risk Areas).
- [x] `usb-reprovision-sequence-tests`: Author sequencing tests (red), reusing existing provisioning test patterns.
- [x] `usb-reprovision-action`: Add a reprovision entry-point in `apps/web/lib/board-cli/` reusing `BOARD_PROVISION_SEQUENCE` + `webSerialAdapter` + `CliSession`, fed by `default-bundle-source` to push org group_id + broker + system-default cert + reboot.
- [x] `usb-default-cert-util`: Standalone "inject default cert" action (group_id + broker + system-default cert/key/CA + reboot) — a thin caller over the same sequence, no claim context.

### §7 Verification
- [x] `verify-typecheck-build`: `pnpm -F web typecheck` (+ `pnpm -F @controlai-web/shared-types typecheck`, `pnpm -F @controlai-web/api typecheck`); `pnpm build` filtered to changed packages.
- [x] `verify-tests`: `pnpm -F @controlai-web/shared-types test`, `pnpm -F @controlai-web/api test`, `pnpm -F web test` all green for changed scope.
- [x] `verify-manual-and-spec`: Manual smoke per tasks §7.3 (org-discovered DB-only bind → REGISTERED; factory board USB-reprovision → reappears → bind; MODULES_VM children labeled) + `openspec validate add-board-claim-flow --strict`.

### §8 Open dependency (mad-agent owns the OpenSpec edit)
- [x] `daemon-move-contract`: Confirm daemon move/clean contract for `factory-qa-unclaimed`; mad-agent records the answer in `openspec/changes/add-board-claim-flow/design.md` Open Questions. **Planner/coders do not edit OpenSpec.**

## Delegation Notes

### Batch 1 (fully parallel — disjoint files)
- [x] Coder A — §1 MODULES_VM → files: `packages/shared-types/src/device-types/manifests/daejak/daejak-vm.ts`, `packages/shared-types/src/device-types/__tests__/manifests/daejak.spec.ts`, `…/__snapshots__/daejak.spec.ts.snap`, `packages/api/src/lib/__tests__/registration-matcher.test.ts`. (todos: vm-manifest-firmware-ids, vm-snapshot-test, vm-resolution-assertion)
- [x] Coder B — §2+§3 API (shared file → single owner) → files: `packages/api/src/routers/incomingDevice.ts`, `packages/api/src/routers/__tests__/incomingDevice.test.ts`, and **export** `listUnclaimedBoards` from `packages/api/src/routers/admin.ts` (add export only; no logic change). (todos: pool-merge-tests, pool-merge-procedure, pool-graceful-degradation, bind-tests, bind-procedure, bind-guards)
- [x] Coder C — §4 parser → files: `packages/api/src/lib/payload-topology.ts`, `packages/api/src/lib/__tests__/payload-topology.test.ts`. (todos: payload-parser-tests, payload-parser)

### Batch 2 (after Batch 1 — disjoint files; need parser + bundle source ready)
- [x] Coder D — §6 board-cli libs → files: `apps/web/lib/board-cli/*` (new reprovision + default-cert modules + use-provisioning.ts edits) and `packages/api/src/routers/gateway.ts` (add `getDefaultProvisioningBundle`), plus `apps/web/lib/board-cli/__tests__/*`. (todos: default-bundle-source, usb-reprovision-sequence-tests, usb-reprovision-action, usb-default-cert-util)
- [x] Coder E — §4 store action → files: `apps/web/stores/canvas-store.ts`, `apps/web/stores/__tests__/*`. (todos: canvas-create-from-payload-action, canvas-create-from-payload-tests)

### Batch 3 (after Batch 2 — single owner of node-detail-dialog.tsx)
- [x] Coder F — §5 UI integration → files: `apps/web/components/canvas/nodes/node-detail-dialog.tsx`, `apps/web/components/canvas/nodes/device-node.tsx` (prop pass-through only), `apps/web/components/devices/devices-client.tsx`, `apps/web/components/canvas/__tests__/node-detail-dialog.spec.tsx`. Consumes B (listClaimCandidates/bind), D (reprovision+bundle), E (createNodesFromPayload). (todos: dialog-assign-section, dialog-bind-org-discovered, dialog-factory-usb-flow, dialog-create-from-payload-button, devices-tab-surface, dialog-assign-tests)

### Batch 4 (final)
- [x] Verification + spec validate (todos: verify-typecheck-build, verify-tests, verify-manual-and-spec). mad-agent handles `daemon-move-contract` (OpenSpec edit).

### Dependencies
- §5 (UI) depends on §2/§3 (procedures), §4 (store action + parser), §6 (reprovision + bundle) → Batch 3 last.
- §6 `usb-*` depends on `default-bundle-source` → do bundle source first within Coder D.
- §4 store action (Coder E) depends on §4 parser (Coder C, Batch 1).
- §1 is fully independent → Batch 1, any order.
- `add-canvas-device-registration` may land in parallel; if its node-detail Assign section exists when Coder F starts, **extend** it rather than duplicate.

### Risk Areas
- **node-detail-dialog.tsx collision**: §5 and §6 both want to touch the dialog. Resolved by making Coder F the sole owner of the dialog; §6 (Coder D) stays in `board-cli/*` + `gateway.ts` and exports functions Coder F calls.
- **System-default cert source unknown**: `getProvisioningBundle` only returns per-gateway certs. `default-bundle-source` must locate the system-default cert/group/broker (cross-ref `add-default-daemon-sandbox`); confirm before §6 ships. If unavailable, §6 is blocked — flag to mad-agent.
- **`assignToNode`/`listMatchesForNode` do not exist** (sibling change unbuilt): this plan deliberately builds on `incomingDevice.link` and adds its own `listClaimCandidates`/`bindCandidateToNode`, so it does not hard-depend on `add-canvas-device-registration`.
- **Procedure auth**: bind MUST be `orgProcedure` (not `ownerAdminProcedure`); reviewer should confirm `isOrgMember` enforces org membership on `{ orgId }` input.
- **Double-claim / move-cleanup**: accepted as deferred per design.md; no atomic guard required in v1.

## Done Criteria
- [x] All frontmatter `todos` are `status: done` and matching body checkboxes are `[x]`.
- [x] `firmwareToDeviceTypeId('MODULES_VM') === 'daejak-vm'`; daejak-vm snapshot shows both ids.
- [x] `listClaimCandidates` merges/de-dups/tags and degrades gracefully (tests green).
- [x] `bindCandidateToNode` performs DB-only bind for any org member with UNREGISTERED-only guard (tests green).
- [x] Payload parser + `createNodesFromPayload` produce gateway + N children (tests green).
- [x] Assign/Claim section binds org-discovered DB-only and routes factory-unclaimed through USB reprovision (component tests green).
- [x] USB reprovision + default-cert utility emit the correct command sequence (tests green).
- [x] `pnpm -F web typecheck` + `…/shared-types` + `…/api` typecheck pass; `pnpm -F web test`, `pnpm -F @controlai-web/api test`, `pnpm -F @controlai-web/shared-types test` pass.
- [x] `openspec validate add-board-claim-flow --strict` passes; tasks.md §1–§7 reconciled.
- [x] OpenSpec tasks mapped: §1→vm-*, §2→pool-*, §3→bind-*, §4→payload-*/canvas-*, §5→dialog-*/devices-tab, §6→usb-*/default-bundle-source, §7→verify-*, §8→daemon-move-contract (mad-agent).

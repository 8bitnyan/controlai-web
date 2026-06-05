## 1. Device-type registry — MODULES_VM
- [x] 1.1 Add `'MODULES_VM'` to `firmwareTypeIds` in `packages/shared-types/src/device-types/manifests/daejak/daejak-vm.ts` (keep `'DAEJAK_VM'`).
- [x] 1.2 Update the daejak manifest snapshot test (`packages/shared-types/src/device-types/__tests__/manifests/__snapshots__/daejak.spec.ts.snap`) and add an assertion that firmware-type resolution maps `MODULES_VM → daejak-vm`.

## 2. Candidate pool (API)
- [x] 2.1 Add a tRPC procedure (e.g. `incomingDevice.listClaimCandidates({ orgId, siteGroupId })`) returning a merged, hwid-deduplicated list of org `IncomingDevice` (status `NEW`) + `factory-qa-unclaimed` boards (via the existing `admin.unclaimedBoards.list` daemon call), each tagged `source: 'org-discovered' | 'factory-unclaimed'`.
- [x] 2.2 Graceful degradation: if the daemon is unavailable, return only org-discovered candidates (no throw).
- [x] 2.3 Unit tests for the merge/de-dup/tagging logic.

## 3. Bind board → canvas node (API)
- [x] 3.1 Add/extend a tRPC procedure to bind a candidate to an `UNREGISTERED` canvas node: set `Device.realUuid`, transition `UNREGISTERED → REGISTERED`, set `IncomingDevice.status = LINKED` (reuse `incomingDevice.link`/`assignToNode` + register-handshake COMMIT patterns from `gateway.ts`).
- [x] 3.2 Guard: reject when target node is not `UNREGISTERED`.
- [x] 3.3 Permission: allow any org member (no admin gate); enforce org-scoping only.
- [x] 3.4 Tests: org-discovered bind happy path, non-UNREGISTERED rejection, non-admin allowed.

## 4. Create canvas nodes from payload (API + web)
- [x] 4.1 Add a helper that parses a main-board NBIRTH payload (`info.devices[]`) into a gateway node + child sensor node specs (reuse the children-normalization shared with `parseInboundEvent` / `parse-status-output.ts`).
- [x] 4.2 Add a tRPC procedure / canvas-store action to create the gateway + child nodes from a candidate's payload.
- [x] 4.3 Tests: gateway + N children generated from a representative DAEJAK_MAIN payload.

## 5. Assign/Claim UI (canvas node detail dialog)
- [x] 5.1 Extend the canvas node detail dialog (building on `add-canvas-device-registration`) with an Assign/Claim section listing merged candidates for `UNREGISTERED` nodes.
- [x] 5.2 Selecting an `org-discovered` candidate binds it (DB-only) and converts the node to `REGISTERED`.
- [x] 5.3 Selecting a `factory-unclaimed` candidate prompts the USB reprovision flow (see §6) before/at bind.
- [x] 5.4 Add a "Create node(s) from payload" action for candidates with a main-board payload.
- [x] 5.5 (Secondary) Devices-tab list surface for the same candidate list + bind.

## 6. USB reprovision + default-cert injection (web)
- [x] 6.1 Reuse `BOARD_PROVISION_SEQUENCE` (`packages/api/src/lib/board-cli-spec.ts`) + the Web Serial adapter from `add-gateway-board-provisioning` to push org `group_id` + broker URL + system-default cert + reboot for a `factory-unclaimed` board.
- [x] 6.2 Standalone "inject default cert" USB utility action (group_id + broker + system-default cert/key/CA + reboot).
- [x] 6.3 Post-reboot UX: poll for the board reappearing as an org `IncomingDevice`, then continue the bind.
- [x] 6.4 Tests for the provisioning command sequencing (reuse existing provisioning test patterns).

## 7. Verification
- [x] 7.1 `pnpm -F web typecheck` + relevant package builds pass.
- [x] 7.2 Unit/component tests for §1–§6 pass.
- [x] 7.3 Manual: an org-discovered board binds DB-only to a node and goes `REGISTERED`; a factory-unclaimed board is USB-reprovisioned, reappears on the org broker, and binds; `MODULES_VM` children are labeled correctly.

## 8. Open dependency (flagged — confirm before §6 ships broadly)
- [x] 8.1 Confirm daemon API contract for moving/cleaning a board out of `factory-qa-unclaimed` (explicit move/delete vs lingering-then-expire). Record the answer in `design.md` Open Questions.

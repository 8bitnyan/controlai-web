# Interview Summary — add-board-claim-flow

Date: 2026-06-04
Author: mad-agent (interview conducted directly with user)

## Reframed intent (lightweight, DB-centric registration — NOT a heavyweight claim/OTA system)

The user explicitly pushed back on a heavyweight claim flow: "claim 작업이 너무 복잡한데? 우리가 uuid 리스트를 이미 대조할 수 있어." and "지금은 보안보다 들어오는 디바이스를 바로바로 등록하는 게 더 필요." The goal is **fast, low-friction binding of incoming real boards to canvas device nodes**, reusing the existing discovery + canvas-registration machinery. Security (claim codes, per-board PKI, double-claim races) is explicitly deferred.

## Locked decisions

1. **Reconfig transport**: USB Web Serial reprovisioning (reuse `BOARD_PROVISION_SEQUENCE`). BUT USB is only needed when the board is NOT already arriving on the org broker. If a board is already discovered on the org broker, registration is **DB-only** (bind canvas node ↔ board hwid). USB also exposed as a standalone "inject default cert" utility.
2. **Proof of possession**: NONE for now. Any org member can match/register (friction minimized). No claim code/QR/token.
3. **Candidate pool (UUID list)**: BOTH merged — (a) org broker-pool `IncomingDevice` discovered rows (status NEW), and (b) `factory-qa-unclaimed` tenant boards via `admin.unclaimedBoards.list` (daemon REST).
4. **Binding target & UX**: In the **canvas node detail dialog**, an **Assign/Claim** section (extend the existing `add-canvas-device-registration` change). User selects a candidate board → it binds (realUuid set, UNREGISTERED → REGISTERED) and "converts naturally". PLUS a **"Create node(s) from payload"** button that auto-generates canvas nodes from the incoming main-board NBIRTH JSON payload (gateway + RS-485 children tree). Both manual-match and auto-create supported.
5. **Cert model**: Keep factory **system-default certs** (no per-board PKI issuance in this spec). USB can inject the default cert separately.
6. **Unclaim / factory reset**: OUT OF SCOPE → follow-up spec.
7. **Daemon device-move dependency**: UNKNOWN — daemon has no device-move/claim endpoint today. Design must FLAG this as an open dependency to confirm with the daemon/firmware team. v1 assumption: no daemon-side move; a factory-unclaimed board reaches the org broker only after USB reprovision of its group_id to the org tenant.
8. **MODULES_VM manifest**: INCLUDE — add `MODULES_VM` to `daejak-vm.ts` `firmwareTypeIds` (also fixes the angX labeling bug observed earlier).
9. **Permission**: any org member may match/register.
10. **Online/offline**: synchronous only (USB when needed, immediate DB-bind for already-discovered). No deferred/offline claim.
11. **Spec packaging**: single change `add-board-claim-flow`.

## Open items to flag in the design (not blockers)
- Daemon API contract for moving/cleaning a board out of `factory-qa-unclaimed` (confirm with daemon team).
- Whether USB reprovision should write org-tenant per-board cert later (deferred; v1 uses system-default cert).

## Reuse map (from explorer findings)
- Discovery/candidates: `incomingDevice.listForSiteGroup`, `admin.unclaimedBoards.list`, `mqtt-bridge` hwid extraction.
- Bind/register: `incomingDevice.link` / `incomingDevice.assignToNode` (+ `add-canvas-device-registration`), register-handshake COMMIT (`gateway.ts`), `registration-matcher.ts`.
- Payload → nodes: main-board NBIRTH `info.devices[]` (same parsing as `parseInboundEvent` children + `parse-status-output.ts`).
- USB: `BOARD_PROVISION_SEQUENCE` (`board-cli-spec.ts`), Web Serial adapter from `add-gateway-board-provisioning`.
- Manifest: `packages/shared-types/src/device-types/manifests/daejak/daejak-vm.ts`.

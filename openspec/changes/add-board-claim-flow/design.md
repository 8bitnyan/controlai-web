## Context

Boards ship from the factory pre-flashed with the system-default MQTT cert and `group_id = factory-qa-unclaimed`, landing in the shared factory tenant (see `add-default-daemon-sandbox` Decisions 4 & 9). That tenant is isolated from org sites; its boards appear only via `admin.unclaimedBoards.list` (daemon REST `GET /v1/tenants/factory-qa-unclaimed/sites`). Separately, boards already pointed at an org broker surface as `IncomingDevice` rows (status `NEW`) through `mqtt-bridge` hwid extraction and show in the Device Tree as `discovered:*`.

Existing reusable machinery (from explorer findings):
- Discovery: `incomingDevice.listForSiteGroup`, `admin.unclaimedBoards.list`, `mqtt-bridge` hwid/children extraction.
- Canvas registration: `add-canvas-device-registration` (`incomingDevice.listMatchesForNode`, `assignToNode`), register-handshake COMMIT in `gateway.ts`, `registration-matcher.ts`.
- USB provisioning: `BOARD_PROVISION_SEQUENCE` (`packages/api/src/lib/board-cli-spec.ts`), Web Serial adapter + `parseStatusOutput` from `add-gateway-board-provisioning`.
- Payload topology: main-board NBIRTH `info.devices[]` (same shape parsed by `apps/simulator parseInboundEvent` and `parse-status-output.ts bus485.children`).

The user reframed the request away from a heavyweight claim/OTA system toward a lightweight, DB-centric registration that leans on existing UUID matching.

## Goals / Non-Goals

- Goals: low-friction binding of an incoming board to a canvas node (any org member); merged candidate pool (org-discovered + factory-unclaimed); auto-create canvas nodes from a main-board payload; USB reprovision only when the board is not yet on the org broker; keep system-default certs; recognize `MODULES_VM`.
- Non-Goals: unclaim/factory-reset, OTA/MQTT command reconfiguration, per-board PKI issuance, claim codes / proof-of-possession beyond physical/USB or admin trust, double-claim race hardening, deferred/offline claim.

## Decisions

- **Decision: DB-only bind when already on org broker; USB only otherwise.** A board already producing `IncomingDevice` rows on the org pool is bound purely in the DB (set `Device.realUuid`, `UNREGISTERED → REGISTERED`, link `IncomingDevice.status = LINKED`). Only a board still on `factory-qa-unclaimed` needs USB reprovision (push org `group_id` + broker URL + system-default cert + reboot) so it begins publishing to the org broker, after which it binds like any discovered board.
  - Alternatives: always-USB (rejected: needless friction for boards already on-broker); OTA push (rejected: no firmware/broker command channel exists today).
- **Decision: Merged candidate pool.** The Assign/Claim UI unions org `IncomingDevice` (NEW) and `factory-qa-unclaimed` boards, de-duplicated by hwid, tagging each with its source so the UI knows whether a USB step is required.
- **Decision: Bind at the canvas node detail dialog (extend `add-canvas-device-registration`).** Selecting a candidate on an UNREGISTERED node converts it. A Devices-tab list view is a secondary surface. No role gate — any org member.
- **Decision: "Create node(s) from payload".** Parse a candidate's main-board NBIRTH payload (`info.devices[]`) to synthesize a gateway canvas node plus child sensor nodes (reuse the existing children-normalization). Supports both manual-match-to-existing-node and auto-create.
- **Decision: Keep system-default cert (no per-board PKI in v1).** USB injects the system-default cert/group/broker; per-board daemon PKI issuance is deferred.
- **Decision: Add `MODULES_VM` to `daejak-vm` `firmwareTypeIds`.** Recognizes claimed VM children and fixes labeling.

## Risks / Trade-offs

- No proof-of-possession → a malicious org member could bind a board they don't own. Accepted for now (speed priority); mitigated by org-scoping and USB physical access for factory boards. Revisit in a security follow-up.
- No double-claim guard → two members could race on the same candidate. Accepted; last-writer-wins with a clear post-bind state. Atomic guard deferred.
- Daemon has no device-move endpoint → a factory-unclaimed board's old entry lingers until it stops publishing. v1 tolerates this; cleanup deferred.
- USB Web Serial requires a Chromium browser + physical access (existing constraint from `add-gateway-board-provisioning`).

## Migration Plan

Additive only. No schema-breaking changes; reuse existing `Device`/`IncomingDevice`/`Gateway` fields. The `MODULES_VM` manifest addition is backward-compatible (extends an array). No data migration required.

## Open Questions

- Daemon API contract for moving/cleaning a board out of `factory-qa-unclaimed` (confirm with daemon team) — does an explicit move/delete endpoint exist or is lingering-then-expire acceptable?
  - **Resolved (v1, codebase-confirmed):** No daemon device-move/delete endpoint exists in the current codebase — the daemon client (`packages/api/src/lib/daemon-client.ts`) only exposes tenant/site listing and `pki/certs` minting; there is no `factory-qa-unclaimed` move/delete call. v1 therefore adopts **lingering-then-expire**: after a board is USB-reprovisioned with the org `group_id`/broker, its old `factory-qa-unclaimed` entry simply stops publishing and ages out; the merged candidate pool de-dups by hwid so the stale factory row is superseded by the org-discovered row. An explicit daemon-side move/clean endpoint remains a **deferred** follow-up to confirm with the daemon/firmware team.
- Should USB reprovision later switch to a per-board org-tenant cert (daemon PKI) instead of system-default? (Deferred.)

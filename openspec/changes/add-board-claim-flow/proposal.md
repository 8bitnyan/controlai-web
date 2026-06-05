# Change: Board Claim Flow — bind incoming real boards to canvas nodes

## Why

Physical boards (e.g. `DAEJAK_MAIN` gateways with `MODULES_VM` RS-485 children) ship pointed at the shared `factory-qa-unclaimed` tenant and are intentionally isolated from org sites — their telemetry only surfaces in `/admin/unclaimed-boards`, never on a site's live broker log or canvas. There is no way today for a user to take an incoming board and make it a working device in their org. Operators need a **fast, low-friction** way to register an incoming board onto a canvas node. Security (claim codes, per-board PKI, double-claim races, OTA) is explicitly deferred — speed of registration is the current priority.

## What Changes

- **Merged candidate pool**: surface incoming boards from BOTH (a) the org broker-pool `IncomingDevice` discovered rows (status `NEW`) and (b) the `factory-qa-unclaimed` tenant list (`admin.unclaimedBoards.list`) as claimable candidates, matched by hwid/UUID.
- **Canvas-node Assign/Claim**: extend the canvas node detail dialog (building on `add-canvas-device-registration`) with an Assign/Claim section. Selecting a candidate board binds it to the (UNREGISTERED) node — sets `realUuid`, flips `UNREGISTERED → REGISTERED`, and converts the node naturally. Any org member may do this (no role gate, no claim code).
- **Create nodes from payload**: a "Create node(s) from payload" action that auto-generates canvas nodes (gateway + RS-485 children tree) from an incoming main-board NBIRTH JSON payload, so users don't have to hand-draw the topology before binding.
- **USB reprovision (only when needed)**: when a candidate board is NOT yet arriving on the org broker (i.e. still on `factory-qa-unclaimed`), reuse the existing Web Serial `BOARD_PROVISION_SEQUENCE` to push the org tenant `group_id` + broker URL + the system-default cert, then reboot. Boards already discovered on the org broker need NO USB step — registration is DB-only.
- **Default-cert USB utility**: expose a standalone USB action to (re)inject the system-default cert/group/broker onto a board.
- **MODULES_VM manifest fix**: add `MODULES_VM` to the `daejak-vm` manifest `firmwareTypeIds` so claimed VM children are recognized/labeled (also fixes the observed angX labeling gap).

Out of scope (deferred): unclaim / factory-reset, OTA (MQTT NCMD/DCMD) reconfiguration, per-board PKI cert issuance, claim codes / proof-of-possession, double-claim race protection.

## Impact

- Affected specs: `device-lifecycle` (board→node binding from merged pool), `gateway-board-provisioning` (USB reprovision/default-cert injection of unclaimed boards; payload→node generation), `device-type-registry` (MODULES_VM mapping).
- Affected code: `packages/api/src/routers/incomingDevice.ts`, `admin.ts`, `gateway.ts`; `apps/web` canvas node detail dialog + Devices tab; `apps/web/lib/board-cli/*` + `packages/api/src/lib/board-cli-spec.ts` (Web Serial); `packages/shared-types/src/device-types/manifests/daejak/daejak-vm.ts`; main-board NBIRTH payload parsing (shared with `parseInboundEvent`).
- Open dependency (flagged): daemon has no device-move/claim endpoint — confirm contract with the daemon/firmware team; v1 assumes no daemon-side move (board reaches org broker only after USB reprovision of its `group_id`).

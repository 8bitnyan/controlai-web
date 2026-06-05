# Plan — #2 Real-board telemetry on the canvas (mqtt-bridge → SiteGroupInboundEvent)

## Problem
Registered (real hardware) device nodes show no live signals. The canvas SSE is wired to the
**simulator** producer, but real boards' telemetry flows through the **mqtt-bridge**, which emits a
non-normalized shape `{ poolId, topic, payload, timestamp }` — missing `source` and the
`readings: [{ sensorId: "<hwid>:<channel>" }]` the client resolver needs. There is also a JWT claim
mismatch (`stream.ts` mints `siteGroupId`; the bridge verifies `siteId`).

## Root cause (verified)
- Client resolver `use-site-telemetry.ts` is correct: board → `sensorId.split(':')[0]` matched to `Device.realUuid`.
- Live DB confirms registered daejak devices have `realUuid` exactly equal to the incoming hwids.
- `use-site-inbound.ts:46` sets `siteGroupId = message.poolId` and does **not** filter by siteGroupId → poolId↔siteGroup cardinality is a non-issue.
- The bridge already CBOR-decodes each message (`parsed`) but emits it raw; it never computes `source`/`readings`.
- The simulator already has the normalization logic (`apps/simulator/src/manager.ts` `parseInboundEvent` + `extractInfoChannelReadings` + `idBufferToHex`), but the canvas isn't pointed at the simulator's real-broker traffic.

## Approach — make mqtt-bridge the canonical inbound stream (Genius Option 1)

```mermaid
flowchart LR
  subgraph boards["Real boards + simulator publishes"]
    B1["DAEJAK board<br/>DDATA/DBIRTH"]
    B2["simulator publish<br/>type=MAIN"]
  end
  B1 & B2 --> MQ["MQTT broker pool"]
  MQ --> BR["mqtt-bridge<br/>cborDecode -> normalize"]
  BR -->|SiteGroupInboundEvent<br/>poolId, source, readings| SSE["/sites/:siteId/stream (SSE)"]
  SSE --> CL["canvas live-telemetry-store"]
  CL --> N["device nodes show values"]
```

### Step 1 — Shared normalizer (no duplication, no new deps)
Create `packages/shared-types/src/inbound-normalizer.ts`:
`normalizeDecodedInbound(decoded, { topic, msgType, clientId }) => { source, readings, children, payloadSummary }`
operating on the **already-decoded** object (pure logic; no cbor-x import → safe for the browser bundle).
Port `extractInfoChannelReadings` + `idBufferToHex` + the source/readings/children/summary logic verbatim
from `apps/simulator/src/manager.ts`. Export it from shared-types.

- Refactor the simulator's `parseInboundEvent` to call `decode()` then `normalizeDecodedInbound(...)` (behavior-identical; existing simulator tests must stay green).

### Step 2 — Bridge emits the normalized event
In `apps/mqtt-bridge/src/mqtt-manager.ts` (~line 458), replace the raw emit with a full
`SiteGroupInboundEvent`-shaped JSON: `{ poolId, topic, msgType, clientId, ts, source, readings, children, decoded: parsed, payloadSummary, ...(parseError?) }`.
Keep `poolId` (client maps it to siteGroupId). Keep `decoded` so the live-broker-log debug viewer still works.
Grep every consumer of the old `.payload` field and keep back-compat if any reads it.

### Step 3 — Repoint the SSE URL (1 place, both procedures)
In `packages/api/src/routers/stream.ts`, change `streamUrl` for `siteGroupToken` AND `siteToken` to
`${MQTT_BRIDGE_PUBLIC_URL}/sites/${sg.id}/stream`. Add env `MQTT_BRIDGE_PUBLIC_URL`
(default `http://localhost:4002` — confirm the bridge's actual port). Do NOT overload `SIMULATOR_PUBLIC_URL`.

### Step 4 — JWT claim compatibility
In `stream.ts`, add `siteId: sg.id` to the minted claims (keep `siteGroupId` for back-compat). The bridge
already verifies `claims.siteId === route siteId`; the client connects to `/sites/{sg.id}/stream`.

### Step 5 — Tests
- shared-types: unit test `normalizeDecodedInbound` — a DDATA payload with hwid `0D..` and `info.angX`
  yields `source:'board'`, `readings[0].sensorId === '0D..:angX'`; a `type:'MAIN'` payload yields `source:'sim'`.
- bridge: test the message handler emits a normalized event with `source` + `readings` for a DDATA buffer.
- stream: assert returned `streamUrl` points to the bridge and the JWT carries `siteId`.
- Regression: simulator suite stays green after the refactor.

## ⚠️ Operational dependency (needs you)
After this lands you MUST: (a) run the **mqtt-bridge** service, and (b) set `MQTT_BRIDGE_PUBLIC_URL`
in the web/api env to the bridge's public URL. Without both, the canvas SSE will not connect.
Confirm: does the simulator publish to the SAME MQTT broker pool the bridge subscribes to? (If yes,
the bridge serves both sim + real boards and we can fully retire the simulator SSE for the canvas. If
no, sim-only devices would lose telemetry and we need a different routing.)

## Out of scope
Retiring the simulator's `/sitegroups/:id/inbound` endpoint; broker/JWT refactors beyond the dual-claim;
any schema change.

## Verification
`pnpm -F @controlai-web/shared-types test`, `pnpm -F @controlai-web/api test`, bridge tests,
all typechecks clean; runtime smoke: open canvas, publish one real board message, confirm the registered
node shows a value + green dot; confirm a sim `MAIN` message still resolves.

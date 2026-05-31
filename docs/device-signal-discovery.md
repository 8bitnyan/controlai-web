# Device Signal Discovery & Live Display

> **Note on naming:** `siteGroupId` / `/sitegroups/...` / `SiteGroupInboundEvent` are PRESERVED wire-level names. The internal data model now calls this a "Site (현장)" — see `openspec/changes/restructure-site-hierarchy/design.md`. The wire layer is intentionally not renamed.

Compact reference for how a single MQTT publish from a physical board (or our
simulator) becomes a row in the **Live Broker Log**, a node in the **Device
Tree**, and a value on a **Canvas badge**. Reuse this pipeline for any new
monitoring UI / widget — none of it is firmware-specific past the parser.

---

## 0. The path at a glance

```mermaid
flowchart LR
  HW["Physical board<br/>(or our simulator)"] -->|MQTT TLS| BR[Broker]
  BR -->|"modules/&lt;groupId&gt;/+/+"| L[Listener / Publisher MQTT client]
  L --> P["parseInboundEvent()<br/>(manager.ts)"]
  P --> E[simulatorEvents bus]
  E --> R["GET /sitegroups/:id/inbound<br/>(routes.ts, streamSSE)"]
  R -->|"SSE: {decoded, readings, children, …}"| ES[Browser EventSource]
  ES --> H["useSiteGroupInbound()<br/>(hooks/use-sitegroup-inbound.ts)"]
  H --> UI[Canvas · DeviceTree · LiveBrokerLog · your new component]
```

Five clean layers. Each layer's contract is stable — extend at the layer that
fits your use case, don't reach across.

---

## 1. Broker subscription (always-on)

**Decoupled from simulation toggle.** Every `Gateway` row gets a passive
listener at simulator boot via `ensureAllGatewayListeners()`.

| Concern | Active publisher | Passive listener |
|--|--|--|
| When | `desiredState='running'` + simulationDesired devices | Always (every Gateway row with certs) |
| MQTT clientId | `gw.clientId` (e.g. `gw-5b8a33a3`) | `${gw.clientId}-listen` |
| Publishes? | NBIRTH + per-sensor NDATA | No |
| Subscribes? | Yes (`modules/<groupId>/+/+`) | Yes (same topic) |
| Replaced when… | sim toggled off → listener restored | sim toggled on → listener torn down |

**Key invariant:** the real board's MQTT session is never kicked by the
listener (different clientId) and never double-delivered (one is always off
when the other is on). Code: `apps/simulator/src/manager.ts`.

Force the listener for a gateway: `await ensureGatewayListener(gatewayId)`.

---

## 2. Wire format (firmware → CBOR)

Every message lands on `modules/<groupId>/<msgType>/<clientId>` as a CBOR map.
Two flavors must be handled:

### 2a. Simulator wrapper format (our sim)

```ts
{
  id: Buffer<12>,           // first 12 chars of gateway CUID
  type: 'MAIN',             // ← discriminator: source='sim'
  version, state, stateMSG,
  info: {},
  readings: [               // ONE channel per packet
    { sensorId, value, ts }
  ]
}
```

### 2b. Real DAEJAK firmware

| msgType | type | Contains |
|--|--|--|
| `NBIRTH` | `DAEJAK_MAIN` | `info.devices[]` enumeration of RS-485 children (each: `id`, `type='DAEJAK_VM'`, `busIndex`, `deviceState`, …) + `settings` block |
| `NDATA` | `DAEJAK_MAIN` | same `info.devices[]`, updated `lastEpoch` (gateway heartbeat) |
| `DBIRTH` | `DAEJAK_VM` | `id`, `parentID`, named-channel readings under `info.{angX, angY, angZ, accX, accY, accZ, temp, kine}` + `settings` |
| `DDATA` | `DAEJAK_VM` | same shape, no settings (sensor heartbeat) |

`id` and `parentID` are 12-byte CBOR buffers. The canonical hex form is
**24 uppercase hex chars** (matches `Device.realUuid`, e.g. `0B0003000F5355533936302D`).

---

## 3. Parser (`parseInboundEvent`)

`apps/simulator/src/manager.ts`. One function, three normalizations,
firmware-agnostic past `type` detection:

```mermaid
flowchart TB
  IN["{topic, payload, siteGroupId, gatewayClientId}"] --> DEC["cbor decode"]
  DEC --> SRC["source: type==='MAIN' → 'sim' else 'board'"]
  DEC --> ID["idBufferToHex(decoded.id) → 24-hex uppercase"]
  DEC --> CHI["children = info.devices ?? decoded.children<br/>each child gets .idHex"]
  DEC --> R{msgType}
  R -->|"NDATA + decoded.readings[]"| R1["readings = wrapper format"]
  R -->|"DDATA / DBIRTH"| R2["extractInfoChannelReadings()<br/>flatten info.{x:number} → &lt;hwid&gt;:x"]
  R --> OUT["InboundEvent: {<br/>  siteGroupId, topic, msgType, clientId, ts,<br/>  source, payloadSummary,<br/>  readings?, children?, decoded<br/>}"]
```

### Reading sensorId conventions

| Source | Format | Example |
|--|--|--|
| Sim wrapper `readings[].sensorId` | UUID (canvasNodeId) | `af6b1bb6-29ed-4b9e-9b85-828e79c7f371` |
| D-channel flatten (real DAEJAK_VM) | `<24-hex-hwid>:<channelName>` | `0B0003000F5355533936302D:angX` |

These two forms are what every downstream consumer matches against.

---

## 4. SSE pipeline (server → browser)

| Step | Where | What |
|--|--|--|
| Token mint | `trpc.stream.siteGroupToken` | HS256 JWT for the siteGroup, exp 5min |
| SSE endpoint | `GET /sitegroups/:id/inbound?token=…` on simulator | `streamSSE` (Hono) — **must** use `streamSSE`, not `stream`, so `Content-Type: text/event-stream` is set |
| Frame format | `data: <JSON.stringify(InboundEvent)>\n\n` | Whole event including `decoded`, `children`, `readings` |
| Browser hook | `useSiteGroupInbound({ orgId, siteGroupId, onMessage, onStatusChange })` | Auto-reconnects with exponential backoff; calls `onMessage(SiteGroupInboundEvent)` |

`SiteGroupInboundEvent` is the **single typed contract** between server and
browser (`packages/shared-types/src/telemetry.ts`). Add fields there if you
need new wire-side data in a UI; both sides stay in lockstep.

---

## 5. Device identity resolution (the join)

**Generic rule for any UI:** never match on firmware type strings. Always
join the inbound `sensorId` (or `clientId`) against the existing `Device`
table + manifest registry, with progressive fallbacks.

```mermaid
flowchart TB
  Wire["Wire-side identifier"] --> S{Three-step lookup}

  S -->|"1. sensorId → Device.canvasNodeId<br/>(sim path)"| MATCH["Device row matched"]
  S -->|"1b. sensorId → Device.realUuid<br/>(post-registration)"| MATCH
  S -->|"1c. sensorId='&lt;hwid&gt;:&lt;ch&gt;'<br/>strip suffix → Device.realUuid"| MATCH
  S -->|"2. clientId (24-hex) → Device.realUuid<br/>(gateway-level NDATA w/o sensorId)"| MATCH
  S -->|"3. decoded.type → listDeviceTypes()<br/>find manifest with firmwareTypeIds.includes(type)"| DISC["No Device row — DISCOVERED placeholder"]

  MATCH --> MAN[getDeviceType(deviceTypeId)]
  DISC --> MAN
  MAN --> OUT["{ displayName, firmwareTypeIds[0], category, ports, defaultSignal, … }"]
```

### Reusable building blocks

```ts
// apps/web/components/devices/live-broker-log.tsx
buildSensorLookup(devices)         // sensorId → Device  (handles canvas+uuid+channel)
findManifestByFirmwareType(code)   // 'DAEJAK_VM' → manifest
enrichRow(base, lookup, decoded.type)  // applies all 3 fallbacks
```

Copy `enrichRow` (or import directly) any time you need a row → device-label
mapping. It's the canonical pattern.

---

## 6. Discovery (showing unregistered hardware)

When step 1 + 2 of the lookup fail (no Device row yet — handshake hasn't
run), step 3 still gives you a manifest from `decoded.type`. UIs surface
these as **DISCOVERED placeholders**.

### `DeviceTree` discovery pattern (reusable)

```ts
// apps/web/components/devices/device-tree.tsx
const discoveredRef = useRef<Map<string, DiscoveredHw>>(new Map());

useSiteGroupInbound({
  onMessage: (msg) => {
    // Self (gateway/sensor) — clientId from topic, type from payload
    const selfHwid = /^[0-9A-Fa-f]{24}$/.test(msg.clientId) ? msg.clientId.toUpperCase() : null;
    if (selfHwid && msg.decoded?.type !== 'MAIN') {
      const parentHwid = (msg.msgType === 'DBIRTH' || msg.msgType === 'DDATA')
        ? bufferToHex(msg.decoded?.parentID) : null;
      discoveredRef.current.set(selfHwid, { hwid, firmwareType: msg.decoded.type, parentHwid, ts });
    }
    // Piggybacked children — parser already normalized .idHex
    for (const c of msg.children ?? []) {
      if (typeof c.idHex === 'string')
        discoveredRef.current.set(c.idHex, { hwid: c.idHex, firmwareType: c.type, parentHwid: selfHwid, ts });
    }
  },
});
```

To merge discovered + registered rosters in any new UI:

```ts
const byRealUuid = new Map(devices.filter(d => d.realUuid).map(d => [d.realUuid!.toUpperCase(), d]));
const synthesized = [...discoveredRef.current.values()]
  .filter(d => !byRealUuid.has(d.hwid.toUpperCase()))
  .map(d => ({
    deviceKey: `discovered:${d.hwid}`,
    registrationState: 'UNREGISTERED' as const,
    realUuid: d.hwid,
    deviceTypeId: findManifestByFirmwareType(d.firmwareType)?.id ?? 'unknown',
    parentDeviceKey: d.parentHwid ? `discovered:${d.parentHwid}` : null,
    // …
  }));
const roster = [...devices, ...synthesized];
```

Once the user runs the gateway registration handshake (`gateway.register`
tRPC), `Device.realUuid` is populated → discovered row drops out, real Device
row takes over, with no UI state churn.

---

## 7. Building a new monitoring UI — the checklist

For any new widget / panel / overlay that needs live device data:

1. **Subscribe:** `useSiteGroupInbound({ orgId, siteGroupId, onMessage, onStatusChange })`.
   Connection lifecycle is handled — just give it callbacks.
2. **Identify:**
   - For a single sensor row → `lookup(sensorId)` (see §5)
   - For a discovered hardware feed → mirror §6's `discoveredRef` pattern
   - For "what device type is this?" → `getDeviceType(deviceTypeId)` for the manifest
3. **Render:** read `manifest.displayName`, `manifest.firmwareTypeIds[0]`,
   `manifest.visual.iconRef`, `manifest.visual.accentColor` — never hardcode
   strings.
4. **Throttle:** if you ingest readings at firmware rate (≈10 Hz), keep state
   in `useRef` (not `useState`) and tick the UI at 1 Hz via `setInterval +
   forceTick`. Pattern: `device-tree.tsx`.
5. **Filter:** if you need a "real devices only" mode, gate on
   `registrationState === 'REGISTERED' && !!realUuid && !deviceKey.startsWith('discovered:')`.
6. **Type with `SiteGroupInboundEvent`** end-to-end. Don't redeclare locally.

---

## 8. Diagnostic capture (for new firmware bring-up)

When adding support for a new device type or debugging an unknown payload:

```bash
SIM_DUMP_BOARD_PAYLOAD=true pnpm --filter @controlai-web/simulator dev
```

Then inspect:
- `/tmp/board-payload-stream.jsonl` — every captured payload, append-only
- `/tmp/board-payload-<sg>-<msgType>-<clientId>.json` — first packet per `(siteGroup, msgType, clientId)`, pretty-printed

Each line carries `{ts, key, rawHex, decoded}` so you can diff the raw bytes
against the decoded CBOR and feed new shapes into `parseInboundEvent` tests
(see `apps/simulator/src/__tests__/real-board-parse.test.ts` for the pattern).

---

## 9. Adding a new firmware type (zero UI code)

1. Add a manifest under `packages/shared-types/src/device-types/manifests/<vendor>/<model>.ts`.
   Required: `id`, `category`, `firmwareTypeIds: ['VENDOR_MODEL']`,
   `visual: { iconRef, accentColor }`, ports if it has children.
2. Re-export it from `packages/shared-types/src/device-types/index.ts`
   (the aggregator).
3. Done. The DeviceTree, LiveBrokerLog, canvas badges, palette, registration
   matcher, and any UI built on §7 all pick it up automatically — the
   manifest registry + `firmwareTypeIds` lookup is the single source of
   truth.

If the firmware uses a **new payload shape** (not the DAEJAK
`info.{namedChannels}` or sim `readings[]`), extend `parseInboundEvent` only —
not any UI. The parser is the one place where wire-format knowledge lives.

---

## File index (where to look)

| Concern | File |
|--|--|
| MQTT listener / publisher / lifecycle | `apps/simulator/src/manager.ts` |
| Boot reconcile (listener then publisher) | `apps/simulator/src/boot-reconcile.ts` |
| SSE endpoints | `apps/simulator/src/routes.ts` |
| JWT mint | `packages/api/src/routers/stream.ts` |
| Wire-side event type | `packages/shared-types/src/telemetry.ts` |
| Device-type registry / manifests | `packages/shared-types/src/device-types/` |
| Browser SSE hook | `apps/web/hooks/use-sitegroup-inbound.ts` |
| Lookup + enrich + discovered patterns | `apps/web/components/devices/{live-broker-log,device-tree}.tsx` |
| Diagnostic dump format | `parseInboundEvent` + `maybeDumpBoardPayload` in `manager.ts` |
| Parser test scaffolding | `apps/simulator/src/__tests__/real-board-parse.test.ts` |

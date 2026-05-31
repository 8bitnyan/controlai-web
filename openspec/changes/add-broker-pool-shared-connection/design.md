# Design: Broker Pool Shared Connection + Incoming Device Catalog

## Context

The recursive-hierarchy change (archived `2026-05-30-add-recursive-hierarchy-default-broker`) introduced inherited identity: leaf `Site (Broker)` rows resolve `mqttCert`, `mqttKey`, `tlsServername`, `controlaiTenantId`, `controlaiSiteId`, and endpoint URL by walking up `parentBrokerId` to a root broker. The intent was "no duplicate certs to manage."

The implementation kept the mqtt-bridge connection model from the pre-hierarchy era: `clients: Map<siteId, MqttClient>` opens one upstream connection per Site row. When two leaves share a root, both connections present the same mTLS cert to the upstream broker. The broker treats this as duplicate-identity and disconnects whichever connected first. Each side then reconnects, kicking the other, indefinitely. Observable consequence in production: after creating a second site under the system-default broker, the first site (Factory A) stopped seeing any messages from its two physical devices.

Separately, the admin testing workflow (only the admin organization has physical devices wired into the daemon; no per-org daemons yet) needs the ability to:
1. See which physical hwids are currently emitting on the default endpoint, even before anyone has configured a Site or Device for them.
2. Link incoming hwids to pre-built `Device` rows that were created during IoT configuration design (these rows exist with `registrationState = 'UNREGISTERED'` and no `realUuid` yet).
3. Optionally dismiss noise or pin known-good hardware so it survives cleanup.

There is no metadata on the wire to attribute a physical device to a specific Site row. All devices ship to the same endpoint with the same cert and the same group_id. The linking step is therefore inherently manual and pool-scoped.

## Goals / Non-Goals

**Goals**
- One MQTT connection per upstream identity (cert+endpoint). Eliminate the disconnect war.
- Persist every observed hwid in a queryable catalog scoped per pool.
- Provide an admin UX to link incoming hwids to unregistered Device rows in any site under the pool.
- Maintain wire compatibility on JWT claims, SSE URL paths, and existing Prisma column names.
- Keep the model forward-compatible with: (a) per-org pool ownership, (b) project portability across daemons, (c) non-MQTT broker protocols.

**Non-Goals**
- Per-org broker pool ownership — out of scope. Today there is exactly one operational pool (the admin's). Future change.
- Project portability (copy a fully-configured project to another org's daemon, re-target cert+endpoint+group_id) — out of scope. Future change.
- Non-MQTT broker protocols (HTTP polling, Modbus, OPC-UA) — `IncomingDevice` model is designed protocol-agnostic; the bridge ingestion path remains MQTT-specific.
- Automatic linking (heuristic match of hwid → Device via deviceType / canvasNodeId hints) — UI will surface "candidate matches" as a future enhancement; v1 is fully manual selection.
- Multi-region or HA mqtt-bridge — bridge stays single-instance.
- Bulk linking (link N incoming devices to N Device rows in one action) — v1 is one-at-a-time.

## Decisions

### Decision 1: Pool identity = rootBrokerId (today)

A "broker pool" is the set of `Site (Broker)` rows that share an upstream identity. In the current schema this is the set `{rootBroker} ∪ {leaves whose walk-to-root terminates at rootBroker}`. The pool id is the rootBrokerId.

Rationale: matches the existing identity-source-selection logic in `resolveBrokerChain` (selects the first row with all 5 identity fields, falling back to `isSystemRoot`). Adding a new `poolId` column would duplicate state. Future per-org-pool work will replace the underlying impl (e.g., a `BrokerPool` table referenced by `Site.poolId`) without changing the IncomingDevice contract — the public-facing `rootBrokerId` field in the SSE envelope and `IncomingDevice` row becomes `poolId` via column rename.

Helper export: `packages/api/src/lib/resolve-broker-chain.ts` gains
```ts
export async function getPoolId(brokerId: string, prisma: PrismaLike): Promise<string | null> {
  const chain = await resolveBrokerChain(brokerId, prisma);
  return chain?.identitySourceBrokerId ?? null;  // == rootBrokerId for inherited leaves
}
```
This becomes the single rename point for the future per-org-pool refactor.

### Decision 2: Connection keying

`apps/mqtt-bridge/src/mqtt-manager.ts` switches `clients: Map<string, SiteClientState>` from siteId-keyed to **poolId-keyed**. State per pool:

```ts
type PoolClientState = {
  client: MqttClient;
  idleTimer: ReturnType<typeof setTimeout> | null;
  reconnectDelay: number;
  // NEW: reverse-index for fanout. Bridge does not store these; they are computed
  // via sseFanout.subscriberCount(poolId) at idle-check time.
};
const clients = new Map<string /* poolId */, PoolClientState>();
```

Entry point `ensureClient` accepts a `siteId` from the inbound HTTP request, resolves it to `poolId` via `getPoolId`, then upserts the pool-keyed client. If a different leaf siteId arrives later that resolves to the same poolId, the existing client is reused — no second connection.

### Decision 3: SSE fanout — externally siteId, internally poolId

`sse-fanout.ts` becomes pool-keyed: `siteSubscribers: Map<poolId, Set<SseMessageHandler>>`. The HTTP handler in `server.ts` resolves the request's `siteId` URL param to `poolId` before calling `sseFanout.subscribe(poolId, handler)`. The external API surface (`/sites/:siteId/stream`) is unchanged.

Subscriber counting for idle-close: `sseFanout.subscriberCount(poolId)` returns total handlers across the pool. Idle timer fires when this hits zero and stays zero for 60s.

### Decision 4: SSE message envelope

Old (per-leaf bug-source):
```json
{ "nodeId": "<siteId>", "siteId": "<siteId>", "topic": "...", "payload": {...}, "timestamp": "..." }
```

New (pool-keyed reality):
```json
{ "poolId": "<rootBrokerId>", "topic": "...", "payload": {...}, "timestamp": "..." }
```

`nodeId` and `siteId` fields are removed from the envelope. They were misleading because the bridge cannot attribute a wire message to one specific leaf. Web consumers:
- `LiveBrokerLog` (`apps/web/components/devices/live-broker-log.tsx`) updates to use `poolId` for source labelling.
- `DeviceTree` discovered-hardware merge (`apps/web/components/devices/device-tree.tsx`) stops attempting per-leaf attribution and instead reads from the IncomingDevice catalog (new tRPC `incomingDevice.list`) for unregistered hwids, separately from live SSE.

### Decision 5: Redis stream key

Switch from `${siteId}:${topic}` to `${poolId}:${topic}`. Bridge writes once per upstream message to one stream per pool. SSE handler resolves leaf siteId → poolId and reads from the shared stream for Last-Event-ID replay.

Historical entries under old `${siteId}:${topic}` keys are abandoned (Redis MAXLEN of ~1000 means they age out within hours of typical traffic; the replay buffer is ephemeral by design, not a long-term history store — true history lives in TSDB out of band).

### Decision 6: IncomingDevice persistence

New Prisma model:
```prisma
model IncomingDevice {
  id                String   @id @default(cuid())
  rootBrokerId      String   // == poolId today
  hwid              String   // 24-hex client id from MQTT topic
  firstSeenAt       DateTime @default(now())
  lastSeenAt        DateTime @default(now())
  lastTopic         String?
  lastPayloadSnippet Json?   // truncated to 2KB
  status            IncomingDeviceStatus @default(NEW)
  linkedDeviceId    String?  // FK to Device when status=LINKED
  createdAt         DateTime @default(now())
  updatedAt         DateTime @updatedAt

  rootBroker        Site     @relation("PoolRootForIncomingDevices", fields: [rootBrokerId], references: [id], onDelete: Cascade)
  linkedDevice      Device?  @relation(fields: [linkedDeviceId], references: [id], onDelete: SetNull)

  @@unique([rootBrokerId, hwid])
  @@index([rootBrokerId, status])
  @@index([lastSeenAt])
}

enum IncomingDeviceStatus {
  NEW
  LINKED
  DISMISSED
  PINNED
}
```

Bridge ingestion path (mqtt-manager.ts message handler):
1. Extract hwid from topic via existing `MODULES_NDATA_TOPIC_RE` (extend to also match NBIRTH and NDEATH topics).
2. Resolve current pool's `Device WHERE realUuid = hwid AND siteId IN (descendants of pool root)`. If found → existing-device path (update lastSeenAt, unchanged from today).
3. If not found → upsert IncomingDevice `(rootBrokerId, hwid)`:
   - On create: set `firstSeenAt = now`, `status = NEW`.
   - On update: bump `lastSeenAt`, refresh `lastTopic` + `lastPayloadSnippet` (truncated to 2KB JSON).
   - Throttle: keep an in-memory `Map<hwid, lastUpsertTs>` with 30s TTL; only DB-write if outside the throttle window. (Mirrors the existing `lastSeenWriteByDeviceKey` throttle pattern.)

### Decision 7: Linking workflow

Three procedures on the new `incomingDevice` tRPC router:

**`link(incomingId, deviceId)`** — attach an incoming hwid to an existing unregistered Device.
- Guard: `Device.registrationState === 'UNREGISTERED'` AND `Device.realUuid === null`.
- Guard: `Device.siteId` must be a descendant of `IncomingDevice.rootBrokerId`'s pool (prevents cross-pool linking).
- Transaction: `Device.realUuid = incoming.hwid`, `Device.registrationState = 'REGISTERED'`, `IncomingDevice.status = 'LINKED'`, `IncomingDevice.linkedDeviceId = Device.id`.

**`register(incomingId, siteId, deviceTypeId, name)`** — create a new Device row for the hwid in the target site.
- Guard: `siteId` must be a descendant of pool root.
- Transaction: create Device with `realUuid = incoming.hwid`, `registrationState = 'REGISTERED'`, then update IncomingDevice as above.

**`dismiss(incomingId)`** — `status = 'DISMISSED'`. Hidden from default list view (filter `status = 'NEW'` by default; UI has a "show all" toggle). Kept in DB for audit.

**`pin(incomingId)`** — `status = 'PINNED'`. Excluded from TTL sweep. For known-good hardware kept around for re-linking after a Device delete.

**`sweep(olderThanDays = 30)`** — admin-only. Deletes rows WHERE `status IN ('NEW', 'DISMISSED')` AND `lastSeenAt < now - olderThanDays`. Designed to be called by an external scheduler (a future daemon-side cron); no `setInterval` inside the bridge.

### Decision 8: UI page placement

Route: `/orgs/[orgId]/projects/[projectId]/sites/[siteGroupId]/brokers/[brokerId]/incoming`

Page resolves `brokerId` → `poolId` via `getPoolId`, then queries `incomingDevice.list(poolId)`. When the brokerId is a leaf, the catalog shown is the pool's catalog — the same one any sibling leaf would show. This is intentional: the pool is the unit of catalog ownership.

Live updates: page subscribes to the existing `/sites/:siteId/stream` SSE endpoint with its own brokerId-derived siteId; new `IncomingDevice` upserts arrive via a parallel mechanism — the bridge emits a sidecar event `{ event: 'incoming-device-upserted', incomingId }` on the SSE channel after every upsert. The client `tRPC.incomingDevice.list.invalidate()` on receipt.

Sidebar nav: under each broker in the broker list, add an "Incoming" icon link (counter badge showing `count(status='NEW')`).

### Decision 9: Linking picker scope

The "Link to existing" modal lists `Device WHERE registrationState = 'UNREGISTERED' AND siteId IN (SELECT id FROM Site WHERE rootBrokerId = <pool>)`. Filterable by site (dropdown of descendant leaves) and deviceType (dropdown).

Procedure: new helper `listUnregisteredDevicesInPool(rootBrokerId)` in `packages/api/src/lib/list-unregistered-devices-in-pool.ts`. Exposed as `incomingDevice.listLinkCandidates`.

### Decision 10: Cache invalidation

`broker-registry.ts` `clearBrokerCache(brokerId?)` is updated to operate on poolId:
- `clearBrokerCache(brokerId)` resolves brokerId → poolId and deletes the pool's cache entry.
- `clearBrokerCache()` clears all.

External callers (broker.update, broker.fork, broker.delete) are unchanged — they still pass brokerId; the resolution happens inside.

### Decision 11: Idle-close behavior

Idle timer fires when `sseFanout.subscriberCount(poolId) === 0` for 60s. The check runs:
- On every SSE disconnect (`onSseClientDisconnected`).
- On every MQTT `close` event (state.idleTimer is reset on reconnect-attempt).

This collapses the per-leaf timer thrashing seen in the bug — a single pool has one timer that only fires when **all** descendant subscribers have actually departed.

### Decision 12: Forked broker = new pool

When `broker.fork` snapshots a leaf's identity onto its own row (parentBrokerId → null), the forked broker becomes its own root, gets its own poolId, and any subsequent SSE request for the forked broker's siteId opens a new MQTT connection. The cache invalidates automatically via `clearBrokerCache(forkedBrokerId)`.

If the snapshot temporarily holds the same cert bytes as the parent (until the Apply pipeline mints a fresh one — the TODO at `broker.ts:198`), the upstream broker will see two connections claiming the same identity again, briefly. This is acceptable: it's a known, narrow window during a deliberate fork-then-apply sequence, and the Apply pipeline integration is being tracked separately. Documenting this in the fork tRPC's response: returns `{ requiresApply: true }` so the UI can prompt the admin to run Apply immediately.

### Decision 13: Error copy (Korean)

Following the existing pattern (Decision 11 of the recursive-hierarchy change), new error messages use Korean verbatim:

- Link cross-pool rejection: `'다른 브로커 풀의 디바이스에는 연결할 수 없습니다'`
- Link already-registered Device: `'이미 등록된 디바이스에는 연결할 수 없습니다'`
- Register with non-descendant site: `'선택한 현장은 이 브로커 풀에 속하지 않습니다'`
- Sweep non-admin: `'이 기능은 관리자 조직만 접근할 수 있습니다.'` (reused from existing)

UI labels:
- Page title: `'들어오는 디바이스'`
- Status badges: `'신규'` (NEW), `'연결됨'` (LINKED), `'무시됨'` (DISMISSED), `'고정됨'` (PINNED)
- Actions: `'기존 디바이스에 연결'` (link), `'새 디바이스로 등록'` (register), `'무시'` (dismiss), `'고정'` (pin)
- Empty state: `'아직 들어온 디바이스가 없습니다. 브로커 풀에서 디바이스 신호가 감지되면 여기에 표시됩니다.'`
- Pool-source label: `'브로커 풀: '` + pool root broker name

### Decision 14: Test surface

New tests:
- `apps/mqtt-bridge/src/__tests__/mqtt-manager-pool-keying.test.ts` — assert one connection per poolId, fanout to N sibling-leaf subscribers, idle-close on last subscriber, reuse on second leaf request.
- `apps/mqtt-bridge/src/__tests__/incoming-device-upsert.test.ts` — assert upsert on unknown hwid, throttle, NBIRTH+NDATA+NDEATH coverage, existing-Device skip path.
- `packages/api/src/routers/__tests__/incomingDevice.test.ts` — assert each procedure's auth + guard + transaction.
- `packages/api/src/lib/__tests__/get-pool-id.test.ts` — assert leaf → root resolution, system-root self, missing broker null.
- `apps/web/components/brokers/__tests__/incoming-devices-table.test.tsx` — assert row render, action buttons, status filter toggle.

Existing tests updated:
- `broker-registry.test.ts` — assert cache key is poolId, not siteId; assert leaf+root cache hits share the entry.
- `sse-fanout.test.ts` (existing if any; else added) — assert pool-keyed subscriber map.
- `device.test.ts` — unchanged (device.list still filters by leaf siteId).

### Decision 15: Migration strategy

One new Prisma migration `add_incoming_device`:
- Creates `IncomingDevice` table + enum + indexes + FKs.
- No data migration needed (the catalog starts empty; the bridge populates it as messages arrive).
- Does NOT touch existing tables.

Bridge refactor ships in the same change PR but as code-only (no DB change). On deploy, in-flight MQTT connections drop (graceful shutdown); the new bridge process re-establishes them under the pool-keyed model on first SSE request per pool. Brief connectivity gap acceptable (seconds).

Redis migration: old keys `${siteId}:${topic}` are abandoned. They age out via MAXLEN within hours. No explicit cleanup.

## Risks / Trade-offs

**Risk: Bridge cannot map a wire message back to a specific leaf siteId.** Mitigation: this is fundamental to the shared-cert model and is the user's explicit acceptance. The UI compensates by surfacing pool-scoped views (IncomingDevices catalog) and per-site views (Device list filtered by siteId, populated post-linking).

**Risk: One pool's traffic spike affects all sibling leaves' SSE bandwidth.** Mitigation: the pool is the unit of upstream connection; sharing is by definition. SSE-side per-subscriber backpressure is the same as today. If a pool becomes too noisy, the admin can fork a leaf to a new pool (separate cert) via the existing fork action.

**Risk: IncomingDevice table grows unbounded if sweep isn't called.** Mitigation: `sweep` is callable today via admin tRPC; future daemon scheduler hits it daily. Until then, the admin runs it manually via a "Clean up old" button on the IncomingDevices page (added in UI, calls `incomingDevice.sweep`).

**Risk: Linking modal shows too many Device rows when a pool has many sites.** Mitigation: modal supports site + deviceType filters; default site filter is "currently-viewed broker's site" if any.

**Risk: Removing `siteId` from SSE envelope is a breaking change for web consumers.** Mitigation: hard cutover — refactor is atomic with web consumer update in same change. Caught by typecheck (envelope type is exported from shared-types and consumed via type imports).

**Risk: Cache invalidation on broker.update could miss the pool entry if `clearBrokerCache(brokerId)` resolves to a different poolId than at insertion time** (e.g., parentBrokerId changed). Mitigation: `clearBrokerCache` clears by both the passed brokerId's current poolId AND by walking all cached poolIds whose chain might include the brokerId. Acceptable overhead given LRU max=256.

**Trade-off: SSE replay via Redis abandons old per-siteId entries.** Reconnects within the first hour after deploy may miss a few seconds of pre-cutover messages. Acceptable for a UI live-tail; true history is in TSDB.

**Trade-off: Forked broker's brief duplicate-cert window before Apply.** Documented in Decision 12. Trade-off worth the simplicity of not coupling fork to Apply atomically.

## Migration Plan

Single Prisma migration `add_incoming_device` creates IncomingDevice table. No data backfill. Bridge code change ships in same PR. Web component update ships in same PR. Deploy → bridge restarts → first SSE request per pool establishes the new shared connection → first unknown hwid populates IncomingDevice. Existing functionality unaffected (registered Devices continue to surface in per-site tab via DB query; the linking workflow is purely additive UI).

## Open Questions

None — all design decisions locked with the user in this session's interview (5 + 2 question batches + the strategic mental-model clarification).

---
name: "Broker Pool Shared Connection + Incoming Device Catalog"
overview: "Refactor mqtt-bridge from siteId-keyed to poolId-keyed (rootBrokerId) state so leaf sites sharing inherited identity reuse one upstream MQTT connection (kills duplicate-cert disconnect war). Add a new IncomingDevice Prisma model + tRPC router + per-broker admin UI (/incoming) to surface unknown hwids observed on a pool and let admins Link / Register / Dismiss / Pin them. SSE envelope drops siteId/nodeId in favour of poolId (hard cutover; all web consumers updated atomically). External wire surface (SSE URL `/sites/:siteId/stream`, JWT `siteGroupId` claim) is preserved."
created: "2026-05-31T00:00:00Z"
last_updated: "2026-05-31T00:00:00Z"
isProject: false
type: "spec"
change_id: "add-broker-pool-shared-connection"
plan_status: "draft"
trigger: "Slash apply openspec/changes/add-broker-pool-shared-connection — produce a parallelization-aware implementation plan with TDD ordering."
todos:
  # Batch 1 — Foundation (DB + shared types + helper)
  - id: prisma-incoming-device-model
    content: "Add IncomingDevice model + IncomingDeviceStatus enum + back-relations on Site/Device to schema.prisma; generate add_incoming_device migration; deploy"
    status: pending
  - id: shared-types-sse-envelope
    content: "Update shared-types: replace TelemetryMessage with SseBrokerMessage ({ poolId, topic, payload, timestamp, parseError? }); add SseIncomingDeviceUpsertedEvent sidecar type; extend ResolvedBroker with identitySourceBrokerId"
    status: pending
  - id: get-pool-id-helper-tests
    content: "Write failing unit tests for getPoolId(brokerId, prisma) covering leaf→root, root→self, system-root→self, missing-broker→null"
    status: pending
  - id: get-pool-id-helper-impl
    content: "Extend resolveBrokerChain to populate identitySourceBrokerId; export getPoolId(brokerId, prisma) from resolve-broker-chain.ts so tests pass"
    status: pending

  # Batch 2 — Bridge refactor (depends on Batch 1)
  - id: broker-registry-pool-keying-tests
    content: "Update broker-registry tests: assert two leaf siteIds resolving to same poolId share one cache entry; clearBrokerCache(leafId) evicts the pool entry"
    status: pending
  - id: broker-registry-pool-keying-impl
    content: "Refactor broker-registry.ts: brokerConfigCache becomes poolId-keyed; getBrokerConfig(siteId) resolves poolId first; clearBrokerCache(brokerId?) resolves brokerId→poolId before deletion"
    status: pending
  - id: sse-fanout-pool-keying-tests
    content: "Add sse-fanout test: subscribe/unsubscribe/emit/subscriberCount keyed by poolId; add sidecar incoming-device-upserted emit method"
    status: pending
  - id: sse-fanout-pool-keying-impl
    content: "Refactor sse-fanout.ts: siteSubscribers becomes poolId-keyed; rename EventEmitter channels from msg:${siteId} to msg:${poolId}; add emitIncomingDeviceUpserted(poolId, incomingId)"
    status: pending
  - id: redis-writer-pool-keying-impl
    content: "Refactor redis-writer.ts: writeMessage(poolId, topic, payload) and readMessagesAfter(poolId, topic, ...) use ${poolId}:${topic} Redis keys; update callers"
    status: pending
  - id: mqtt-manager-pool-keying-tests
    content: "Write apps/mqtt-bridge/src/__tests__/mqtt-manager-pool-keying.test.ts: one mqtt.connect per poolId; two leaf SSE requests for sibling leaves reuse the connection; idle-close only after all pool subscribers depart for 60s; forked broker opens a new pool connection"
    status: pending
  - id: mqtt-manager-pool-keying-impl
    content: "Refactor mqtt-manager.ts: clients Map becomes poolId-keyed; ensureClientForPool(poolId, config) internal + ensureSiteClient(siteId, config) wrapper that resolves siteId→poolId; emit envelope { poolId, topic, payload, timestamp, parseError? } (drop nodeId/siteId); logger lines [mqtt:pool=${poolId}]; onSseClientDisconnected(siteId) resolves to poolId"
    status: pending
  - id: server-pool-routing-impl
    content: "Update apps/mqtt-bridge/src/server.ts: /sites/:siteId/stream resolves siteId→poolId once, passes poolId to ensureClient/sseFanout.subscribe/readMessagesAfter; external URL + JWT claim unchanged"
    status: pending

  # Batch 3 — IncomingDevice ingestion (depends on Batch 2)
  - id: nbirth-ndeath-topic-regex
    content: "Extend topic regex set in mqtt-manager.ts: add MODULES_NBIRTH_TOPIC_RE and MODULES_NDEATH_TOPIC_RE mirroring MODULES_NDATA_TOPIC_RE shape; unify to a single extractor function"
    status: pending
  - id: incoming-device-upsert-tests
    content: "Write apps/mqtt-bridge/src/__tests__/incoming-device-upsert.test.ts: NBIRTH/NDATA/NDEATH on unknown hwid → upsert with status=NEW; existing Device.realUuid in pool → skip upsert; 30s throttle window prevents repeat writes; payload truncated to ≤2KB; sidecar event emitted to fanout after upsert"
    status: pending
  - id: incoming-device-upsert-impl
    content: "In mqtt-manager.ts message handler: after hwid extraction, lookup prisma.device.findFirst({ realUuid: hwid, site: { brokers: { some: { id: { in: descendants(poolId) } } } } }); on miss upsert IncomingDevice(rootBrokerId=poolId, hwid) throttled by in-memory Map<hwid, ts> (30s TTL); truncate JSON payload to 2KB; emit sidecar to pool subscribers"
    status: pending

  # Batch 4 — tRPC router (parallel with Batch 3 after Batch 1)
  - id: incoming-device-router-tests
    content: "Write packages/api/src/routers/__tests__/incomingDevice.test.ts: list/link/register/dismiss/pin/sweep/listLinkCandidates positive paths + every guard rejection (cross-pool link, already-registered device, site-not-descendant register, non-admin sweep)"
    status: pending
  - id: list-unregistered-helper
    content: "Add packages/api/src/lib/list-unregistered-devices-in-pool.ts exporting listUnregisteredDevicesInPool(rootBrokerId, opts?) used by listLinkCandidates"
    status: pending
  - id: incoming-device-router-impl
    content: "Create packages/api/src/routers/incomingDevice.ts with list/link/register/dismiss/pin/sweep/listLinkCandidates using ownerAdminProcedure; Korean error copy verbatim; transactions for link+register; register router in packages/api/src/root.ts"
    status: pending
  - id: broker-fork-requires-apply
    content: "Update packages/api/src/routers/broker.ts fork procedure: return { broker, requiresApply: true } (additive — preserves existing fields)"
    status: pending
  - id: broker-get-pool-id-procedure
    content: "Add lightweight trpc procedure broker.getPoolId(brokerId) used by web pages to resolve poolId without re-implementing the chain walk client-side"
    status: pending

  # Batch 5 — Web consumers (depends on Batches 1+2+3+4)
  - id: web-sse-consumers-update
    content: "Update apps/web/hooks/use-site-inbound.ts + apps/web/components/devices/live-broker-log.tsx + apps/web/components/devices/device-tree.tsx + any other SSE consumers (use-site-stream.ts, sensor-io-stream.tsx, canvas.tsx) to consume new SseBrokerMessage shape (poolId-keyed). DeviceTree stops synthesizing DISCOVERED rows from live SSE — reads from trpc.incomingDevice.list instead"
    status: pending
  - id: incoming-devices-table-tests
    content: "Write apps/web/components/brokers/__tests__/incoming-devices-table.test.tsx: row render (hwid, status badge, timestamps, lastTopic, expandable JSON), action dropdown items, status filter toggle (NEW-only ↔ all), Korean labels"
    status: pending
  - id: incoming-devices-table-component
    content: "Create apps/web/components/brokers/incoming-devices-table.tsx with columns hwid / status badge / firstSeenAt / lastSeenAt / lastTopic / payload preview / actions; Korean labels per design Decision 13"
    status: pending
  - id: link-modal-component
    content: "Create apps/web/components/brokers/link-to-existing-device-modal.tsx: site filter (dropdown of pool leaves), deviceType filter, searchable candidate table from listLinkCandidates, confirm → trpc.incomingDevice.link"
    status: pending
  - id: incoming-page-route
    content: "Create apps/web/app/(app)/orgs/[orgId]/projects/[projectId]/sites/[siteId]/brokers/[brokerId]/incoming/page.tsx: resolves brokerId→poolId, queries trpc.incomingDevice.list, subscribes to SSE for sidecar invalidation, renders IncomingDevicesTable + admin Clean-up-old button calling sweep"
    status: pending
  - id: brokers-client-badge
    content: "Update apps/web/components/brokers/brokers-client.tsx: per-broker NEW-count badge linked to /incoming page; toast on fork mentioning requiresApply"
    status: pending

  # Batch 6 — Docs + verification
  - id: docs-broker-pool-model
    content: "Add docs/broker-pool-model.md (or extend existing arch doc) summarising pool model + IncomingDevice flow; update apps/mqtt-bridge/README.md with pool keying note linking to design.md"
    status: pending
  - id: verification-typecheck-tests
    content: "Run pnpm typecheck (must pass 13/13); pnpm test for @controlai-web/api + @controlai-web/mqtt-bridge + web component tests; openspec validate add-broker-pool-shared-connection --strict"
    status: pending
  - id: manual-smoke-scenarios
    content: "Execute the three manual smoke scenarios from tasks.md §16.6–16.8: two-sites-receive-simultaneously, link-incoming-to-unregistered-device, forked-broker-opens-own-connection"
    status: pending
---

# Plan: Broker Pool Shared Connection + Incoming Device Catalog

## Background & Research

This change is large but the OpenSpec docs already encode every architectural decision (15 numbered Decisions in design.md, two delta specs, 17 task groups in tasks.md). The plan below applies strict TDD ordering, hard-locks the file allowlists for parallel agents, and surfaces a couple of *concrete* discrepancies between the spec text and the actual code that the coder agents need to know about.

### Discrepancies between spec language and current code (READ BEFORE CODING)

1. **Route segment name.** The proposal/design write the page as `/orgs/[orgId]/projects/[projectId]/sites/[siteGroupId]/brokers/[brokerId]/incoming/page.tsx`. The actual on-disk Next.js route uses `[siteId]`, not `[siteGroupId]` (see `apps/web/app/(app)/orgs/[orgId]/projects/[projectId]/sites/[siteId]/brokers/page.tsx`). **Coders must use `[siteId]` to match existing routing.** The semantics are identical (it's the SiteGroup id — Prisma table is named `SiteGroup` via `@@map`; the `Site` model field is just `siteId`).

2. **There is no `[brokerId]` route segment today.** The existing route stops at `.../brokers/page.tsx` (the broker list). The new `/incoming` page requires creating the `[brokerId]/incoming/page.tsx` segment AND the parent `[brokerId]` directory. No `[brokerId]/page.tsx` exists currently and the spec doesn't require one — only `incoming/`.

3. **`resolveBrokerChain` does not yet return `identitySourceBrokerId`.** Per explorer of `packages/api/src/lib/resolve-broker-chain.ts`, the current `ResolvedBroker` type exposes the resolved identity fields but not which broker provided them. Task `get-pool-id-helper-impl` must extend the type **and** the implementation.

4. **No NBIRTH/NDEATH topic regexes exist today.** Only `MODULES_NDATA_TOPIC_RE = /^modules\/[^/]+\/NDATA\/([^/]+)$/` is defined (mqtt-manager.ts:18). The plan adds NBIRTH/NDEATH siblings.

5. **The existing SSE envelope is *richer* than the spec's "old" shape.** The bridge today emits `{ nodeId, siteId, topic, payload, timestamp, parseError? }` (mqtt-manager.ts:159–166). But web consumers (`apps/web/hooks/use-site-inbound.ts`) treat it as `SiteGroupInboundEvent` with fields `siteGroupId, topic, msgType, clientId, ts, payloadSummary, readings[], children[], decoded, source` — meaning **a separate layer (probably the Next.js SSE proxy / route handler that fronts the bridge) reshapes the bridge envelope into the richer form**. Coders must:
   - Identify the reshape layer (likely under `apps/web/app/api/` or a Next.js route handler) and update it to read `poolId` instead of `siteId`/`nodeId` from the bridge.
   - Decide whether the *external* envelope (what `use-site-inbound.ts` consumes) keeps its rich shape or also switches to poolId. **The spec REQUIRES the bridge envelope changes; the proxy/reshape layer must propagate poolId to web consumers.**
   - The `use-site-inbound` hook MUST be updated so `device-tree.tsx` no longer relies on per-leaf siteId for DISCOVERED row synthesis (Decision 4 — synthesis moves to `trpc.incomingDevice.list`).

6. **Pool descendants query.** The bridge needs `prisma.device.findFirst({ where: { realUuid: hwid, site: { brokers: { some: { id: { in: descendantsOfPool(poolId) } } } } } })`. There is no existing "descendants of pool" helper. Either:
   - Add `descendantsOfPool(poolId, prisma): Promise<string[]>` to `packages/api/src/lib/` (walks `Broker.parentBrokerId` outward from the pool root), or
   - Inline the recursive CTE in the bridge query.
   The plan picks option (a): the helper lives next to `listUnregisteredDevicesInPool` and is reused by both bridge ingestion and `listLinkCandidates`.

### Key code references

**File:** `apps/mqtt-bridge/src/mqtt-manager.ts`
- Lines 8–12: `SiteClientState` type
- Line 18: `MODULES_NDATA_TOPIC_RE = /^modules\/[^/]+\/NDATA\/([^/]+)$/`
- Line 29: `clients: Map<string, SiteClientState>` — siteId-keyed today
- Lines 47–60: `ensureSiteClient(siteId, config)`
- Lines 159–166: SSE envelope literal `{ nodeId, siteId, topic, payload, timestamp, parseError? }`
- Lines 197–210: `onSseClientDisconnected(siteId)` (60s idle timer)
- Line 20: `lastSeenWriteByDeviceKey: Map<string, number>` — **pattern to mirror** for `lastIncomingUpsertByHwid` throttle

**File:** `apps/mqtt-bridge/src/broker-registry.ts`
- Lines 7–11: caches (`tenantCaCache`, `brokerConfigCache` LRUCache max=256 TTL=15s)
- Lines 13–20: `clearBrokerCache(brokerId?)`
- Lines 26–94: `getBrokerConfig(siteId)`

**File:** `apps/mqtt-bridge/src/sse-fanout.ts`
- Line 3: `SseMessageHandler = (message: string) => void`
- Lines 9–50: `SseFanout extends EventEmitter`
- Line 11: `siteSubscribers: Map<string, Set<SseMessageHandler>>` — siteId-keyed today
- Lines 13–19: `subscribe(siteId, handler)`
- Lines 32–39: `emit(siteId, message)`
- Lines 42–44: `subscriberCount(siteId)`
- Line 52: singleton `export const sseFanout = new SseFanout()`

**File:** `apps/mqtt-bridge/src/redis-writer.ts`
- Lines 28–54: `writeMessage(siteId, topic, payload)` — Redis key `${siteId}:${topic}` (line 36)
- Lines 59–88: `readMessagesAfter(siteId, topic, lastId, count?)`

**File:** `apps/mqtt-bridge/src/server.ts`
- Lines 21–104: `/sites/:siteId/stream` endpoint
- Lines 47–50: `getBrokerConfig(siteId)` + `ensureSiteClient(siteId, config)` calls
- Lines 52–74: Last-Event-ID replay via `readMessagesAfter`
- Line 86: `sseFanout.subscribe(siteId, handler)`
- Lines 89–93: cleanup → unsubscribe + `onSseClientDisconnected(siteId)`

**File:** `packages/db/prisma/schema.prisma`
- Lines 212–235: `Site` model — needs `incomingDevices IncomingDevice[] @relation("PoolRootForIncomingDevices")` back-relation
- Lines 338–343: `DeviceRegistrationState` enum (reference for new `IncomingDeviceStatus` enum)
- Lines 352–382: `Device` model — needs `linkedIncomingDevice IncomingDevice?` back-relation; `realUuid String?`, `registrationState DeviceRegistrationState @default(UNREGISTERED)`, `siteId String @map("siteGroupId")`
- Latest migration: `20260531000000_fix_cycle_trigger_perform/` (reference structure)

**File:** `packages/api/src/lib/resolve-broker-chain.ts`
- Lines 25–130: `resolveBrokerChain(brokerId, prisma): Promise<ResolvedBroker | null>` + `resolveBrokerChainCached`. **Does NOT currently expose `identitySourceBrokerId`** — must be added.

**File:** `packages/shared-types/src/resolved-broker.ts` (full content; must be extended):
```typescript
import type { BrokerKind, IngestDirection, RetentionPeriod, ThroughputTier } from './enums';

export type ResolvedBroker = {
  endpoint: string | null;
  mqttCert: string | null;
  mqttKey: string | null;
  controlaiTenantId: string | null;
  controlaiSiteId: string | null;
  tlsServername: string | null;
  brokerKind: BrokerKind;
  ingestDirection: IngestDirection;
  throughputTier: ThroughputTier;
  retentionPeriod: RetentionPeriod;
  name: string;
  id: string;
  siteId: string;
  isDefault: boolean;
  isSystemRoot: boolean;
  parentBrokerId: string | null;
  canvasNodeId: string | null;
  hasMqttCert: boolean;
  // NEW (this change):
  identitySourceBrokerId: string;  // brokerId chosen by the existing fallback chain (== poolId today)
};
```

**File:** `packages/shared-types/src/apply.ts` lines 70–80 — old envelope schema (to be removed / replaced):
```typescript
export const TelemetryMessageSchema = z.object({
  nodeId: z.string(),
  siteId: z.string(),
  topic: z.string().optional(),
  payload: z.unknown().optional(),
  status: z.enum(['UNKNOWN', 'HEALTHY', 'DEGRADED', 'UNREACHABLE']).optional(),
  msgPerSec: z.number().optional(),
  timestamp: z.string(),
});
```
**Note:** This `TelemetryMessage` is broader than the bridge SSE envelope — it includes `status`/`msgPerSec` used elsewhere. Coders must determine whether to (a) keep `TelemetryMessage` for the broader use case and introduce a new `SseBrokerMessage` alongside it, or (b) refactor. **Plan assumes (a) — introduce a NEW type `SseBrokerMessage` next to `TelemetryMessage`, leaving the latter intact unless its only consumer is the bridge.** A coder must grep usage before deciding.

**File:** `packages/api/src/trpc.ts` lines 93–134 — `ownerAdminProcedure` (use for all incomingDevice mutations + `sweep`). For read-only `list` and `listLinkCandidates`, also use `ownerAdminProcedure` because the spec says admin-only across the board (Decision 7 + delta spec text).

**File:** `packages/api/src/routers/broker.ts` lines 175–211 — `fork` procedure. Update return to include `requiresApply: true` (additive).

**File:** `packages/api/src/root.ts` lines 21–42 — append `incomingDevice: incomingDeviceRouter` to `appRouter`.

**File:** `apps/web/components/brokers/brokers-client.tsx` lines 13–20 — invalidation pattern reference:
```typescript
const utils = trpc.useUtils();
// utils.broker.list.invalidate({ orgId, siteGroupId });
```

**Files of SSE-consumer-update interest** (Batch 5):
- `apps/web/hooks/use-site-inbound.ts` (single file, ~34 lines, EventSource on line 15)
- `apps/web/hooks/use-site-stream.ts` (line 53 EventSource)
- `apps/web/components/devices/live-broker-log.tsx` lines 231–288 (parses envelope)
- `apps/web/components/devices/device-tree.tsx` lines 258–321 (DISCOVERED synthesis — replace with `trpc.incomingDevice.list`)
- `apps/web/components/dashboard/widgets/sensor-io-stream.tsx` line 180 (EventSource for outbox — may be unaffected; verify)
- `apps/web/components/canvas/canvas.tsx` (gateway telemetry from msg.readings)

### Testing policy (project default)

This codebase uses Vitest with co-located `__tests__/` directories per package:
- `packages/api/src/routers/__tests__/*.test.ts` — mocked Prisma + ctx; assert auth, guards, transaction effects
- `apps/mqtt-bridge/src/__tests__/*.test.ts` — unit tests of pure functions; mocked Prisma + `mqtt` client
- `apps/web/components/**/__tests__/*.test.tsx` — RTL with mocked `trpc.useUtils` / `useQuery`

Strict TDD ordering: every implementation task is preceded by a failing test task in the same batch (or earlier batch).

## Testing Plan

**Batch 1 (Foundation):**
- [ ] `get-pool-id-helper-tests`: Write `packages/api/src/lib/__tests__/get-pool-id.test.ts` covering: (a) leaf broker with parentBrokerId chain → returns root id, (b) root broker → returns own id, (c) system root → returns own id, (d) missing brokerId → returns null. Mock prisma.broker.findUnique to simulate chain.

**Batch 2 (Bridge refactor):**
- [ ] `broker-registry-pool-keying-tests`: Extend `apps/mqtt-bridge/src/__tests__/broker-registry.test.ts` — assert two distinct leaf siteIds whose `getPoolId` returns the same poolId share a single cache entry (only one prisma call); assert `clearBrokerCache(leafSiteId)` evicts the pool-keyed entry; assert `clearBrokerCache()` clears all.
- [ ] `sse-fanout-pool-keying-tests`: Create `apps/mqtt-bridge/src/__tests__/sse-fanout.test.ts` (none exists today). Cover subscribe/unsubscribe/emit/subscriberCount keyed by poolId; sidecar `emitIncomingDeviceUpserted(poolId, incomingId)` reaches all pool subscribers; activeSiteIds renamed to activePoolIds (verify naming).
- [ ] `mqtt-manager-pool-keying-tests`: Create `apps/mqtt-bridge/src/__tests__/mqtt-manager-pool-keying.test.ts`. Scenarios from broker-management delta spec: (i) two SSE clients on sibling leaves L1+L2 → exactly one `mqtt.connect()` call (mock module); (ii) idle close defers until both subscribers depart and 60s elapses; (iii) forked broker (parentBrokerId=null) opens a new pool client distinct from the original root; (iv) SSE envelope emitted as `{ poolId, topic, payload, timestamp, parseError? }` with NO siteId/nodeId.

**Batch 3 (Ingestion):**
- [ ] `incoming-device-upsert-tests`: Create `apps/mqtt-bridge/src/__tests__/incoming-device-upsert.test.ts`. Scenarios from incoming-device-catalog delta spec: (i) NBIRTH/NDATA/NDEATH on unknown hwid → IncomingDevice upserted with status=NEW, firstSeenAt=lastSeenAt=now; (ii) repeat within 30s window → no second DB write; (iii) repeat after 30s+ → UPDATE bumps lastSeenAt/lastTopic/lastPayloadSnippet; (iv) hwid matches existing Device.realUuid in pool descendants → bridge updates Device.lastSeenAt only, never touches IncomingDevice; (v) payload >2KB → stored snippet truncated to ≤2KB; (vi) after each upsert, `sseFanout.emitIncomingDeviceUpserted(poolId, incomingId)` is invoked exactly once.

**Batch 4 (Router):**
- [ ] `incoming-device-router-tests`: Create `packages/api/src/routers/__tests__/incomingDevice.test.ts`. Per procedure:
  - `list`: returns rows for poolId; default status filter is `['NEW']`; pagination via take/skip; ordering by `lastSeenAt DESC`.
  - `link`: positive path mutates Device + IncomingDevice in one transaction; cross-pool deviceId → throws `BAD_REQUEST '다른 브로커 풀의 디바이스에는 연결할 수 없습니다'`; already-registered device → throws `BAD_REQUEST '이미 등록된 디바이스에는 연결할 수 없습니다'`.
  - `register`: positive path creates Device with realUuid=hwid, registrationState=REGISTERED, marks IncomingDevice LINKED; site-not-descendant → throws `BAD_REQUEST '선택한 현장은 이 브로커 풀에 속하지 않습니다'`.
  - `dismiss` / `pin`: positive paths flip status.
  - `sweep`: deletes NEW+DISMISSED rows older than N days; preserves LINKED+PINNED; non-admin → `FORBIDDEN '이 기능은 관리자 조직만 접근할 수 있습니다.'`.
  - `listLinkCandidates`: returns only Devices with registrationState=UNREGISTERED, realUuid=null, siteId in pool descendants; filters siteId/deviceTypeId.

**Batch 5 (Web):**
- [ ] `incoming-devices-table-tests`: Create `apps/web/components/brokers/__tests__/incoming-devices-table.test.tsx`. RTL coverage: row renders all columns with Korean status badges (`신규`/`연결됨`/`무시됨`/`고정됨`); action dropdown shows four labels (`기존 디바이스에 연결` / `새 디바이스로 등록` / `무시` / `고정`); status filter toggle switches between NEW-only and all; expandable JSON payload preview renders; empty state shows `아직 들어온 디바이스가 없습니다. 브로커 풀에서 디바이스 신호가 감지되면 여기에 표시됩니다.`.

**Batch 6 (Verification):**
- [ ] `verification-typecheck-tests`: `pnpm typecheck` (13/13 packages), `pnpm test --filter @controlai-web/api`, `pnpm test --filter @controlai-web/mqtt-bridge`, `pnpm test --filter @controlai-web/web` (or whichever covers `apps/web`), `openspec validate add-broker-pool-shared-connection --strict`.
- [ ] `manual-smoke-scenarios`: Execute tasks.md §16.6–16.8 against a running dev environment.

## Implementation Plan

### Batch 1 — Foundation (DB + shared types + helper)
- [ ] `prisma-incoming-device-model`: Edit `packages/db/prisma/schema.prisma` per design Decision 6 — add `IncomingDevice` model (id, rootBrokerId, hwid, firstSeenAt, lastSeenAt, lastTopic, lastPayloadSnippet, status, linkedDeviceId, createdAt, updatedAt + relations + indexes), add `IncomingDeviceStatus` enum, add back-relations `incomingDevices IncomingDevice[] @relation("PoolRootForIncomingDevices")` on Site and `linkedIncomingDevice IncomingDevice?` on Device. Run `pnpm --filter @controlai-web/db exec prisma migrate dev --name add_incoming_device`. Verify SQL has `@@unique([rootBrokerId, hwid])`, `@@index([rootBrokerId, status])`, `@@index([lastSeenAt])`. Deploy via `pnpm --filter @controlai-web/db exec prisma migrate deploy`.
- [ ] `shared-types-sse-envelope`: Edit `packages/shared-types/src/resolved-broker.ts` to add `identitySourceBrokerId: string`. Create `packages/shared-types/src/sse-broker-message.ts` exporting `SseBrokerMessage` (`{ poolId: string; topic: string; payload: unknown; timestamp: string; parseError?: string }`) and `SseIncomingDeviceUpsertedEvent` (`{ event: 'incoming-device-upserted'; incomingId: string }`). Re-export from `packages/shared-types/src/index.ts`. Decide on `TelemetryMessage` fate (grep usages first — leave in place if used outside the bridge envelope path).
- [ ] `get-pool-id-helper-tests`: Write `packages/api/src/lib/__tests__/get-pool-id.test.ts` per Testing Plan.
- [ ] `get-pool-id-helper-impl`: In `packages/api/src/lib/resolve-broker-chain.ts`, capture the chosen identity-source broker's id during chain walk and add to `ResolvedBroker` return. Export `export async function getPoolId(brokerId: string, prisma: PrismaLike): Promise<string | null>` that calls `resolveBrokerChain` and returns `result?.identitySourceBrokerId ?? null`.

### Batch 2 — Bridge refactor (depends on Batch 1)
- [ ] `broker-registry-pool-keying-tests`: Per Testing Plan.
- [ ] `broker-registry-pool-keying-impl`: Refactor `apps/mqtt-bridge/src/broker-registry.ts`:
  - `brokerConfigCache` typed as `LRUCache<string /* poolId */, ...>`.
  - `getBrokerConfig(siteId)` first calls `getPoolId(siteId, prisma)`; if null return null; else check/populate `brokerConfigCache` under poolId.
  - `clearBrokerCache(brokerId?)`: if brokerId given, resolve to poolId via `getPoolId(brokerId, prisma)` and delete that entry; otherwise clear all.
- [ ] `sse-fanout-pool-keying-tests`: Per Testing Plan.
- [ ] `sse-fanout-pool-keying-impl`: Refactor `apps/mqtt-bridge/src/sse-fanout.ts`:
  - Rename `siteSubscribers` → `poolSubscribers: Map<string /* poolId */, Set<SseMessageHandler>>`.
  - Change all method signatures from `siteId: string` to `poolId: string`.
  - Rename EventEmitter channel `msg:${siteId}` → `msg:${poolId}`.
  - Rename `activeSiteIds()` → `activePoolIds()`.
  - Add `emitIncomingDeviceUpserted(poolId: string, incomingId: string): boolean` that serializes a `SseIncomingDeviceUpsertedEvent` and calls `this.emit(poolId, ...)` with a discriminated envelope (or new event channel `sidecar:${poolId}` — coder decides; tests assert reach).
- [ ] `redis-writer-pool-keying-impl`: Refactor `apps/mqtt-bridge/src/redis-writer.ts` — `writeMessage(poolId, topic, payload)` and `readMessagesAfter(poolId, topic, lastId, count?)`; Redis key `${poolId}:${topic}`. No data migration.
- [ ] `mqtt-manager-pool-keying-tests`: Per Testing Plan.
- [ ] `mqtt-manager-pool-keying-impl`: Refactor `apps/mqtt-bridge/src/mqtt-manager.ts`:
  - Rename `clients: Map<string, SiteClientState>` → `pools: Map<string /* poolId */, PoolClientState>` (rename internal type to `PoolClientState`; keep shape).
  - Add `ensureClientForPool(poolId, config): void` internal worker.
  - Keep exported `ensureSiteClient(siteId, config)` as a thin wrapper that resolves siteId→poolId via `getPoolId` then calls `ensureClientForPool`.
  - `client.on('message', ...)`: emit envelope `{ poolId, topic, payload, timestamp, parseError? }`. Drop `nodeId` and `siteId`.
  - All log prefixes `[mqtt:${siteId}]` → `[mqtt:pool=${poolId}]`.
  - `onSseClientDisconnected(siteId)` resolves to poolId then checks `sseFanout.subscriberCount(poolId)`; idle timer attaches to pool state.
- [ ] `server-pool-routing-impl`: Refactor `apps/mqtt-bridge/src/server.ts` `/sites/:siteId/stream`:
  - After JWT verification, call `const poolId = await getPoolId(siteId, prisma)`; if null → 404.
  - `getBrokerConfig(siteId)` still accepts siteId (it does the resolution internally).
  - `ensureSiteClient(siteId, config)` wrapper unchanged externally; internally pools.
  - `readMessagesAfter(poolId, '#', lastEventId, 100)`.
  - `sseFanout.subscribe(poolId, handler)` / `unsubscribe(poolId, handler)`.
  - On disconnect: `sseFanout.unsubscribe(poolId, handler)`, `onSseClientDisconnected(siteId)`.

### Batch 3 — IncomingDevice ingestion (depends on Batch 2)
- [ ] `nbirth-ndeath-topic-regex`: In `apps/mqtt-bridge/src/mqtt-manager.ts`, add `MODULES_NBIRTH_TOPIC_RE = /^modules\/[^/]+\/NBIRTH\/([^/]+)$/` and `MODULES_NDEATH_TOPIC_RE = /^modules\/[^/]+\/NDEATH\/([^/]+)$/`. Add a helper `extractHwidFromTopic(topic): { hwid: string; msgType: 'NBIRTH' | 'NDATA' | 'NDEATH' } | null` that tries all three.
- [ ] `incoming-device-upsert-tests`: Per Testing Plan.
- [ ] `incoming-device-upsert-impl`: In `apps/mqtt-bridge/src/mqtt-manager.ts` message handler (after CBOR/JSON parse, before the existing device-update path):
  - Use `extractHwidFromTopic(topic)`; if null skip.
  - Query `prisma.device.findFirst({ where: { realUuid: hwid, site: { brokers: { some: { id: { in: <descendantsOfPool(poolId)> } } } } } })`. If found → existing-device path (unchanged: update lastSeenAt, throttled).
  - If not found → check `lastIncomingUpsertByHwid.get(\`${poolId}:${hwid}\`)` against 30s TTL; skip if within window. Else:
    - Truncate payload: `const snippet = (() => { try { const s = JSON.stringify(payload); return s.length > 2048 ? JSON.parse(s.slice(0, 2048)) : payload; } catch { return null; } })()` — or store as Json/string per Prisma column.
    - `prisma.incomingDevice.upsert({ where: { rootBrokerId_hwid: { rootBrokerId: poolId, hwid } }, update: { lastSeenAt: new Date(), lastTopic: topic, lastPayloadSnippet: snippet }, create: { rootBrokerId: poolId, hwid, lastTopic: topic, lastPayloadSnippet: snippet, status: 'NEW' } })`.
    - Update `lastIncomingUpsertByHwid.set(\`${poolId}:${hwid}\`, Date.now())`.
    - `sseFanout.emitIncomingDeviceUpserted(poolId, upserted.id)`.
  - Add `descendantsOfPool(poolId, prisma): Promise<string[]>` helper in **`packages/api/src/lib/pool-descendants.ts`** exporting from `@controlai-web/api/lib`. Bridge imports it. Helper walks `Broker.parentBrokerId` chain outward from `poolId` and returns all broker ids in the pool (recursive CTE or iterative BFS — either is fine for cardinality expected).

### Batch 4 — tRPC router (depends on Batch 1; PARALLELIZABLE with Batch 3)
- [ ] `incoming-device-router-tests`: Per Testing Plan.
- [ ] `list-unregistered-helper`: Create `packages/api/src/lib/list-unregistered-devices-in-pool.ts` exporting `listUnregisteredDevicesInPool(rootBrokerId: string, opts: { siteId?: string; deviceTypeId?: string }, prisma)`. Uses `descendantsOfPool` (Batch 3) + Site descendants.
- [ ] `incoming-device-router-impl`: Create `packages/api/src/routers/incomingDevice.ts`:
  ```typescript
  export const incomingDeviceRouter = router({
    list: ownerAdminProcedure.input(z.object({ orgId: z.string(), rootBrokerId: z.string(), status: z.array(z.nativeEnum(IncomingDeviceStatus)).optional(), take: z.number().int().positive().max(200).optional(), skip: z.number().int().nonnegative().optional() })).query(...),
    listLinkCandidates: ownerAdminProcedure.input(z.object({ orgId: z.string(), rootBrokerId: z.string(), siteId: z.string().optional(), deviceTypeId: z.string().optional() })).query(...),
    link: ownerAdminProcedure.input(z.object({ orgId: z.string(), incomingId: z.string(), deviceId: z.string() })).mutation(...),
    register: ownerAdminProcedure.input(z.object({ orgId: z.string(), incomingId: z.string(), siteId: z.string(), deviceTypeId: z.string(), name: z.string() })).mutation(...),
    dismiss: ownerAdminProcedure.input(z.object({ orgId: z.string(), incomingId: z.string() })).mutation(...),
    pin: ownerAdminProcedure.input(z.object({ orgId: z.string(), incomingId: z.string() })).mutation(...),
    sweep: ownerAdminProcedure.input(z.object({ orgId: z.string(), olderThanDays: z.number().int().positive().optional() })).mutation(...),
  });
  ```
  Korean error copy verbatim. Link + register use `ctx.prisma.$transaction`. Register `incomingDevice: incomingDeviceRouter` in `packages/api/src/root.ts`.
- [ ] `broker-fork-requires-apply`: In `packages/api/src/routers/broker.ts` `fork` (line 175–211), wrap the `tx.broker.update(...)` result as `return { broker: <updated>, requiresApply: true }`. Update consumers if any (search `broker.fork.useMutation` usage in web).
- [ ] `broker-get-pool-id-procedure`: Add to `packages/api/src/routers/broker.ts`:
  ```typescript
  getPoolId: orgProcedure.input(z.object({ orgId: z.string(), brokerId: z.string() })).query(async ({ ctx, input }) => {
    return getPoolId(input.brokerId, ctx.prisma);
  })
  ```

### Batch 5 — Web (depends on Batches 1+2+3+4)
- [ ] `web-sse-consumers-update`: Identify the bridge↔web SSE proxy/reshape layer (grep for `EventSource(`/`/sites/.+/stream` in `apps/web/app/api/`) and update it to read `poolId` from the new bridge envelope. Then:
  - Update `apps/web/hooks/use-site-inbound.ts` to type events as `SseBrokerMessage | SseIncomingDeviceUpsertedEvent` (discriminated union). Convert downstream `siteGroupId` references to `poolId` OR keep the reshape layer producing the legacy `SiteGroupInboundEvent` shape if web pages still need its rich fields. **Coder must pick one strategy and document.**
  - Update `apps/web/components/devices/live-broker-log.tsx` to use `poolId` (resolve display name via cached `trpc.broker.get(poolId)`).
  - Update `apps/web/components/devices/device-tree.tsx` — REMOVE the live-SSE DISCOVERED row synthesis; replace with `trpc.incomingDevice.list({ rootBrokerId: poolId, status: ['NEW'] })` query.
  - Update `apps/web/hooks/use-site-stream.ts` if it consumes the same envelope shape.
  - Audit `apps/web/components/dashboard/widgets/sensor-io-stream.tsx` line 180 and `apps/web/components/canvas/canvas.tsx` line 184–203 — only update if they consume the bridge envelope (sensor-io-stream uses outbox, may be unrelated).
- [ ] `incoming-devices-table-tests`: Per Testing Plan.
- [ ] `incoming-devices-table-component`: Create `apps/web/components/brokers/incoming-devices-table.tsx` with columns + Korean status badges + action dropdown. Props: `{ rows: IncomingDevice[]; onLink, onRegister, onDismiss, onPin }`.
- [ ] `link-modal-component`: Create `apps/web/components/brokers/link-to-existing-device-modal.tsx`. Site filter dropdown enumerates pool leaf sites (query via existing `trpc.site.list` filtered). DeviceType filter dropdown. Candidate table from `trpc.incomingDevice.listLinkCandidates`. Confirm → `trpc.incomingDevice.link` mutation; on success close + invalidate `incomingDevice.list`.
- [ ] `incoming-page-route`: Create `apps/web/app/(app)/orgs/[orgId]/projects/[projectId]/sites/[siteId]/brokers/[brokerId]/incoming/page.tsx`:
  - Resolves brokerId → poolId via `trpc.broker.getPoolId.useQuery({ orgId, brokerId })`.
  - Queries `trpc.incomingDevice.list.useQuery({ orgId, rootBrokerId: poolId, status: filter })` with status-filter toggle (default `['NEW']`).
  - Subscribes via `useSiteInbound` (or new `useIncomingDeviceUpserts(poolId)` hook) — on `incoming-device-upserted` event, `utils.incomingDevice.list.invalidate({ orgId, rootBrokerId: poolId })`.
  - Renders `IncomingDevicesTable`; per-row actions trigger `LinkToExistingDeviceModal`, the existing Device-create form (prefilled `realUuid = incoming.hwid`), or direct `dismiss`/`pin` mutations.
  - Admin "Clean up old" button → confirm dialog → `trpc.incomingDevice.sweep.useMutation({ olderThanDays: 30 })`.
- [ ] `brokers-client-badge`: In `apps/web/components/brokers/brokers-client.tsx` broker row (lines 73–114): fetch NEW count per broker (use `trpc.incomingDevice.list.useQuery({ ..., status: ['NEW'], take: 1 })` or add a dedicated `count` proc — recommend dedicated `incomingDevice.countByStatus` proc for efficiency); render badge `들어오는: N` linked to `/orgs/.../brokers/<brokerId>/incoming` when N>0. Wire toast in fork mutation: on `data.requiresApply === true` show `'브로커가 분리되었습니다. 새 인증서 발급을 위해 Apply를 실행하세요.'`.

### Batch 6 — Docs + Verification
- [ ] `docs-broker-pool-model`: Create `docs/broker-pool-model.md` (or extend nearest existing arch doc) — summarise pool concept + IncomingDevice flow + mermaid from design.md. Update `apps/mqtt-bridge/README.md` with a "Pool keying" section linking to design.md.
- [ ] `verification-typecheck-tests`: Per Testing Plan.
- [ ] `manual-smoke-scenarios`: Per Testing Plan.

## Delegation Notes

### Batch 1 (parallel — 3 agents)
- [ ] **Coder A** — Prisma: `prisma-incoming-device-model` → files: `packages/db/prisma/schema.prisma` + new file under `packages/db/prisma/migrations/<timestamp>_add_incoming_device/migration.sql` (generated).
- [ ] **Coder B** — Shared types: `shared-types-sse-envelope` → files: `packages/shared-types/src/resolved-broker.ts`, `packages/shared-types/src/sse-broker-message.ts` (new), `packages/shared-types/src/index.ts`.
- [ ] **Coder C** — Helper: `get-pool-id-helper-tests` + `get-pool-id-helper-impl` → files: `packages/api/src/lib/resolve-broker-chain.ts`, `packages/api/src/lib/__tests__/get-pool-id.test.ts` (new).

### Batch 2 (after Batch 1; parallel — 3 agents)
- [ ] **Coder D** — Registry: `broker-registry-pool-keying-tests` + `broker-registry-pool-keying-impl` → files: `apps/mqtt-bridge/src/broker-registry.ts`, `apps/mqtt-bridge/src/__tests__/broker-registry.test.ts`.
- [ ] **Coder E** — Fanout + Redis: `sse-fanout-pool-keying-tests` + `sse-fanout-pool-keying-impl` + `redis-writer-pool-keying-impl` → files: `apps/mqtt-bridge/src/sse-fanout.ts`, `apps/mqtt-bridge/src/__tests__/sse-fanout.test.ts` (new), `apps/mqtt-bridge/src/redis-writer.ts`.
- [ ] **Coder F** — Manager + server: `mqtt-manager-pool-keying-tests` + `mqtt-manager-pool-keying-impl` + `server-pool-routing-impl` → files: `apps/mqtt-bridge/src/mqtt-manager.ts`, `apps/mqtt-bridge/src/server.ts`, `apps/mqtt-bridge/src/__tests__/mqtt-manager-pool-keying.test.ts` (new).

### Batch 3 (after Batch 2; 1 agent — coupled to mqtt-manager.ts)
- [ ] **Coder G** — Ingestion: `nbirth-ndeath-topic-regex` + `incoming-device-upsert-tests` + `incoming-device-upsert-impl` → files: `apps/mqtt-bridge/src/mqtt-manager.ts`, `apps/mqtt-bridge/src/__tests__/incoming-device-upsert.test.ts` (new), `packages/api/src/lib/pool-descendants.ts` (new).

### Batch 4 (after Batch 1; PARALLEL with Batch 2+3 — independent of bridge — 2 agents)
- [ ] **Coder H** — Router: `incoming-device-router-tests` + `list-unregistered-helper` + `incoming-device-router-impl` → files: `packages/api/src/routers/incomingDevice.ts` (new), `packages/api/src/routers/__tests__/incomingDevice.test.ts` (new), `packages/api/src/lib/list-unregistered-devices-in-pool.ts` (new), `packages/api/src/root.ts`.
  - **Dependency note:** `incoming-device-router-impl` needs `pool-descendants.ts` (created in Batch 3). Either Coder H stubs it locally and Coder G replaces, or both agree on the signature up-front and merge after Batch 3 completes. Recommend: lift `pool-descendants.ts` into Batch 1 as a 4th sub-task (Coder C extends scope), so both Batch 3 and Batch 4 import it cleanly. **PLAN ADJUSTMENT:** move `pool-descendants.ts` creation into Batch 1 under Coder C's allowlist; remove from Batch 3.
- [ ] **Coder I** — Broker router updates: `broker-fork-requires-apply` + `broker-get-pool-id-procedure` → files: `packages/api/src/routers/broker.ts`, `packages/api/src/routers/__tests__/broker.test.ts` (extend existing).

### Batch 5 (after Batches 2+3+4; parallel — 4 agents)
- [ ] **Coder J** — SSE consumers: `web-sse-consumers-update` → files: `apps/web/hooks/use-site-inbound.ts`, `apps/web/hooks/use-site-stream.ts`, `apps/web/components/devices/live-broker-log.tsx`, `apps/web/components/devices/device-tree.tsx`, plus whichever Next.js route handler proxies the SSE (to be located by grep — coder must surface the exact path to the orchestrator before editing). **EXCLUDES** sensor-io-stream.tsx and canvas.tsx (those are Coder K's territory — see allowlist rule below).
- [ ] **Coder K** — Dashboard/canvas SSE audit: `apps/web/components/dashboard/widgets/sensor-io-stream.tsx`, `apps/web/components/canvas/canvas.tsx`. Only modify if grep confirms they read bridge envelope fields; otherwise leave untouched and report no-op.
- [ ] **Coder L** — Table + modal + tests: `incoming-devices-table-tests` + `incoming-devices-table-component` + `link-modal-component` → files: `apps/web/components/brokers/incoming-devices-table.tsx` (new), `apps/web/components/brokers/link-to-existing-device-modal.tsx` (new), `apps/web/components/brokers/__tests__/incoming-devices-table.test.tsx` (new).
- [ ] **Coder M** — Page + sidebar badge: `incoming-page-route` + `brokers-client-badge` → files: `apps/web/app/(app)/orgs/[orgId]/projects/[projectId]/sites/[siteId]/brokers/[brokerId]/incoming/page.tsx` (new — also creates the `[brokerId]/` directory), `apps/web/components/brokers/brokers-client.tsx`.

### Batch 6 (after Batch 5; 1 agent for docs, then 1 agent for verification)
- [ ] **Coder N** — Docs: `docs-broker-pool-model` → files: `docs/broker-pool-model.md` (new), `apps/mqtt-bridge/README.md`.
- [ ] **Coder O** — Verification: `verification-typecheck-tests` + `manual-smoke-scenarios` → no file writes (orchestrator-driven test/smoke harness).

### Dependencies

```
Batch 1 (prisma + shared-types + getPoolId/pool-descendants helpers)
  └─→ Batch 2 (bridge refactor — depends on getPoolId + shared-types)
        └─→ Batch 3 (incoming upsert — depends on pool-keyed mqtt-manager state)
  └─→ Batch 4 (tRPC router — depends on Prisma model + pool-descendants helper; INDEPENDENT of bridge)
              └─→ Batch 5 (web — depends on router + bridge envelope shape)
                    └─→ Batch 6 (docs + verification)
```

Batches 2 and 4 run **in parallel** after Batch 1; Batch 3 is gated on Batch 2 only.

### Risk Areas

1. **File-overlap risk in Batch 2 + Batch 3 on `mqtt-manager.ts`.** Coder F (Batch 2) refactors the file to poolId-keyed; Coder G (Batch 3) adds the IncomingDevice upsert path in the same file. Sequencing prevents a merge conflict (Batch 3 runs after Batch 2). Do NOT parallelise.
2. **`packages/api/src/root.ts` is touched by Coder H only** — no other Batch 4/5 coder may touch it. If Coder I needs to add anything, they coordinate with Coder H.
3. **`packages/api/src/routers/broker.ts` is touched by Coder I only** in Batch 4. If Batch 5's Coder M needs to call `broker.getPoolId` they consume it via tRPC client — no broker.ts edit.
4. **The SSE proxy/reshape layer is unknown until Coder J greps for it.** Coder J MUST report the discovered path back to the orchestrator before editing so the file is added to the Batch 5 allowlist (and no other coder touches it).
5. **`TelemetryMessage` vs new `SseBrokerMessage`** — Coder B grep usages before deciding fate. If `TelemetryMessage` is only the bridge envelope, replace it; otherwise keep it and add `SseBrokerMessage` alongside. Document decision in shared-types/index.ts.
6. **Bridge restart drops in-flight MQTT connections.** Per design Migration Plan this is acceptable (seconds of gap). No special handling.
7. **Redis stream key migration is implicit.** Old `${siteId}:${topic}` entries are abandoned and age out via MAXLEN. No explicit cleanup needed; document in apps/mqtt-bridge/README.md.
8. **Bridge ingestion needs `descendantsOfPool`.** Hosted in `packages/api/src/lib/pool-descendants.ts` (Batch 1 per plan adjustment). Bridge imports across package boundaries — verify `apps/mqtt-bridge` can import from `@controlai-web/api` (or co-locate the helper in a `@controlai-web/db` consumable location if not). **Coder C verifies import path during Batch 1.**
9. **Korean copy must be byte-exact.** Grep for the exact strings in the spec deltas — do not paraphrase. Add a string-equality assertion in router tests.
10. **`broker.fork` return shape change is technically breaking** for any web consumer that destructures the Prisma broker result directly. Coder I greps `broker.fork.useMutation` usages in `apps/web/` and updates them (likely just `brokers-client.tsx`).

## Done Criteria

- [ ] All `todos[]` in frontmatter have `status: done` and matching body checklists are `[x]`
- [ ] `pnpm typecheck` passes across all 13 packages
- [ ] `pnpm test --filter @controlai-web/api` passes (including new `incomingDevice.test.ts`)
- [ ] `pnpm test --filter @controlai-web/mqtt-bridge` passes (including `mqtt-manager-pool-keying.test.ts`, `incoming-device-upsert.test.ts`, `sse-fanout.test.ts`, updated `broker-registry.test.ts`)
- [ ] Web component tests pass (`incoming-devices-table.test.tsx`)
- [ ] `openspec validate add-broker-pool-shared-connection --strict` passes
- [ ] OpenSpec tasks 1.1–17.2 from `openspec/changes/add-broker-pool-shared-connection/tasks.md` are all `[x]`
- [ ] Manual smoke §16.6 (two sites under one root receive simultaneously) confirmed
- [ ] Manual smoke §16.7 (link incoming hwid to unregistered Device) confirmed
- [ ] Manual smoke §16.8 (fork opens new pool connection, toast prompts Apply) confirmed
- [ ] No `siteId`/`nodeId` fields remain in any bridge SSE envelope path (grep audit)
- [ ] Bridge logs show `[mqtt:pool=...]` format on connection events

# Add Broker Pool Shared Connection + Incoming Device Catalog

## Why

Today every leaf `Site (Broker)` row that inherits identity from a root opens its **own** MQTT connection to the upstream broker. Because the inherited cert/key/clientId is identical for all leaves sharing a root, the upstream broker treats them as duplicate clients and disconnects whichever connected first. Observable symptom: after creating a second site under the system-default broker, the first site stopped receiving any physical device messages.

The root cause is a model mismatch. The recursive-hierarchy change (`broker-management` spec) made identity *inherited* but kept connection plumbing *per-leaf-row*. The two are incompatible at the MQTT layer where mTLS cert identity is the de-facto client identity.

Independently, the admin testing workflow needs a way to see "what physical hardware is on the wire right now, even if no one has registered it yet" and link incoming hardware IDs to pre-built unregistered `Device` rows across the sites in a broker pool. There is no per-message attribution on the wire (all devices ship to one default endpoint + group_id + cert), so the linking step is fundamentally manual and pool-scoped.

This change unifies both concerns under a single concept: the **broker pool**. A pool is the set of broker rows that share an upstream identity (today: leaves of one rootBrokerId). One pool = one upstream connection = one incoming-devices catalog.

## What Changes

1. **mqtt-bridge: re-key by rootBrokerId.** One `mqtt.connect` per pool. SSE fanout, broker-config cache, Redis stream key, and idle-close logic all switch from `siteId` to `rootBrokerId` internally. External wire (SSE URL `/sites/:siteId/stream`, JWT `siteGroupId` claim) stays unchanged — the bridge resolves leaf → root on request.

2. **SSE envelope: rootBrokerId-tagged.** Messages emitted to subscribers carry `{ rootBrokerId, topic, payload, timestamp }`. The per-leaf `siteId` field is removed from the envelope (it was misleading: the bridge cannot attribute a wire message to one specific leaf). Web consumers update to use `rootBrokerId` for incoming-device UX; registered-device views are unchanged (they read from DB filtered by `siteId`).

3. **New Prisma model `IncomingDevice`.** Persisted catalog of every hwid the bridge has seen on a pool, with `firstSeenAt`, `lastSeenAt`, `lastTopic`, `lastPayloadSnippet`, `status ∈ {NEW, LINKED, DISMISSED, PINNED}`. Uniqueness: `(rootBrokerId, hwid)`.

4. **mqtt-bridge: IncomingDevice upsert on unknown hwid.** On every NBIRTH / NDATA / NDEATH message whose hwid does not match any existing `Device.realUuid` within the pool, the bridge upserts an IncomingDevice row (throttled to 30s per hwid to bound DB write volume).

5. **tRPC `incomingDevice` router.** Procedures:
   - `list(rootBrokerId, status?)` — admin-only, paginated
   - `link(incomingId, deviceId)` — set `Device.realUuid = incoming.hwid`, `Device.registrationState = 'REGISTERED'`, `IncomingDevice.status = 'LINKED'`
   - `register(incomingId, siteId, deviceTypeId, name)` — create new Device row with `realUuid = incoming.hwid`, mark IncomingDevice LINKED
   - `dismiss(incomingId)` — set `status = 'DISMISSED'` (hidden by default, kept for audit)
   - `pin(incomingId)` — set `status = 'PINNED'` (excluded from TTL sweep)
   - `sweep(olderThanDays = 30)` — admin-only, deletes idle non-pinned non-linked rows. Designed to be called by an external scheduler (future daemon-side cron); no in-process timer.

6. **UI: "Incoming Devices" page** under each broker route — `/orgs/X/projects/Y/sites/Z/brokers/B/incoming`. Resolves the broker's rootBrokerId, queries `incomingDevice.list` for that pool, subscribes to the shared SSE stream so new arrivals appear live. Each row has Link / Register / Dismiss / Pin actions. Link picker enumerates unregistered `Device` rows across **all sites under the pool**, filterable by site + deviceType.

7. **Hard cutover.** No feature flag. Refactor lands as one commit set; once deployed, the duplicate-cert disconnect war ends immediately.

8. **Future scope explicitly deferred** (out-of-band notes for next change):
   - Per-org broker pool ownership (today: single system-default pool shared by all orgs)
   - Project portability across orgs / daemons (re-target cert + endpoint + group_id)
   - Non-MQTT broker kinds joining the pool model (the `IncomingDevice` table is broker-protocol-agnostic; the bridge upsert path is MQTT-specific until other protocols land)

## Impact

- **Affected specs:**
  - `broker-management` — modified: identity-inheritance MQTT contract gains "one connection per pool" requirement
  - `site-management` — unchanged (still tracks leaf siteId for Device ownership)
  - `incoming-device-catalog` — **new spec**: defines the IncomingDevice model, persistence, linking workflow
- **Affected code:**
  - `apps/mqtt-bridge/src/{mqtt-manager,broker-registry,sse-fanout,redis-writer,server}.ts` — refactored to pool-keyed
  - `packages/db/prisma/schema.prisma` — new `IncomingDevice` model + migration
  - `packages/api/src/routers/incomingDevice.ts` — new router
  - `packages/api/src/lib/resolve-broker-chain.ts` — gains a `getPoolId(siteId)` helper alias for rootBrokerId terminology
  - `apps/web/app/(app)/orgs/[orgId]/projects/[projectId]/sites/[siteGroupId]/brokers/[brokerId]/incoming/page.tsx` — new page
  - `apps/web/components/brokers/incoming-devices-table.tsx` — new component
- **Wire compat preserved:** JWT `siteGroupId` claim, SSE URL `/sites/:siteId/stream`, Prisma `Broker.siteId` (== physical Site table), tRPC `siteGroupId` input names — all UNCHANGED.
- **Breaking (internal only):** SSE message envelope drops `siteId`, adds `rootBrokerId`. Web consumers must update. Redis stream keys migrate from `${siteId}:${topic}` to `${rootBrokerId}:${topic}` — historical entries under old keys are abandoned (acceptable; replay buffer is ephemeral).

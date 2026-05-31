# Broker Pool Model

The mqtt-bridge groups brokers into **pools** so leaf sites that inherit the same upstream identity share a single MQTT connection instead of opening duplicate-cert connections that fight each other on the broker side.

A **pool** is the connected sub-tree of brokers that resolve to the same identity (cert + key + endpoint + SNI + ControlAI tenant/site). The **poolId** is the broker id at the top of that resolution walk — exposed as `ResolvedBroker.identitySourceBrokerId` and via `getPoolId(brokerId, prisma)`.

## Why pools exist

Before this model, the bridge keyed MQTT connections, the broker-registry LRU cache, the SSE fanout map, and the Redis stream keys by `siteId`. Two leaf sites under one shared root would open two MQTT connections with the *same* client cert; the upstream broker would forcibly drop one of them, producing intermittent unreachability. Pool-keying collapses those into one connection.

## Shape

```mermaid
flowchart TD
  SR["System Root Broker<br/>(isSystemRoot=true)<br/>cert+key+endpoint here"]
  R1["Tenant Root<br/>inherits identity"]
  L1["Leaf Site A<br/>(no own cert)"]
  L2["Leaf Site B<br/>(no own cert)"]
  F["Forked Broker<br/>(parentBrokerId=null<br/>own cert+key)"]

  SR --> R1
  R1 --> L1
  R1 --> L2
  SR -.fork.-> F

  subgraph Pool1["Pool A (poolId = SR.id)"]
    SR
    R1
    L1
    L2
  end

  subgraph Pool2["Pool B (poolId = F.id)"]
    F
  end
```

`L1` and `L2` both resolve to `poolId = SR.id`. They share:

- one entry in `mqtt-manager.pools: Map<poolId, PoolClientState>` → one `mqtt.connect()`
- one entry in `broker-registry.brokerConfigCache` (LRU keyed by poolId)
- one set of SSE subscribers under `sseFanout.poolSubscribers.get(poolId)`
- Redis stream key `${poolId}:${topic}`

`F` is a fork: same tenant data was copied into its own row but `parentBrokerId` was set to `null`. `getPoolId(F.id) === F.id`, so it gets a **separate** pool client. The fork mutation returns `{ broker, requiresApply: true }` so the UI can prompt Apply for the new daemon-side identity.

## SSE envelope

```ts
type SseBrokerMessage = {
  poolId: string;       // identifies the pool, not a single site
  topic: string;
  payload: unknown;
  timestamp: string;
  parseError?: string;
};

type SseIncomingDeviceUpsertedEvent = {
  event: 'incoming-device-upserted';
  incomingId: string;
};
```

`nodeId` and `siteId` are removed from the wire shape. The external URL (`/sites/:siteId/stream`) and JWT claim names are unchanged — the bridge resolves `siteId → poolId` internally before subscribing.

## IncomingDevice flow

```mermaid
flowchart LR
  M["mqtt message<br/>modules/.../NBIRTH|NDATA|NDEATH/<hwid>"] --> X["extractHwidFromTopic"]
  X -->|match| L["prisma.device.findFirst<br/>realUuid in pool descendants?"]
  L -->|hit| D["existing-device path<br/>(lastSeen update)"]
  L -->|miss| T["30s throttle<br/>Map<poolId:hwid, ts>"]
  T -->|within window| S["skip"]
  T -->|past window| U["truncate payload to 2KB<br/>incomingDevice.upsert<br/>(status=NEW)"]
  U --> E["sseFanout.emitIncomingDeviceUpserted(poolId, id)"]
  E --> W["web /incoming page invalidates list"]
```

Admins resolve incoming hwids via `incomingDevice.link` (attach to existing UNREGISTERED Device), `register` (create new Device), `dismiss`, `pin`, or `sweep` (cleanup of NEW+DISMISSED rows older than N days).

## References

- Spec: `openspec/changes/add-broker-pool-shared-connection/`
- Bridge code: `apps/mqtt-bridge/src/`
- Router: `packages/api/src/routers/incomingDevice.ts`
- Helpers: `packages/api/src/lib/get-pool-id.ts`, `packages/api/src/lib/pool-descendants.ts`
- Schema: `packages/db/prisma/schema.prisma` (`IncomingDevice`, `IncomingDeviceStatus`)

# @controlai-web/mqtt-bridge

Standalone Hono + mqtt.js + ioredis SSE telemetry service for controlai-web.

## Overview

The mqtt-bridge subscribes to MQTT brokers on behalf of browsers, fans out live
telemetry via Server-Sent Events (SSE), and buffers messages in Upstash Redis Streams.

## Pool keying

Connections, caches, and Redis stream keys are keyed by **poolId** (`= ResolvedBroker.identitySourceBrokerId`), not by siteId. A pool is the set of brokers that share an upstream identity via the parent chain, so two leaf sites inheriting the same root open exactly one upstream MQTT connection. See [`docs/broker-pool-model.md`](../../docs/broker-pool-model.md) and `openspec/changes/add-broker-pool-shared-connection/design.md` for the full model.

- `mqtt-manager.pools: Map<poolId, PoolClientState>` — one MQTT client per pool. `ensureClientForPool(poolId, config)` is internal; `ensureSiteClient(siteId, config)` is a thin wrapper that resolves siteId → poolId via `getPoolId`.
- `broker-registry.brokerConfigCache` — LRU(max=256, ttl=15s) keyed by poolId. `clearBrokerCache(brokerId?)` resolves brokerId → poolId before deletion.
- `sse-fanout.poolSubscribers: Map<poolId, Set<handler>>` — `subscribe(poolId, handler)`, `subscriberCount(poolId)`, `activePoolIds()`, plus sidecar `emitIncomingDeviceUpserted(poolId, incomingId)` for the `/incoming` UI.
- `redis-writer` stream keys are `${poolId}:${topic}`. No data migration; old `${siteId}:${topic}` keys age out via MAXLEN.
- SSE envelope: `{ poolId, topic, payload, timestamp, parseError? }`. Sidecar event: `{ event: 'incoming-device-upserted', incomingId }`.
- External `/sites/:siteId/stream` URL and JWT claim names are unchanged.
- Idle close grace: 60s after the last SSE subscriber of a pool disconnects.

## IncomingDevice ingestion

For MQTT topics matching `modules/<gateway>/{NBIRTH,NDATA,NDEATH}/<hwid>`:

1. If a `Device.realUuid === hwid` exists in the pool's broker descendants, the existing device path runs (no IncomingDevice write).
2. Otherwise the bridge throttles by `${poolId}:${hwid}` with a 30s TTL and upserts `IncomingDevice(rootBrokerId=poolId, hwid, status='NEW', lastTopic, lastPayloadSnippet)`. Payload snippets are truncated to ≤2KB.
3. After every successful upsert the bridge emits the `incoming-device-upserted` sidecar to the pool's SSE subscribers so the web UI can invalidate its query.

## Phase 1: Fly.io deployment

```bash
# From the monorepo root
cd apps/mqtt-bridge

# Authenticate with Fly.io
fly auth login

# Create the app (first time)
fly launch --name controlai-mqtt-bridge --region nrt --no-deploy

# Set secrets
fly secrets set \
  DATABASE_URL="postgresql://..." \
  STREAM_JWT_SECRET="your-32-char-secret" \
  UPSTASH_REDIS_URL="rediss://..." \
  UPSTASH_REDIS_TOKEN="your-token"

# Deploy
fly deploy --app controlai-mqtt-bridge
```

## Phase 2: EC2 sidecar

See `deploy/aws/docker-compose.mqtt-bridge.yml.tmpl` for the Docker Compose template.

```bash
# On the EC2 host
docker compose -f docker-compose.mqtt-bridge.yml up -d
```

Then update Traefik to route `stream.<deployment>.sslip.io → mqtt-bridge:8080`.

## Environment variables

See `.env.example` for all required environment variables.

## API

- `GET /health` — Returns `{ status, activeSites, totalSubscribers }`
- `GET /sites/:siteId/stream?token=<jwt>` — SSE stream; requires valid HS256 JWT from `stream.token` tRPC

## Pool keying

Reference design: `openspec/changes/add-broker-pool-shared-connection/design.md`

- Connections are keyed by `poolId` (currently `identitySourceBrokerId`, i.e. root broker identity source), not by leaf site/broker id.
- Redis stream keys are `${poolId}:${topic}`.
- SSE broker message envelope:
  - `{ poolId, topic, payload, timestamp, parseError? }`
- IncomingDevice live-refresh sidecar event:
  - `{ event: 'incoming-device-upserted', incomingId }`
- IncomingDevice DB upserts are throttled to one write per hwid per 30s window.
- Idle pool MQTT clients are closed after 60s with zero pool subscribers.

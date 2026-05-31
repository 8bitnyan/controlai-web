# Broker Management Delta — Shared Connection

## MODIFIED Requirements

### Requirement: MQTT Bridge Resolves Identity Through Chain

The MQTT bridge SHALL open exactly **one** upstream MQTT connection per broker **pool** (set of brokers sharing an upstream identity, identified today by the rootBrokerId from `resolveBrokerChain`). All leaf brokers under the same pool SHALL share that connection. The bridge SHALL NOT open multiple upstream connections with the same mTLS client certificate.

The bridge SHALL key its connection map, broker-config cache, SSE subscriber fanout, and Redis stream all by **poolId** (not by leaf siteId). External wire interfaces — the SSE URL `/sites/:siteId/stream` and the JWT `siteGroupId` claim — SHALL remain unchanged; the bridge resolves the inbound leaf siteId to its poolId internally on every request via the `getPoolId(siteId)` helper.

The SSE message envelope emitted by the bridge SHALL carry `{ poolId, topic, payload, timestamp }` and SHALL NOT include `siteId` or `nodeId` fields (a wire message cannot be attributed to one specific leaf when all leaves share the cert).

#### Scenario: Two sibling leaf sites share one upstream connection

- **GIVEN** root Broker R with provisioned cert and two leaf Brokers L1, L2 with `parentBrokerId = R.id`
- **WHEN** an SSE client opens `/sites/L1/stream` and another opens `/sites/L2/stream`
- **THEN** the bridge SHALL open exactly one `mqtt.connect()` to R's endpoint
- **AND** both SSE clients SHALL receive the same fanned-out messages from that single connection
- **AND** the bridge logs SHALL show one `[mqtt:pool=R.id]` connection line, not two

#### Scenario: Idle close fires only when all pool subscribers depart

- **GIVEN** a pool with active SSE subscribers on leaves L1 and L2
- **WHEN** the L1 subscriber disconnects but L2's stays
- **THEN** the bridge SHALL NOT close the shared MQTT connection
- **WHEN** the L2 subscriber then disconnects and 60 seconds elapse without any new subscriber on any descendant leaf
- **THEN** the bridge SHALL close the shared MQTT connection and clear the pool's cache entry

#### Scenario: Forked broker opens its own connection

- **GIVEN** a leaf Broker L that has been forked (parentBrokerId → null, identity snapshotted onto L itself), making L its own pool root
- **WHEN** an SSE client opens `/sites/L/stream` after the fork
- **THEN** the bridge SHALL open a new mqtt.connect() keyed by L.id as the new poolId (separate from the original root R's pool)
- **AND** the bridge SHALL include `requiresApply: true` in the fork procedure response so the UI prompts the admin to mint a fresh cert via Apply

#### Scenario: SSE envelope carries poolId not siteId

- **GIVEN** a pool with rootBrokerId = "broker_root_abc"
- **WHEN** the bridge receives an MQTT message on the shared connection
- **THEN** the SSE event payload SHALL be a JSON object with keys exactly `{ poolId: "broker_root_abc", topic, payload, timestamp }` (plus optional `parseError`)
- **AND** the payload SHALL NOT contain `siteId` or `nodeId` fields

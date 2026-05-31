# Incoming Device Catalog Delta

## ADDED Requirements

### Requirement: IncomingDevice Persistence Per Broker Pool

The system SHALL persist every distinct hardware id (hwid) observed on the wire of a broker pool that does not already correspond to a registered `Device.realUuid`. Persistence SHALL use a new `IncomingDevice` Prisma model uniquely indexed by `(rootBrokerId, hwid)` with status enum `{ NEW, LINKED, DISMISSED, PINNED }`.

The MQTT bridge SHALL upsert an IncomingDevice row on every NBIRTH, NDATA, and NDEATH message whose extracted hwid is not registered to any Device within the pool's descendant sites. Upserts SHALL be throttled to at most one DB write per (poolId, hwid) per 30 seconds. The stored `lastPayloadSnippet` SHALL be JSON-truncated to no more than 2 KB.

#### Scenario: First unknown hwid on the wire creates an IncomingDevice row

- **GIVEN** a broker pool with rootBrokerId R, no Device with `realUuid = '0123456789abcdef01234567'` exists in any descendant site
- **WHEN** the bridge receives a message on topic `modules/foo/NDATA/0123456789abcdef01234567`
- **THEN** the bridge SHALL create an IncomingDevice row with `rootBrokerId = R.id`, `hwid = '0123456789abcdef01234567'`, `status = 'NEW'`, `firstSeenAt = lastSeenAt = now()`

#### Scenario: Repeated wire messages within 30s window do not re-write

- **GIVEN** an existing IncomingDevice row with `lastSeenAt = T`
- **WHEN** another message for the same hwid arrives at `T + 10s`
- **THEN** the bridge SHALL NOT issue a DB write
- **WHEN** another message arrives at `T + 35s`
- **THEN** the bridge SHALL UPDATE the row's `lastSeenAt`, `lastTopic`, `lastPayloadSnippet`

#### Scenario: Already-registered hwid bypasses the catalog

- **GIVEN** an existing `Device` with `realUuid = '0123456789abcdef01234567'` in a site under pool R
- **WHEN** the bridge receives a message for that hwid
- **THEN** the bridge SHALL update `Device.lastSeenAt` (existing behavior) and SHALL NOT create or update any IncomingDevice row

### Requirement: Admin-Only IncomingDevice Linking Workflow

The system SHALL expose a tRPC `incomingDevice` router with admin-only procedures `list`, `link`, `register`, `dismiss`, `pin`, `sweep`, and `listLinkCandidates`. Non-admin callers SHALL be rejected with `TRPCError({ code: 'FORBIDDEN', message: '이 기능은 관리자 조직만 접근할 수 있습니다.' })`.

`link` SHALL attach an IncomingDevice hwid to a pre-existing Device row whose `registrationState = 'UNREGISTERED'` and `realUuid IS NULL` and whose `siteId` is a descendant of the IncomingDevice's pool. On success it SHALL set `Device.realUuid = incoming.hwid`, `Device.registrationState = 'REGISTERED'`, `IncomingDevice.status = 'LINKED'`, and `IncomingDevice.linkedDeviceId = Device.id` atomically in one transaction.

`register` SHALL create a new Device row with `realUuid = incoming.hwid`, target `siteId` (which SHALL be a descendant of the pool), `deviceTypeId`, and `name`, then mark the IncomingDevice as LINKED.

`dismiss` SHALL set `status = 'DISMISSED'`. `pin` SHALL set `status = 'PINNED'`.

`sweep(olderThanDays = 30)` SHALL delete rows WHERE `status IN ('NEW', 'DISMISSED')` AND `lastSeenAt < now - olderThanDays`. It SHALL NOT touch LINKED or PINNED rows.

#### Scenario: Linking to a Device in a different pool is rejected

- **GIVEN** IncomingDevice I with `rootBrokerId = R1`, and Device D with `siteId` whose pool resolves to R2 (R2 ≠ R1), `registrationState = 'UNREGISTERED'`
- **WHEN** an admin calls `incomingDevice.link({ incomingId: I.id, deviceId: D.id })`
- **THEN** the procedure SHALL throw `TRPCError({ code: 'BAD_REQUEST', message: '다른 브로커 풀의 디바이스에는 연결할 수 없습니다' })`
- **AND** no rows SHALL be modified

#### Scenario: Linking to an already-registered Device is rejected

- **GIVEN** Device D with `registrationState = 'REGISTERED'` or `realUuid IS NOT NULL`
- **WHEN** an admin calls `incomingDevice.link({ incomingId, deviceId: D.id })`
- **THEN** the procedure SHALL throw `TRPCError({ code: 'BAD_REQUEST', message: '이미 등록된 디바이스에는 연결할 수 없습니다' })`

#### Scenario: Register with a site outside the pool is rejected

- **GIVEN** IncomingDevice I with pool R, and a `siteId` whose pool ≠ R
- **WHEN** an admin calls `incomingDevice.register({ incomingId: I.id, siteId, deviceTypeId, name })`
- **THEN** the procedure SHALL throw `TRPCError({ code: 'BAD_REQUEST', message: '선택한 현장은 이 브로커 풀에 속하지 않습니다' })`

#### Scenario: Successful link is reflected in subsequent queries

- **GIVEN** a successful `link` call
- **WHEN** the admin calls `incomingDevice.list({ rootBrokerId, status: ['NEW'] })`
- **THEN** the linked hwid SHALL NOT appear in the result
- **WHEN** the admin calls `incomingDevice.list({ rootBrokerId, status: ['LINKED'] })`
- **THEN** the linked row SHALL appear with `linkedDeviceId` populated

#### Scenario: Sweep deletes idle non-pinned non-linked rows

- **GIVEN** IncomingDevice rows: A (status=NEW, lastSeenAt=40 days ago), B (status=PINNED, lastSeenAt=40 days ago), C (status=LINKED, lastSeenAt=40 days ago), D (status=DISMISSED, lastSeenAt=40 days ago), E (status=NEW, lastSeenAt=20 days ago)
- **WHEN** an admin calls `incomingDevice.sweep({ olderThanDays: 30 })`
- **THEN** rows A and D SHALL be deleted
- **AND** rows B, C, E SHALL remain

### Requirement: IncomingDevices Page Under Each Broker

The web app SHALL expose a page at `/orgs/[orgId]/projects/[projectId]/sites/[siteGroupId]/brokers/[brokerId]/incoming` that:

1. Resolves the requested brokerId to its poolId via `getPoolId`.
2. Renders a table from `incomingDevice.list(poolId)` showing hwid, status badge, firstSeenAt, lastSeenAt, lastTopic, expandable lastPayloadSnippet, and per-row actions.
3. Defaults to `status = 'NEW'` filter with a toggle to "전체 표시" (show all).
4. Subscribes to the bridge's SSE stream for the broker's siteId and invalidates the list query on `incoming-device-upserted` sidecar events.
5. Provides admin-only "Clean up old" (`삭제 정리`) button that calls `incomingDevice.sweep({ olderThanDays: 30 })` behind a confirm dialog.

The page title SHALL be `들어오는 디바이스`. The empty state SHALL display `아직 들어온 디바이스가 없습니다. 브로커 풀에서 디바이스 신호가 감지되면 여기에 표시됩니다.`. Status badges SHALL render Korean labels `신규` / `연결됨` / `무시됨` / `고정됨`. Action labels SHALL be `기존 디바이스에 연결` / `새 디바이스로 등록` / `무시` / `고정`.

#### Scenario: Sidebar broker entry shows incoming count badge

- **GIVEN** a broker B whose pool has 3 IncomingDevice rows with `status = 'NEW'`
- **WHEN** the brokers list page renders
- **THEN** B's row SHALL display a badge `들어오는: 3` linked to B's `/incoming` page

#### Scenario: Live arrival appears without page reload

- **GIVEN** the IncomingDevices page is open on broker B and the table is currently empty
- **WHEN** an unknown hwid emits a message on the pool's connection
- **THEN** within ≤2 seconds the table SHALL show the new row (via SSE sidecar invalidating the list query)

### Requirement: Link Candidate Discovery Scoped to Pool

The `incomingDevice.listLinkCandidates(rootBrokerId, siteId?, deviceTypeId?)` procedure SHALL return all Device rows matching:

- `registrationState = 'UNREGISTERED'` AND `realUuid IS NULL`
- `siteId` is a descendant of the pool root (computed by walking `Site.parentSiteId` from the pool root's siteGroup)
- optionally filtered by `siteId` equality
- optionally filtered by `deviceTypeId` equality

#### Scenario: Picker shows only unregistered devices in the pool

- **GIVEN** pool R with leaf sites S1, S2, and unregistered Devices D1 (in S1), D2 (in S2), and D3 in a site under a different pool R'
- **WHEN** an admin calls `incomingDevice.listLinkCandidates({ rootBrokerId: R.id })`
- **THEN** the result SHALL contain D1 and D2 but NOT D3

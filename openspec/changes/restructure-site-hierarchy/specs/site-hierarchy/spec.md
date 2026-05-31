# site-hierarchy Specification (Delta)

## ADDED Requirements

### Requirement: Site (현장) is the operational sub-project unit owned by a Project

The system SHALL represent each operational deployment area within a `Project` (e.g. "행복아파트 A단지 1동") as a `Site` row (Prisma model `Site`; physical table `SiteGroup`). A Site MUST own the pipeline canvas, the broker tenants, the device roster, the gateway roster, the floor plans, and the 현장-level dashboard.

#### Scenario: Creating a Site under a Project

- **GIVEN** an authenticated user with `OWNER` or `ADMIN` role in Org `org-1`
- **AND** Project `proj-1` belonging to `org-1`
- **WHEN** the user calls `trpc.site.create({ projectId: 'proj-1', name: 'A단지 1동' })`
- **THEN** a new `Site` row is created with `projectId='proj-1'`, `name='A단지 1동'`
- **AND** the response contains `{ id: <cuid>, projectId, name, createdAt, updatedAt }`

#### Scenario: A Site can host multiple Broker tenants (multi-broker)

- **GIVEN** a Site `site-1`
- **WHEN** the Apply pipeline plans a canvas containing two broker nodes (e.g. one MQTT, one MQTT-over-WebSocket)
- **THEN** two `Broker` rows are created with `siteId='site-1'`, each carrying its own `brokerKind`, `mqttCert`, `mqttKey`, `controlaiTenantId`, `controlaiSiteId`
- **AND** queries against `site.brokers` return both rows

### Requirement: Broker carries the wire/tenant/cert state for one MQTT broker tenant

The `Broker` Prisma model (physical table `Site`) SHALL carry broker-kind, ingest config, retention, daemon tenant IDs, MQTT certificates, driver registry id, and driver-specific config. Each Broker MUST be a child of exactly one Site (현장).

#### Scenario: Reading broker certs for the MQTT bridge

- **GIVEN** a `Broker` row `broker-1` with `mqttCert` and `mqttKey` populated
- **WHEN** `apps/mqtt-bridge` resolves the broker driver for `broker-1`
- **THEN** `prisma.broker.findUnique({ where: { id: 'broker-1' } })` returns the row with both certs
- **AND** the underlying SQL reads the `"mqttCert"` and `"mqttKey"` columns of the physical `Site` table (column names unchanged)

### Requirement: Device belongs to a Site and routes through a Broker

Each `Device` row SHALL carry two foreign keys after this change:
- `siteId` (Prisma name) MUST reference `Site.id` (physical column `"siteGroupId"`). This is the "현장 membership" FK and MUST be non-null.
- `brokerId` (Prisma name) MUST reference `Broker.id` when set (physical column `"siteId"`). This is the "broker routing" FK and MAY be null until Apply binds the device to a broker tenant.

#### Scenario: A device is created bound to a Site but unbound from any Broker

- **GIVEN** a Site `site-1`
- **WHEN** `trpc.device.create({ siteGroupId: 'site-1', canvasNodeId: 'node-a', deviceTypeId: 'sensor.temp.v1' })` is called (browser uses legacy field name `siteGroupId`)
- **THEN** a `Device` row is created with `siteId='site-1'`, `brokerId=null`
- **AND** the row's underlying SQL has `"siteGroupId"='site-1'` and `"siteId"=NULL`

#### Scenario: Apply pipeline binds a device to a broker

- **GIVEN** a Device with `siteId='site-1'`, `brokerId=NULL`
- **WHEN** the Apply executor commits a plan that includes `bindDeviceSite` for that device, targeting Broker `broker-1`
- **THEN** the Device row is updated to `brokerId='broker-1'` (physical column `"siteId"` becomes `'broker-1'`)
- **AND** `siteId` (현장 membership) is unchanged

### Requirement: A FloorPlan is a visual surface owned by a Site

The system SHALL represent each drawn surface (도면 or 단면) as a `FloorPlan` row owned by exactly one Site. Multiple FloorPlans MAY exist per Site, and only devices belonging to the same Site MUST be placeable on a given FloorPlan.

#### Scenario: Creating a floor plan

- **WHEN** `trpc.floorPlan.create({ siteId: 'site-1', name: '1층 평면도', kind: 'PLAN', imageUrl: 'https://...', imageWidth: 2048, imageHeight: 1536 })` is called
- **THEN** a `FloorPlan` row is created with those values, `realWorldUnit='PX'`, `realWorldScale=null`
- **AND** the row participates in `site.floorPlans` queries for `site-1`

#### Scenario: Cascade on Site delete

- **GIVEN** Site `site-1` has two FloorPlans `fp-1`, `fp-2`
- **WHEN** Site `site-1` is deleted
- **THEN** both `fp-1` and `fp-2` are deleted via `ON DELETE CASCADE`
- **AND** any `DevicePlacement` rows referencing those FloorPlans are also deleted

### Requirement: A DevicePlacement positions one Device on one FloorPlan; a Device may be placed on multiple FloorPlans

`DevicePlacement` SHALL be the M:N join between `FloorPlan` and `Device`, carrying `x`, `y`, `rotation`, `layer`. The system MUST enforce uniqueness per `(floorPlanId, deviceKey)` so that each device has at most one placement per floor plan.

#### Scenario: Same device placed on a floor plan and a cross-section

- **GIVEN** Device `dev-1` belongs to Site `site-1`
- **AND** FloorPlans `fp-plan` (kind `PLAN`) and `fp-section` (kind `SECTION`) both belong to `site-1`
- **WHEN** `trpc.devicePlacement.upsert({ floorPlanId: 'fp-plan', deviceKey: 'dev-1', x: 120, y: 340 })` is called
- **AND** `trpc.devicePlacement.upsert({ floorPlanId: 'fp-section', deviceKey: 'dev-1', x: 50, y: 200 })` is called
- **THEN** both placements exist independently
- **AND** `trpc.devicePlacement.listByDevice({ deviceKey: 'dev-1' })` returns both placements

#### Scenario: Upsert idempotency on (floorPlanId, deviceKey)

- **GIVEN** a placement of `dev-1` on `fp-plan` at `(x=120, y=340)`
- **WHEN** `trpc.devicePlacement.upsert({ floorPlanId: 'fp-plan', deviceKey: 'dev-1', x: 200, y: 400 })` is called
- **THEN** the existing row is updated to `(x=200, y=400)`, NOT a second row inserted
- **AND** the `@@unique([floorPlanId, deviceKey])` constraint is preserved

#### Scenario: A device cannot be placed on a floor plan that belongs to a different Site

- **GIVEN** Device `dev-1` has `siteId='site-1'`
- **AND** FloorPlan `fp-other` has `siteId='site-2'`
- **WHEN** `trpc.devicePlacement.upsert({ floorPlanId: 'fp-other', deviceKey: 'dev-1', x: 0, y: 0 })` is called
- **THEN** the request is rejected with a tRPC `BAD_REQUEST` error containing message `"device site mismatch"`

### Requirement: A Project may have one ProjectDashboard

The system SHALL allow each `Project` to have at most one `ProjectDashboard` row (enforced by a unique constraint on `projectId`). The ProjectDashboard MUST be independent of per-Site `Dashboard` rows and SHALL provide the project-wide 관제 view referenced in scenario step 10.

#### Scenario: Get-then-upsert round trip

- **GIVEN** Project `proj-1` with no ProjectDashboard
- **WHEN** `trpc.projectDashboard.get({ projectId: 'proj-1' })` is called
- **THEN** the response is `null`
- **WHEN** `trpc.projectDashboard.upsert({ projectId: 'proj-1', layout: [{...}] })` is called
- **THEN** a `ProjectDashboard` row is created with the given layout
- **AND** a subsequent `get` returns the row

#### Scenario: Uniqueness per project

- **GIVEN** Project `proj-1` has a ProjectDashboard
- **WHEN** `trpc.projectDashboard.upsert({ projectId: 'proj-1', layout: [...new layout] })` is called
- **THEN** the existing row's `layout` is replaced (NOT a second row inserted)
- **AND** the `@@unique projectId` constraint is preserved

### Requirement: Wire-level identifiers, URLs, and JWT payloads are preserved across the rename

The browser- and firmware-facing surface MUST continue to use the legacy `siteGroup` token in URLs, JWT payload fields, and the SSE event JSON shape, even though the underlying Prisma model is renamed.

#### Scenario: Legacy SSE endpoint URL still works

- **GIVEN** Site `sg1` (physical table `SiteGroup`, id `sg1`)
- **AND** a valid JWT minted by `trpc.stream.siteGroupToken({ orgId, siteGroupId: 'sg1' })`
- **WHEN** a browser opens `EventSource('/sitegroups/sg1/inbound?token=<jwt>')` against `apps/simulator`
- **THEN** the SSE stream connects and delivers `SiteGroupInboundEvent` frames
- **AND** each frame contains `siteGroupId: 'sg1'` (field name preserved)

#### Scenario: New canonical SSE endpoint URL also works

- **GIVEN** the same setup as above
- **WHEN** a browser opens `EventSource('/sites/sg1/inbound?token=<jwt>')` instead
- **THEN** the SSE stream behaves identically — same handler, same JSON payload shape, same `siteGroupId` field

#### Scenario: Legacy tRPC procedure `siteGroup.list` still works

- **WHEN** browser code calls `trpc.siteGroup.list({ orgId, projectId })`
- **THEN** the call resolves via the `siteGroup` alias to the `site` router's `list` handler
- **AND** returns the same shape as `trpc.site.list(...)`

#### Scenario: MQTT topic format and gateway certs unchanged

- **GIVEN** a Gateway row with `groupId='abc-12'`, `clientId='gw-5b8a33a3'`, and TLS certs
- **WHEN** the simulator listener subscribes
- **THEN** the subscription topic is `modules/abc-12/+/+` (exactly the format documented in `docs/device-signal-discovery.md`)
- **AND** the MQTT client uses `clientId='gw-5b8a33a3-listen'`
- **AND** the TLS handshake uses the same decrypted `rootCaPemEnc`, `clientCertPemEnc`, `clientKeyPemEnc` PEMs as before the rename

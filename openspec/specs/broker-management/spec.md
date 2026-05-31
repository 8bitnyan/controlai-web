# broker-management Specification

## Purpose
TBD - created by archiving change add-recursive-hierarchy-default-broker. Update Purpose after archive.
## Requirements
### Requirement: Bounded Recursive Broker Hierarchy

The `Broker` model SHALL support a self-referencing parent relationship via `parentBrokerId`. The tree SHALL be bounded to a maximum depth of 2 (one root and direct leaves only). Insert and update operations that would exceed this depth or create cycles SHALL be rejected.

#### Scenario: Root broker creation
- **WHEN** a Broker is inserted with `parentBrokerId = null`
- **THEN** the insertion SHALL succeed and the row SHALL be considered the root of its chain

#### Scenario: Leaf broker creation
- **GIVEN** an existing root Broker
- **WHEN** a Broker is inserted with `parentBrokerId` referencing the root
- **THEN** the insertion SHALL succeed and the row SHALL be a leaf

#### Scenario: Depth-3 attempt rejected
- **GIVEN** a leaf Broker (parent = root)
- **WHEN** a Broker insert sets `parentBrokerId` to the leaf
- **THEN** the database SHALL reject with `계층 깊이 제한을 초과했습니다 (Broker max 2)`

#### Scenario: Cycle insertion rejected
- **GIVEN** a leaf Broker A whose parent is root B
- **WHEN** an update sets `B.parentBrokerId = A.id`
- **THEN** the database SHALL reject with `순환 참조는 허용되지 않습니다`

### Requirement: Broker Identity Inherited From Root

For leaf Brokers (`parentBrokerId IS NOT NULL`), the identity fields `mqttCert`, `mqttKey`, `tlsServername`, `controlaiTenantId`, `controlaiSiteId`, and the endpoint URL derived from `ControlaiInstance` SHALL be resolved by walking to the root Broker. Leaf rows SHALL NOT carry their own identity values; updates targeting identity fields on leaves SHALL be rejected.

#### Scenario: Read of leaf broker returns root identity
- **GIVEN** root Broker R with `mqttCert = 'rootCert'` and leaf Broker L with `parentBrokerId = R.id`
- **WHEN** a caller reads L via `trpc.broker.list` or `trpc.broker.get`
- **THEN** the response's `mqttCert` SHALL equal `'rootCert'` AND L's own row column SHALL be NULL

#### Scenario: Identity update on leaf rejected
- **GIVEN** a leaf Broker
- **WHEN** an update attempts to set `mqttCert` directly on the leaf
- **THEN** the tRPC procedure SHALL throw `TRPCError({ code: 'BAD_REQUEST', message: '리프 브로커의 ID 필드는 시스템 루트에서 상속됩니다' })`

### Requirement: Broker Meta-Fields Overridable Per-Row

Leaf Brokers SHALL be free to override `brokerKind`, `ingestDirection`, `throughputTier`, `retentionPeriod`, and `name` independently of their root. Reads SHALL return the leaf's own values for these fields (not the root's).

#### Scenario: Leaf meta-fields differ from root
- **GIVEN** root with `brokerKind = MOSQUITTO` and leaf with `brokerKind = EMQX`
- **WHEN** the leaf is read
- **THEN** the response's `brokerKind` SHALL equal `EMQX`

### Requirement: System Root Broker Singleton

Exactly one Broker row SHALL have `isSystemRoot = true` across the entire database. Enforced via partial unique index. The system root Broker SHALL be owned by the Organization marked `isSystemAdmin = true`.

#### Scenario: Second isSystemRoot insert rejected
- **GIVEN** Broker R has `isSystemRoot = true`
- **WHEN** another Broker row is inserted with `isSystemRoot = true`
- **THEN** the database SHALL reject with a unique constraint violation

### Requirement: Auto-Created Default Broker on Root Site Creation

When `trpc.site.create` is invoked with `parentSiteId = null` (or unset), the system SHALL insert one leaf Broker row in the same transaction with: `parentBrokerId = <system root broker id>`, `isDefault = true`, `name = "기본 브로커"`, identity fields NULL, and meta-fields cloned from the root. When `parentSiteId` is provided (sub-site), NO broker SHALL be auto-created.

#### Scenario: Root site creation auto-creates leaf broker
- **GIVEN** a system root Broker exists
- **WHEN** `trpc.site.create({ projectId, name: '서울 본사', orgId })` is invoked
- **THEN** the database SHALL contain a new Broker with the new Site's id as `siteGroupId`, `parentBrokerId = root.id`, `isDefault = true`, `name = '기본 브로커'`, and identity fields NULL

#### Scenario: Sub-site creation does NOT auto-create broker
- **WHEN** `trpc.site.create({ projectId, name: '3층', parentSiteId: '...' })` is invoked
- **THEN** no new Broker row SHALL be created for the sub-site

#### Scenario: Transaction rollback if broker insert fails
- **WHEN** the broker insert step throws
- **THEN** the Site insert SHALL be rolled back AND the procedure SHALL return an error

### Requirement: Default Broker Editable, Forkable, Not Deletable If Root

The auto-created `isDefault` leaf broker SHALL be fully editable on meta-fields and freely deletable by the user. The `isSystemRoot` Broker SHALL NOT be deletable. Reasonable UI affordances SHALL be hidden for root deletion attempts; tRPC `broker.delete` SHALL reject root deletions with `TRPCError({ code: 'FORBIDDEN' })`.

#### Scenario: User deletes default leaf broker
- **GIVEN** a leaf Broker with `isDefault = true`
- **WHEN** the user invokes `trpc.broker.delete`
- **THEN** the row SHALL be deleted and the system SHALL NOT auto-recreate it

#### Scenario: User attempts to delete root broker
- **GIVEN** a Broker with `isSystemRoot = true`
- **WHEN** any user invokes `trpc.broker.delete` targeting it
- **THEN** the procedure SHALL throw `TRPCError({ code: 'FORBIDDEN' })`

### Requirement: Broker Fork Action

`trpc.broker.fork` SHALL accept a leaf Broker id, snapshot the effective identity from the chain onto the leaf row, set `parentBrokerId = null`, and commit in one transaction. Reject if the target is already root.

#### Scenario: Leaf forked into standalone broker
- **GIVEN** root R with identity I and leaf L with `parentBrokerId = R.id`
- **WHEN** `trpc.broker.fork({ brokerId: L.id })` is invoked
- **THEN** L SHALL have `parentBrokerId = null` AND L's identity columns SHALL match I

#### Scenario: Fork of root rejected
- **GIVEN** Broker R with `isSystemRoot = true`
- **WHEN** `trpc.broker.fork({ brokerId: R.id })` is invoked
- **THEN** the procedure SHALL throw `TRPCError({ code: 'BAD_REQUEST' })`

### Requirement: Broker Form Template Prefill in Create Mode

When `broker-form` is rendered in create mode, it SHALL pre-fill `brokerKind`, `ingestDirection`, `throughputTier`, `retentionPeriod` from `trpc.systemDefaults.get`. In edit mode on a leaf, identity fields SHALL be rendered read-only with a note "시스템 루트에서 상속" and a "포크하여 ID 편집" action. In edit mode on a root, all fields SHALL be editable.

#### Scenario: Create-mode form inherits template
- **GIVEN** template has `brokerKind = EMQX`
- **WHEN** user opens the `+ 새 브로커` modal
- **THEN** the form's `brokerKind` select SHALL pre-select `EMQX`

#### Scenario: Edit-mode form on leaf hides identity
- **GIVEN** a leaf Broker
- **WHEN** user opens the edit form
- **THEN** identity fields SHALL be read-only AND the form SHALL display "시스템 루트에서 상속" AND a "포크하여 ID 편집" button

### Requirement: Broker Badge Rendering

The Brokers tab SHALL render a `"기본"` badge next to rows where `isDefault === true`, a `"시스템 루트"` badge next to rows where `isSystemRoot === true`, and a parent chip `"← 부모: {parentName}"` next to rows with `parentBrokerId !== null`.

#### Scenario: Badge rendering combinations
- **GIVEN** broker rows: A (default leaf), B (system root), C (custom standalone), D (custom leaf)
- **WHEN** the Brokers tab renders
- **THEN** A SHALL show "기본" + parent chip, B SHALL show "시스템 루트", C SHALL show no badges, D SHALL show the parent chip only

### Requirement: MQTT Bridge Resolves Identity Through Chain

`apps/mqtt-bridge/src/broker-registry.ts` `getBrokerConfig(brokerId)` SHALL resolve identity via `resolveBrokerChain` before constructing the MQTT URL and reading the CA cert. Leaf brokers SHALL connect using the root's `mqttCert`, `controlaiTenantId`, and endpoint.

#### Scenario: Leaf broker MQTT connection uses root identity
- **GIVEN** root R with endpoint `mqtts://root.example` and leaf L
- **WHEN** the bridge calls `getBrokerConfig(L.id)`
- **THEN** the returned config's MQTT URL SHALL be `mqtts://root.example/<tenant>/<site>` derived from R's identity

### Requirement: Default `parentBrokerId` for non-admin org brokers
The `broker.create` procedure SHALL default `parentBrokerId` to the System Root Broker's id when the caller's organization has `isSystemAdmin: false` AND the input does not explicitly set `parentBrokerId`. Admin-org brokers retain the existing behavior (default `null`).

#### Scenario: Non-admin org broker without explicit parent inherits system root
- **WHEN** a user in a non-admin org calls `broker.create({ siteId, name: 'My Broker' })` (no `parentBrokerId` key)
- **THEN** the procedure looks up the system root broker via `prisma.broker.findFirst({ where: { isSystemRoot: true } })` and sets the new broker's `parentBrokerId` to that id
- **AND** `getPoolId(<newBrokerId>, prisma)` returns the system root broker's id (the new broker shares admin's MQTT pool via the existing resolver)

#### Scenario: Non-admin org broker with explicit parent honored
- **WHEN** a user in a non-admin org calls `broker.create({ siteId, name: 'My Broker', parentBrokerId: <some other broker id> })`
- **THEN** the procedure uses the explicit parent and does NOT override

#### Scenario: Admin org broker without explicit parent stays root
- **WHEN** a user in the admin org calls `broker.create({ siteId, name: 'Admin Side Broker' })` (no `parentBrokerId`)
- **THEN** the procedure does NOT auto-link to the system root broker; `parentBrokerId` remains `null` (preserving existing behavior — admin can structure their own hierarchy without auto-parenting)

#### Scenario: Non-admin org with no system root broker configured
- **WHEN** a non-admin org calls `broker.create` with no `parentBrokerId` AND no broker with `isSystemRoot: true` exists
- **THEN** the procedure throws `TRPCError({ code: 'PRECONDITION_FAILED', message: 'Admin daemon not configured. Set DEFAULT_DAEMON_BASE_URL and DEFAULT_DAEMON_BEARER_TOKEN environment variables and restart the server.' })` (matching the resolver-fail copy)

### Requirement: Org-isolation guards on broker list/get/update/delete unchanged
The existing org-isolation checks on `broker.list`, `broker.get`, `broker.update`, `broker.delete`, `broker.fork`, `broker.unbind` SHALL continue to reject access when `siteGroup.project.orgId !== ctx.orgId`. Non-admin orgs SHALL NOT be able to directly list or mutate admin-org broker rows even though their own brokers reference admin's broker as parent.

#### Scenario: Non-admin cannot list admin's brokers
- **WHEN** a non-admin org user calls `broker.list({ siteGroupId: <admin's siteGroup id> })`
- **THEN** the procedure throws `FORBIDDEN` (existing behavior preserved)

#### Scenario: Non-admin can resolve identity from admin's broker
- **WHEN** a non-admin org's broker has `parentBrokerId` pointing at admin's system root broker, and the bridge calls `resolveBrokerChain(<non-admin broker id>, prisma)`
- **THEN** the chain walk succeeds (org-blind by design — see `add-broker-pool-shared-connection` design Decision 1) and returns admin's mqttCert / mqttKey / endpoint
- **AND** `identitySourceBrokerId` equals admin's system root broker id


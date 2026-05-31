## ADDED Requirements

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

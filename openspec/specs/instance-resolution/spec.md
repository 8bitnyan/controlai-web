# instance-resolution Specification

## Purpose
TBD - created by archiving change add-env-driven-admin-and-simple-org-onboarding. Update Purpose after archive.
## Requirements
### Requirement: `resolveInstanceForOrg` fallback resolver
The system SHALL provide a helper `resolveInstanceForOrg(orgId, prisma): Promise<ControlaiInstance | null>` that returns the org's own non-legacy ControlaiInstance if present, otherwise the admin org's non-legacy instance, otherwise null. Daemon-touching tRPC procedures SHALL use this helper instead of dereferencing nested Prisma includes.

#### Scenario: Org with own instance
- **WHEN** `resolveInstanceForOrg(orgA, prisma)` is called and orgA has at least one ControlaiInstance with `legacy: false`
- **THEN** the helper returns orgA's oldest non-legacy instance (ordered by `createdAt asc`)

#### Scenario: Org without own instance falls back to admin
- **WHEN** orgA has no ControlaiInstance rows AND an org with `isSystemAdmin: true` exists with at least one non-legacy instance
- **THEN** the helper returns the admin org's oldest non-legacy instance

#### Scenario: No admin org configured
- **WHEN** orgA has no instance AND no org has `isSystemAdmin: true`
- **THEN** the helper returns `null`

#### Scenario: Admin org without instance
- **WHEN** orgA has no instance AND the admin org exists but has no `ControlaiInstance` rows
- **THEN** the helper returns `null`

### Requirement: Daemon-touching procedures use resolver and surface explicit error
Apply pipeline procedures (`apply.preview`, `apply.commit`) and gateway provisioning procedures (`gateway.detectBrokerEndpoint`, `gateway.issueFromDaemon`, `gateway.getProvisioningPayload`) SHALL resolve the operating ControlaiInstance via `resolveInstanceForOrg(ctx.orgId, prisma)` instead of reading `project.instance` or `site.site.project.instance` directly.

#### Scenario: Non-admin org's apply uses admin's daemon
- **WHEN** a non-admin org with no own instance calls `apply.preview`
- **THEN** the procedure calls `resolveInstanceForOrg(ctx.orgId, prisma)`, receives the admin org's instance, and uses its `baseURL` + decrypted bearer token for the daemon call

#### Scenario: No admin daemon configured throws PRECONDITION_FAILED
- **WHEN** `resolveInstanceForOrg` returns `null` for any daemon-touching procedure call
- **THEN** the procedure throws `TRPCError({ code: 'PRECONDITION_FAILED', message: 'Admin daemon not configured. Set DEFAULT_DAEMON_BASE_URL and DEFAULT_DAEMON_BEARER_TOKEN environment variables and restart the server.' })`

### Requirement: Cross-org instance reference allowed via `Project.instanceId`
The system SHALL allow a `Project.instanceId` to reference a `ControlaiInstance` belonging to a different organization, BUT ONLY when that instance's org has `isSystemAdmin: true`. The `project.create` and `project.update` procedures SHALL enforce this rule.

#### Scenario: Non-admin org creates Project pointing at admin's instance
- **WHEN** a non-admin org calls `project.create({ instanceId: <admin's instance id> })`
- **THEN** the procedure accepts the input (no `FORBIDDEN`), creates the Project with `instanceId` pointing at admin's instance row

#### Scenario: Cross-org reference to non-admin instance rejected
- **WHEN** a user in orgA calls `project.create({ instanceId: <instance id belonging to non-admin orgB> })`
- **THEN** the procedure throws `TRPCError({ code: 'FORBIDDEN', message: 'Instance does not belong to this organization' })`

#### Scenario: Default `Project.instanceId` for non-admin caller
- **WHEN** a non-admin org caller invokes `project.create` without specifying `instanceId` and they have no own instance
- **THEN** the procedure resolves the admin org's instance via `resolveInstanceForOrg` and stores its id as `Project.instanceId`
- **AND** when no admin instance is configured the procedure throws `PRECONDITION_FAILED` with the same copy as the daemon-touching procedures


# organization-admin Specification

## Purpose
TBD - created by archiving change add-recursive-hierarchy-default-broker. Update Purpose after archive.
## Requirements
### Requirement: Single System-Admin Organization Flag

The system SHALL identify exactly one Organization as the system administrator via the `isSystemAdmin` boolean column. At most one Organization row MAY have `isSystemAdmin = true` at any time, enforced via partial unique index. On every authenticated request, if no Organization has the flag set, the system SHALL promote the oldest Organization (by `createdAt` ascending) to `isSystemAdmin = true`. Promotion SHALL be idempotent.

#### Scenario: Bootstrap promotes oldest org when no admin exists
- **GIVEN** three Organization rows with distinct `createdAt` timestamps and zero have `isSystemAdmin = true`
- **WHEN** `bootstrapSystemAdminOrg()` runs
- **THEN** the Organization with the lowest `createdAt` SHALL have `isSystemAdmin = true`

#### Scenario: Bootstrap is no-op when admin exists
- **GIVEN** one Organization has `isSystemAdmin = true`
- **WHEN** `bootstrapSystemAdminOrg()` runs again
- **THEN** no Organization rows SHALL be modified

#### Scenario: Second admin insert rejected
- **GIVEN** Organization X has `isSystemAdmin = true`
- **WHEN** Organization Y attempts to set `isSystemAdmin = true`
- **THEN** the database SHALL reject with a unique constraint violation

### Requirement: System Root Broker Bootstrap and Adoption

On every authenticated request, if no Broker has `isSystemRoot = true`, the system SHALL call `bootstrapSystemRootBroker(adminOrgId)`. The bootstrap SHALL prefer to **adopt** an existing Broker for the admin org (the one with the most Devices attached, or the oldest if tied) by flipping `isSystemRoot = true` on its row. If the admin org has no existing brokers, the bootstrap SHALL create a placeholder Project + Site + Broker chain under the admin org with `isSystemRoot = true` and meta-defaults `MOSQUITTO/BI/MID/D1`, identity fields NULL.

#### Scenario: Adopt deployed broker as system root
- **GIVEN** the admin org has one existing Broker with 50 attached Devices
- **WHEN** `bootstrapSystemRootBroker` runs
- **THEN** that Broker SHALL have `isSystemRoot = true`

#### Scenario: Create placeholder when admin org has no brokers
- **GIVEN** the admin org has zero Brokers
- **WHEN** `bootstrapSystemRootBroker` runs
- **THEN** a new Project + Site + Broker chain SHALL exist under the admin org with the Broker carrying `isSystemRoot = true` and meta-defaults set

### Requirement: Admin-Only `systemDefaults.update`

The `trpc.systemDefaults.update` procedure SHALL accept inputs for the four meta-fields and update the `isSystemRoot` Broker row's meta-fields only. The procedure SHALL reject the request with `TRPCError({ code: 'FORBIDDEN' })` when the caller's active Organization does not have `isSystemAdmin = true`. Identity fields SHALL never be touched by this procedure.

#### Scenario: Non-admin user attempts update
- **GIVEN** a user under an Organization with `isSystemAdmin = false`
- **WHEN** the user invokes `trpc.systemDefaults.update(...)`
- **THEN** the procedure SHALL throw `TRPCError({ code: 'FORBIDDEN' })`

#### Scenario: Admin user updates template meta-fields
- **GIVEN** an admin-org user
- **WHEN** the user invokes `trpc.systemDefaults.update({ brokerKind: 'EMQX', ingestDirection: 'UNI', throughputTier: 'HIGH', retentionPeriod: 'D7' })`
- **THEN** the `isSystemRoot` Broker row SHALL have those new meta-field values AND its identity columns SHALL be unchanged

### Requirement: Public Read of System Defaults

`trpc.systemDefaults.get` SHALL be readable by any authenticated user. If the `isSystemRoot` Broker exists, the procedure SHALL return its meta-fields. If no root exists yet, the procedure SHALL return hardcoded fallback constants `MOSQUITTO / BI / MID / D1`.

#### Scenario: Any user reads template
- **GIVEN** a user under any Organization
- **WHEN** the user invokes `trpc.systemDefaults.get()`
- **THEN** the procedure SHALL return meta-fields (or constant fallbacks) without throwing

### Requirement: System-Defaults Admin Page

The route `/orgs/[orgId]/settings/system-defaults` SHALL render a form for editing the system root Broker's meta-fields ONLY when the Organization at `[orgId]` has `isSystemAdmin = true`. For other Organizations, the page SHALL render `"이 기능은 관리자 조직만 접근할 수 있습니다."` and no form fields. Admin gating SHALL be enforced server-side in `page.tsx`. The page SHALL also display the root Broker's identity values (endpoint, controlaiTenantId, cert thumbprint) as read-only and provide a `"사보이드 데몬에 재프로비저닝"` action that delegates to the existing Apply pipeline.

#### Scenario: Admin org loads page
- **GIVEN** an Organization with `isSystemAdmin = true`
- **WHEN** a user navigates to `/orgs/${orgId}/settings/system-defaults`
- **THEN** the page SHALL render an editable form for the 4 meta-fields AND a read-only identity panel

#### Scenario: Non-admin org loads page
- **GIVEN** an Organization with `isSystemAdmin = false`
- **WHEN** a user navigates to the same route
- **THEN** the page SHALL render the forbidden message AND NO form fields

### Requirement: System-Defaults Sidebar Item Visibility

The org-level sidebar SHALL render a navigation entry labeled `"시스템 기본값"` linking to `/orgs/[orgId]/settings/system-defaults` if and only if the current Organization has `isSystemAdmin = true`. The entry SHALL appear immediately below the existing `"Settings"` item.

#### Scenario: Admin org sees sidebar item
- **GIVEN** the current Organization has `isSystemAdmin = true` AND the user is NOT inside a project route
- **WHEN** the app shell renders
- **THEN** the sidebar SHALL contain a `"시스템 기본값"` link with `ShieldCheck` icon

#### Scenario: Non-admin org does not see sidebar item
- **GIVEN** the current Organization has `isSystemAdmin = false`
- **WHEN** the app shell renders
- **THEN** the sidebar SHALL NOT contain the `"시스템 기본값"` link


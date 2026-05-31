# setup-and-onboarding Specification

## Purpose
TBD - created by archiving change add-env-driven-admin-and-simple-org-onboarding. Update Purpose after archive.
## Requirements
### Requirement: Env-driven admin bootstrap
The system SHALL provide an idempotent `bootstrapAdmin(prisma)` helper that provisions a deterministic admin User, Organization (`isSystemAdmin: true`), credential Account, optional ControlaiInstance, and System Root Broker from environment variables — with a documented dev fallback.

#### Scenario: Production with all env vars set
- **WHEN** the server starts (via `apps/web/instrumentation.ts`) in `NODE_ENV=production` with `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME`, `ADMIN_ORG_SLUG`, `ADMIN_ORG_NAME`, `DEFAULT_DAEMON_BASE_URL`, and `DEFAULT_DAEMON_BEARER_TOKEN` all set
- **THEN** `bootstrapAdmin` creates the admin User (email = `ADMIN_EMAIL`, name = `ADMIN_NAME`, `emailVerified: true`), a credential Account with scrypt-hashed password, an Organization (slug = `ADMIN_ORG_SLUG`, `isSystemAdmin: true`), an OWNER membership, a `ControlaiInstance` row in that org with encrypted bearer token, and the System Root Broker via `bootstrapSystemRootBroker`
- **AND** writes one `AuditLog` row per genuine create (`admin.bootstrap.*`)
- **AND** logs `[bootstrapAdmin] { user: true, org: true, account: true, instance: true, rootBroker: true }`

#### Scenario: Production missing admin env vars
- **WHEN** the server starts in `NODE_ENV=production` with `ADMIN_EMAIL` unset
- **THEN** the bootstrap throws an Error with message `'ADMIN_* env vars required in production'` before the HTTP server begins accepting connections

#### Scenario: Dev fallback when no env vars
- **WHEN** the bootstrap runs in `NODE_ENV !== 'production'` with no `ADMIN_*` env vars set
- **THEN** it uses the fixed dev defaults `admin@localhost.dev` / `devpassword` / `Dev Admin` / `dev-org` / `Dev Org` to provision the admin user and org
- **AND** if `DEFAULT_DAEMON_BASE_URL` and `DEFAULT_DAEMON_BEARER_TOKEN` are also unset, the admin org is created WITHOUT a `ControlaiInstance` row (logged as `instance: false` in the bootstrapped flags)

#### Scenario: Partial env vars rejected
- **WHEN** the bootstrap runs with `ADMIN_EMAIL` set but `ADMIN_PASSWORD` (or any of the other admin vars) missing
- **THEN** it throws `BootstrapEnvPartialError` listing the missing keys

#### Scenario: Idempotent re-run leaves password untouched
- **WHEN** `bootstrapAdmin` runs a second time after a successful initial bootstrap, with `ADMIN_PASSWORD` changed in env
- **THEN** the User row's name + emailVerified are re-upserted, but the credential Account row's `password` field is NOT updated (rotation is out-of-scope)
- **AND** no new `AuditLog` rows are written
- **AND** the returned `bootstrapped` object has all flags `false`

#### Scenario: Instance skip when baseURL unchanged
- **WHEN** `bootstrapAdmin` re-runs and a `ControlaiInstance` already exists in the admin org with the same `baseURL` as `DEFAULT_DAEMON_BASE_URL`
- **THEN** no new instance row is created and the bearer token is NOT re-encrypted

### Requirement: Bootstrap entry points
The system SHALL invoke `bootstrapAdmin` from two entry points sharing the same helper implementation: the Next.js instrumentation hook (`apps/web/instrumentation.ts`) and the database seed script (`pnpm --filter @controlai-web/db db:seed`).

#### Scenario: Server boot triggers bootstrap once
- **WHEN** the Next.js server starts in `nodejs` runtime
- **THEN** `instrumentation.ts` calls `await bootstrapAdmin(prisma)` exactly once per process lifetime, before the first HTTP request is served
- **AND** errors thrown by `bootstrapAdmin` are caught, logged with prefix `[bootstrapAdmin] failed:`, and do NOT crash the server

#### Scenario: `pnpm db:seed` delegates to helper
- **WHEN** an operator runs `pnpm --filter @controlai-web/db db:seed`
- **THEN** the seed script calls `bootstrapAdmin(prisma)` (not its own inline upserts) and prints a human-readable summary including the admin email + dev fallback password when env vars are unset
- **AND** when env vars ARE set, the script prints the admin email but NOT the password (no env-driven secrets printed)

### Requirement: Single-field non-admin org onboarding
The system SHALL replace the existing 3-step `/setup` wizard with a single-field "Name your organisation" form for any signed-in user with zero organization memberships.

#### Scenario: First sign-in lands on simplified form
- **WHEN** a user without org memberships signs in
- **THEN** they are redirected to `/setup`
- **AND** the `/setup` page renders a single `name` text input, an auto-derived slug preview, and a submit button
- **AND** no instance / daemon / step-2 / step-3 UI is shown

#### Scenario: Form submission creates org and redirects
- **WHEN** the user fills `name = "Acme"` and submits
- **THEN** the client calls `trpc.org.create({ name: 'Acme', slug: 'acme' })`
- **AND** on success the browser navigates to `/orgs/<newOrgId>/projects`

#### Scenario: Slug collision shows inline error
- **WHEN** `trpc.org.create` throws because the derived slug already exists
- **THEN** the form surfaces the error in an inline `role="alert"` element using the i18n key `setup.slugTaken`
- **AND** the user can edit the name and retry without page reload

#### Scenario: Admin user skips `/setup` entirely
- **WHEN** the admin user (member of an `isSystemAdmin: true` org) signs in
- **THEN** the `(app)` layout redirects directly to `/orgs/<adminOrgId>/projects`
- **AND** `/setup` is never visited

#### Scenario: Pool disclosure shown to non-admin
- **WHEN** the simplified `/setup` form renders for a non-admin (admin org already exists)
- **THEN** a subtitle is rendered using i18n key `setup.poolDisclosure` indicating the new org will share infrastructure with the system admin

### Requirement: Removal of `bootstrapDefaultInstance` from auth hook
The system SHALL stop auto-creating a `ControlaiInstance` row in the `afterCreateOrganization` better-auth hook. Non-admin orgs are created WITHOUT their own instance row; daemon access falls back to the admin org's instance via the resolver in the `instance-resolution` capability.

#### Scenario: Non-admin org creation does not create instance
- **WHEN** any user calls `trpc.org.create` for a brand-new org (not the admin org)
- **THEN** the new `Organization` row is created with `isSystemAdmin: false`
- **AND** no `ControlaiInstance` row is created for the new org
- **AND** `prisma.controlaiInstance.count({ where: { orgId: newOrgId } })` returns `0`

### Requirement: Removal of `bootstrapSystemAdminOrg` heuristic
The system SHALL designate the admin org exclusively via `bootstrapAdmin` matching `ADMIN_ORG_SLUG` (or its dev fallback `dev-org`). The previous "oldest org becomes admin" helper SHALL be deleted.

#### Scenario: No env match yields no admin org
- **WHEN** `bootstrapAdmin` runs with an `ADMIN_ORG_SLUG` value that does not match any existing Organization AND no organization with that slug can be created (e.g., transient error)
- **THEN** the bootstrap logs a warning and returns with `adminOrgId: null` / `bootstrapped.org: false`
- **AND** subsequent admin-gated operations (e.g., `systemDefaults.update`) throw `FORBIDDEN` with no implicit fallback to a randomly-selected oldest org


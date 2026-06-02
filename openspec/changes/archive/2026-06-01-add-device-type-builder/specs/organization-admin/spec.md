# organization-admin Delta Specification
## Adding System-Admin User Role (Instance-Wide Privileged Operations)

This delta introduces a **User-level system-admin flag** that gates instance-wide privileged operations (e.g., device-type catalog mutations). This flag is orthogonal to Organization-level admin status and organization membership.

---

## ADDED Requirements

### Requirement: User model SHALL gain an isSystemAdmin Boolean column gating instance-wide privileged operations

The `User` model in Prisma SHALL have a new column `isSystemAdmin: Boolean @default(false)`. This flag is **orthogonal to OrgRole**; a user MAY have `isSystemAdmin = true` and belong to zero organizations (typical for platform operators). The flag is **persistent** — it is the single source of truth and is mutable only via direct SQL or future admin UI, never mutated by login/logout cycles. The flag survives session restarts and is not automatically revoked on session TTL expiration.

#### Scenario: Existing users gain isSystemAdmin column on migration
- **GIVEN** a populated User table with 100 existing rows
- **WHEN** the Prisma migration `add-user-is-system-admin` runs
- **THEN** all existing User rows SHALL have `isSystemAdmin = false` AND future User inserts default to `isSystemAdmin = false`

#### Scenario: Querying User returns isSystemAdmin field
- **GIVEN** a User row with `id = 'user-123'` and `isSystemAdmin = true`
- **WHEN** code queries `prisma.user.findUnique({ where: { id: 'user-123' } })`
- **THEN** the result object SHALL include `isSystemAdmin: true`

#### Scenario: System-admin flag is independent of org membership
- **GIVEN** a User with `isSystemAdmin = true` and zero `organizationMember` rows
- **WHEN** that user is queried for org membership
- **THEN** the user SHALL have no org-level privileges (cannot read org X's projects, etc.) despite system-admin status

---

### Requirement: bootstrapAdmin SHALL seed isSystemAdmin from SYSTEM_ADMIN_EMAILS env var exactly once per bootstrap

On `bootstrapAdmin()` invocation, the function SHALL read `SYSTEM_ADMIN_EMAILS` environment variable (comma-separated list of email addresses, e.g. `a@example.com,b@example.com`). For each email in the list: if a `User` row with that email exists, the function SHALL set `isSystemAdmin = true` (idempotent upsert). The newly-created bootstrap admin (from `ADMIN_EMAIL`) is **also flagged `isSystemAdmin = true`** regardless of `SYSTEM_ADMIN_EMAILS`. After `bootstrapAdmin()` returns, the env var is **NOT consulted again** on subsequent server starts; removing an email from the env var does **NOT demote** an existing system-admin user. In production (`NODE_ENV = 'production'`), the server **REFUSES to start** when `SYSTEM_ADMIN_EMAILS` is empty AND no `User` row currently has `isSystemAdmin = true`, UNLESS `ALLOW_NO_SYSTEM_ADMIN = true` is set. In development/test (`NODE_ENV ≠ 'production'`), the server silently allows zero system-admins.

#### Scenario: Fresh database bootstrap with multiple system admins
- **GIVEN** an empty User table AND `SYSTEM_ADMIN_EMAILS=alice@corp.com,bob@corp.com` AND `ADMIN_EMAIL=admin@corp.com`
- **WHEN** `bootstrapAdmin(prisma)` is called
- **THEN** three User rows SHALL exist: `admin@corp.com`, `alice@corp.com`, `bob@corp.com`, ALL with `isSystemAdmin = true`

#### Scenario: Second bootstrap call with different emails does not demote first list
- **GIVEN** first `bootstrapAdmin()` call with `SYSTEM_ADMIN_EMAILS=alice@x.com,bob@x.com` (both now have `isSystemAdmin = true`)
- **WHEN** second `bootstrapAdmin()` call runs with `SYSTEM_ADMIN_EMAILS=charlie@x.com` (charlie user exists)
- **THEN** alice and bob SHALL still have `isSystemAdmin = true` AND charlie gains `isSystemAdmin = true` (no demotion occurs)

#### Scenario: Production startup refuses when no system-admin exists
- **GIVEN** `NODE_ENV = 'production'` AND zero User rows have `isSystemAdmin = true` AND `ALLOW_NO_SYSTEM_ADMIN` is unset/false
- **WHEN** the server starts and calls `bootstrapAdmin()`
- **THEN** the process SHALL throw an error and refuse to start

#### Scenario: Production startup allowed with override flag
- **GIVEN** `NODE_ENV = 'production'` AND zero User rows have `isSystemAdmin = true` AND `ALLOW_NO_SYSTEM_ADMIN = true`
- **WHEN** the server starts and calls `bootstrapAdmin()`
- **THEN** the process SHALL start successfully (no error thrown)

#### Scenario: Development allows zero system-admins silently
- **GIVEN** `NODE_ENV = 'development'` AND zero User rows have `isSystemAdmin = true` AND `SYSTEM_ADMIN_EMAILS` is empty
- **WHEN** the server starts and calls `bootstrapAdmin()`
- **THEN** the process SHALL start successfully without error or warning

---

### Requirement: tRPC SHALL expose a systemAdminProcedure middleware gating instance-wide admin operations

A new tRPC procedure `systemAdminProcedure` SHALL be exported from `packages/api/src/trpc.ts`. It SHALL be defined as `systemAdminProcedure = protectedProcedure.use(isSystemAdmin)`, where `isSystemAdmin` is a new middleware. The middleware SHALL:

1. Read `ctx.session?.user` from the context.
2. Query the `User.isSystemAdmin` column from the database (cached per-request in `ctx` to avoid duplicate lookups in nested router calls).
3. Throw `TRPCError({ code: 'FORBIDDEN', message: 'System-admin only' })` if `isSystemAdmin = false`.
4. **NOT require an orgId input parameter** (unlike `orgProcedure` / `ownerAdminProcedure`).

Unauthenticated callers are rejected by the upstream `protectedProcedure` (UNAUTHORIZED) before the `isSystemAdmin` middleware runs.

#### Scenario: Signed-in non-system-admin tRPC call is rejected
- **GIVEN** a user with `isSystemAdmin = false` AND valid session token
- **WHEN** that user invokes a `systemAdminProcedure` endpoint
- **THEN** the procedure SHALL throw `TRPCError({ code: 'FORBIDDEN', message: 'System-admin only' })`

#### Scenario: Signed-in system-admin call succeeds
- **GIVEN** a user with `isSystemAdmin = true` AND valid session token
- **WHEN** that user invokes a `systemAdminProcedure` endpoint
- **THEN** the procedure SHALL execute the handler without throwing (auth passes)

#### Scenario: Unauthenticated call is rejected before isSystemAdmin runs
- **GIVEN** no session token (unauthenticated request)
- **WHEN** an unauthenticated caller invokes a `systemAdminProcedure` endpoint
- **THEN** the procedure SHALL throw `TRPCError({ code: 'UNAUTHORIZED' })` from `isAuthed` middleware (not from `isSystemAdmin`)

---

### Requirement: System-admin authority SHALL be orthogonal to org membership and SHALL NOT confer org-level powers

System-admin status **SHALL NOT grant** org-level privileges. A user with `isSystemAdmin = true` but no `organizationMember` rows has **zero org-level privileges** and cannot:
- Read organization X's projects via `ownerAdminProcedure` or `orgProcedure`.
- Create/edit projects, sites, brokers, nodes in any organization.
- Access org-scoped tRPC routers.

Org-level mutations (e.g., `project.create`, `broker.create`, `nodeConfig.update`) **SHALL continue** to require `ownerAdminProcedure` or `orgProcedure` as before; the `ownerAdminProcedure` middleware is **unchanged** by this feature. System-admin powers are limited to:
- Device-type catalog mutations (added in device-type-builder).
- Instance-level user listing and admin operations (future work).
- Other instance-wide operations explicitly guarded by `systemAdminProcedure`.

#### Scenario: System-admin without OrgRole gets FORBIDDEN on project.create
- **GIVEN** a user with `isSystemAdmin = true` AND zero `organizationMember` rows
- **WHEN** that user invokes `ownerAdminProcedure` endpoint to create a project (providing `orgId`)
- **THEN** the middleware SHALL check org membership first and throw `FORBIDDEN` before checking `isOwnerOrAdmin`

#### Scenario: System-admin with ADMIN OrgRole has both privileges
- **GIVEN** a user with `isSystemAdmin = true` AND one `organizationMember` row with role = 'ADMIN'
- **WHEN** that user invokes `systemAdminProcedure` for device-type mutation
- **THEN** the call succeeds (system-admin privileges apply)
- **AND WHEN** that user invokes `ownerAdminProcedure` for project creation in the same org
- **THEN** the call succeeds (org-admin privileges apply)

#### Scenario: ownerAdminProcedure unchanged by system-admin feature
- **GIVEN** a user with `isSystemAdmin = false` AND `organizationMember` role = 'OWNER' in org X
- **WHEN** that user invokes `ownerAdminProcedure` to create a project in org X
- **THEN** the call succeeds (behavior identical to pre-system-admin flow)

---

### Requirement: Session payload SHALL include isSystemAdmin so the client can gate navigation

The authentication session callback (in `packages/api/src/auth.ts` or equivalent) SHALL add a new field `session.user.isSystemAdmin: boolean` at session creation time. This field SHALL be populated by reading the `User.isSystemAdmin` column from the database at callback time. The web app's layout component (e.g., `apps/web/components/layout.tsx` or sidebar) SHALL conditionally render the `/admin/device-types` navigation link ONLY when `session.user.isSystemAdmin = true`.

On user demotion (DB flag flipped from true to false), the next session refresh/relogin SHALL reflect the change. Existing sessions remain valid until their next refresh (acceptable lag: ≤ 1 day per session TTL, depending on session configuration).

#### Scenario: Session callback includes isSystemAdmin field
- **GIVEN** a User row with `id = 'user-456'` AND `isSystemAdmin = true`
- **WHEN** that user logs in and the session callback runs
- **THEN** the returned `session` object SHALL include `{ user: { ..., isSystemAdmin: true } }`

#### Scenario: Layout renders admin nav link conditionally
- **GIVEN** a user with `session.user.isSystemAdmin = true`
- **WHEN** the web app's main layout renders
- **THEN** the navigation menu SHALL include a link to `/admin/device-types` (or equivalent admin route)

#### Scenario: Non-admin user does not see admin nav link
- **GIVEN** a user with `session.user.isSystemAdmin = false`
- **WHEN** the web app's main layout renders
- **THEN** the navigation menu SHALL NOT include the `/admin/device-types` link

#### Scenario: Demoted user loses nav link on next sign-in
- **GIVEN** a user previously with `isSystemAdmin = true` who SAW the admin nav link
- **WHEN** an operator demotes the user by setting `isSystemAdmin = false` in the database
- **AND** the user's session TTL expires or user manually refreshes the page
- **THEN** the next session callback SHALL read `isSystemAdmin = false` AND the admin nav link SHALL disappear

---

## Notes

- The `SYSTEM_ADMIN_EMAILS` env var is read **ONCE** during `bootstrapAdmin()`, not on every request or session refresh.
- The `isSystemAdmin` column is **not** organization-specific; it applies globally across the entire instance.
- Existing `organizationMember` rows and `OrgRole` values (MEMBER, ADMIN, OWNER) are **unaffected** by this feature.
- Device-type mutations and other instance-wide operations are defined in sibling capability deltas (e.g., `device-type-builder`), not here.

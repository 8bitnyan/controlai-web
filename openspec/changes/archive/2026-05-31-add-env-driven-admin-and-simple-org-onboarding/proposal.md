# Change: Env-driven admin bootstrap + simplified non-admin org onboarding

## Why

The current `/setup` wizard is a 3-step Welcome → Create Org → Add Instance flow that runs for every newly authenticated user with no org membership. After the IncomingDevice/pool-shared-connection work landed, the product now has a clear "admin tests then migrates" tenancy model: a single **System-Admin org** owns the upstream daemon + cert/key/endpoint, and every other org piggybacks on those infrastructure pieces via the existing broker pool inheritance until a future per-org daemon provisioner ships.

Two problems today:

1. **No deterministic admin.** `bootstrapSystemAdminOrg` marks the *oldest* org as system admin. In dev this means any throwaway org can accidentally become admin; in prod it means whoever signs up first wins. There is no env-driven way to provision a known admin user/org/instance on first deploy.
2. **The setup wizard makes every user pretend they own infrastructure.** Non-admin users are asked to register a daemon (`ControlaiInstance` row with baseURL + bearer token) just to create their org. They have no daemon and no way to get one in this release. The wizard's instance step is also why `better-auth`'s `afterCreateOrganization` hook quietly creates a duplicate `ControlaiInstance` for every new org using `DEFAULT_DAEMON_*` env vars — leaking secrets into N rows and violating the "admin owns the daemon" model.

## What Changes

- **Admin bootstrap helper** (`bootstrapAdmin`) reads `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME`, `ADMIN_ORG_SLUG`, `ADMIN_ORG_NAME` plus the **existing** `DEFAULT_DAEMON_BASE_URL` / `DEFAULT_DAEMON_BEARER_TOKEN` env vars. It creates the admin User + Account + Organization (`isSystemAdmin: true`) + ControlaiInstance + System Root Broker idempotently. Runs from two entry points:
  - `apps/web/instrumentation.ts` (Next.js startup hook — auto-runs once per boot, no-ops if already bootstrapped)
  - `pnpm --filter @controlai-web/db db:seed` (explicit one-shot, calls the same helper)
- **BREAKING — Replace `bootstrapSystemAdminOrg`'s oldest-wins heuristic** with env-driven slug match (`ADMIN_ORG_SLUG`). If the env slug is missing or the org isn't found, log warn and skip — admin-gated operations stay disabled until env is configured.
- **BREAKING — Disable `bootstrapDefaultInstance` in `afterCreateOrganization` hook.** Non-admin orgs no longer get an auto-created `ControlaiInstance` row.
- **Replace the 3-step `/setup` wizard with a single-field "Name your organisation" form** for any signed-in user with no org membership. Welcome / Create-Instance / Done steps are deleted. The form auto-derives `slug` from `name`, creates the org, makes the caller OWNER, and redirects to `/orgs/{newOrgId}/projects`. Strings are i18n-keyed (English defaults, Korean later).
- **Admin user skips `/setup` entirely.** If `getSetupState().firstInstanceDone === true` (admin instance exists) AND the signed-in user has at least one org membership, the layout redirects them directly to their dashboard.
- **New `resolveInstanceForOrg(orgId, prisma)` helper** returns the org's own instance if any, else the system-admin org's instance (fallback). Apply pipeline (`apply.ts`) and gateway provisioning (`gateway.ts`) call this helper instead of dereferencing `project.instance` directly. Project.instanceId can now reference admin's instance (loosen the "instance belongs to same org" check in `project.create` to allow `admin org's instance`).
- **Default broker inheritance for non-admin orgs.** When a non-admin org creates its first Broker (via `broker.create` or implicitly on first project bootstrap), the broker's `parentBrokerId` defaults to the System Root Broker's id. The broker inherits cert/key/endpoint via the existing pool resolver. The non-admin org joins the same MQTT pool as admin, so admin can observe their traffic for testing/migration.
- **Idempotency policy:** the admin User.email and Organization.slug are upserted (name + isSystemAdmin refreshed). Account.password is set ONLY on initial create — subsequent runs leave passwords untouched (rotation handled by a separate future CLI). ControlaiInstance is matched by `(adminOrgId + baseURL)` — skip if exact match, else create new row.
- **Dev fallback:** if `ADMIN_EMAIL` is unset, the helper falls back to today's seed defaults (`admin@localhost.dev` / `devpassword` / `dev-org` / `Dev Org`). If `DEFAULT_DAEMON_*` is also unset, the admin org is created without an instance (admin-gated operations will surface "Admin daemon not configured" until env is supplied).
- Cleanup: `bootstrap-default-instance.ts` becomes admin-only (only invoked from `bootstrapAdmin`, removed from the auth hook). `bootstrap-system-admin.ts` is replaced. `bootstrap-system-root-broker.ts` is kept but its caller chain is moved into `bootstrapAdmin`.

## Impact

- **Affected specs:**
  - `setup-and-onboarding` (NEW capability) — admin bootstrap requirements + simplified non-admin onboarding form.
  - `instance-resolution` (NEW capability) — fallback resolver semantics + the loosened cross-org instance reference rules.
  - `broker-management` (MODIFIED — extends the work shipped in `add-broker-pool-shared-connection`) — default `parentBrokerId` for non-admin org brokers + isSystemAdmin-aware fork semantics.
- **Affected code:**
  - `packages/api/src/lib/bootstrap-admin.ts` (NEW), `bootstrap-system-admin.ts` (REWRITE), `bootstrap-default-instance.ts` (callers narrowed), `resolve-instance-for-org.ts` (NEW)
  - `packages/api/src/auth.ts` (remove default-instance hook)
  - `packages/api/src/routers/apply.ts`, `gateway.ts`, `project.ts`, `broker.ts` (use `resolveInstanceForOrg`, loosen instance-org check, default `parentBrokerId`)
  - `packages/db/prisma/seed.ts` (delegate to `bootstrapAdmin`)
  - `apps/web/instrumentation.ts` (NEW or extend — call `bootstrapAdmin` on Next.js startup)
  - `apps/web/app/(setup)/setup/page.tsx` (replace 3-step wizard with single-field form)
  - `apps/web/app/(app)/layout.tsx` (skip-/setup logic when admin + user has org)
  - New env vars documented in `.env.example`: `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME`, `ADMIN_ORG_SLUG`, `ADMIN_ORG_NAME` (existing `DEFAULT_DAEMON_BASE_URL` / `DEFAULT_DAEMON_BEARER_TOKEN` reused for admin's instance)
- **Out of scope (future specs):**
  - Per-org daemon provisioning (the EC2-slice model the user described)
  - Admin-to-org IoT system migration UI/API
  - `SUPER_ADMIN` org role / cross-org context switching
  - Password rotation CLI

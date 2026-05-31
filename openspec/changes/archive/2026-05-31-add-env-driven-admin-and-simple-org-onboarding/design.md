# Design — env-driven admin + simplified org onboarding

## Context

Today's `/setup` wizard is the only path a new authenticated user has to obtain an Organization, because `apps/web/app/(app)/layout.tsx` redirects no-org users to `/setup`. The wizard's middle step demands `baseURL` + `bearerToken` for a `ControlaiInstance`, which the user typically does not have. The `bootstrapSystemAdminOrg` helper picks the *oldest* org as system-admin, so whichever org races to create first wins that designation. better-auth's `afterCreateOrganization` hook calls `bootstrapDefaultInstance` for every new org, secretly cloning a `DEFAULT_DAEMON_*` env-driven instance row into each org — meaning every new org gets its own duplicate of admin's credentials.

The `add-broker-pool-shared-connection` change recently introduced the pool model (`identitySourceBrokerId`, `getPoolId`, `descendantsOfPool`) and a System Root Broker (`isSystemRoot`) that owns the actual cert/key/endpoint. The pool resolver is intentionally **org-blind** — `resolveBrokerChain` walks parents regardless of org. That's a feature: a non-admin org's leaf broker pointing at the admin's System Root Broker as `parentBrokerId` automatically inherits the admin's identity and joins the same MQTT pool, which is exactly what we need for the "admin tests then migrates" tenancy model.

## Goals / Non-Goals

**Goals**
- Deterministic, env-driven admin user/org/instance bootstrap, idempotent across re-deploys.
- Single-field "Name your organisation" form for non-admin onboarding.
- Non-admin orgs do NOT own a `ControlaiInstance` row. Daemon ops fall back to admin's instance.
- Non-admin org's first broker inherits identity from System Root Broker by default.
- Admin user never sees `/setup`.

**Non-Goals**
- Per-org daemon provisioning (admin still owns the only daemon).
- Migration UI / API for moving IoT systems between orgs.
- New auth role beyond OWNER/ADMIN/MEMBER.
- Password rotation tooling.
- Korean translations (i18n keys only — defaults English).

## Decisions

### Decision 1 — Reuse `DEFAULT_DAEMON_*` env vars for admin's instance

Per user direction, the admin's `ControlaiInstance` is bootstrapped from the **existing** `DEFAULT_DAEMON_BASE_URL` + `DEFAULT_DAEMON_BEARER_TOKEN`. We do NOT introduce `ADMIN_INSTANCE_*` vars. Trade-off: the var name "DEFAULT" reads slightly oddly now that it only applies to admin, but the deployer experience is unchanged. Rename is deferred to a future spec if warranted.

New env vars (only):
| Var               | Purpose                            | Dev fallback         |
| ----------------- | ---------------------------------- | -------------------- |
| `ADMIN_EMAIL`     | Admin User.email (also Account id) | `admin@localhost.dev` |
| `ADMIN_PASSWORD`  | scrypt-hashed via better-auth      | `devpassword`        |
| `ADMIN_NAME`      | User.name                          | `Dev Admin`          |
| `ADMIN_ORG_SLUG`  | Organization.slug                  | `dev-org`            |
| `ADMIN_ORG_NAME`  | Organization.name                  | `Dev Org`            |

If `ADMIN_EMAIL` is unset → use all five dev fallbacks. Mixing some env + some defaults is rejected (require all-or-nothing) to avoid surprise.

### Decision 2 — Bootstrap runs from two entry points sharing one helper

```ts
// packages/api/src/lib/bootstrap-admin.ts
export async function bootstrapAdmin(prisma: PrismaClient): Promise<{
  adminUserId: string;
  adminOrgId: string;
  adminInstanceId: string | null;
  systemRootBrokerId: string | null;
  bootstrapped: { user: boolean; org: boolean; account: boolean; instance: boolean; rootBroker: boolean };
}>;
```

Entry points:
- `apps/web/instrumentation.ts` calls `await bootstrapAdmin(prisma)` once per Next.js server boot (Node runtime only — guard via `process.env.NEXT_RUNTIME === 'nodejs'`). Errors are caught and logged; do not crash the server.
- `packages/db/prisma/seed.ts` becomes a thin wrapper that imports `bootstrapAdmin` from `@controlai-web/api`.

Both paths use the same helper → no drift.

### Decision 3 — Idempotency rules (byte-precise)

1. `prisma.user.upsert({ where: { email }, update: { name, emailVerified: true }, create: { email, name, emailVerified: true } })`.
2. `prisma.account.upsert({ where: { providerId_accountId: { providerId: 'credential', accountId: userId } }, update: {} /* no password touch */, create: { accountId, providerId: 'credential', userId, password: scryptHash } })`. **The `update` branch leaves `password` alone** — re-deploys never overwrite the stored hash.
3. `prisma.organization.upsert({ where: { slug }, update: { name, isSystemAdmin: true }, create: { name, slug, isSystemAdmin: true } })`.
4. `prisma.organizationMember.upsert({ where: { orgId_userId }, update: { role: 'OWNER' }, create: { orgId, userId, role: 'OWNER' } })`.
5. If `DEFAULT_DAEMON_BASE_URL` + `DEFAULT_DAEMON_BEARER_TOKEN` are both set:
   - Look up `ControlaiInstance` by `{ orgId: adminOrgId, baseURL }`.
   - If found → skip (do not re-encrypt token).
   - Else → create `{ orgId, name: 'Admin daemon', baseURL, bearerTokenEnc: encryptToken(token), status: 'HEALTHY', addedById: adminUserId }`.
6. Call `bootstrapSystemRootBroker(prisma, adminOrgId)` (unchanged from `add-broker-pool-shared-connection`). It already short-circuits when a system-root broker exists.

### Decision 4 — Remove `bootstrapSystemAdminOrg` (oldest-wins heuristic)

The old helper is deleted entirely. `bootstrapAdmin` is now the single source of truth for the admin org designation (via `ADMIN_ORG_SLUG`). The `(app)/layout.tsx` no longer calls `bootstrapSystemAdminOrg` — instead it calls `bootstrapAdmin` (cached per request) when running in dev mode without an instrumentation hook firing yet, OR relies entirely on instrumentation in prod. To avoid double-bootstrap-on-every-request, the layout's call is gated behind a module-level `let adminBootstrapAttempted = false` flag and reset only on process restart.

Alternative considered: keep `bootstrapSystemAdminOrg` as a fallback when env is missing. Rejected because it reintroduces the silent race-condition the user is asking us to eliminate.

### Decision 5 — Disable `bootstrapDefaultInstance` in better-auth hook

`packages/api/src/auth.ts` `organizationHooks.afterCreateOrganization` currently calls `bootstrapDefaultInstance(prisma, org.id, user.id)`. This is removed entirely. Non-admin orgs are created without a `ControlaiInstance` row. The hook becomes a no-op (or is removed if it has no other side-effects after this change).

`bootstrap-default-instance.ts` is kept but its only remaining caller is `bootstrapAdmin` itself (renamed conceptually to "the admin's instance" rather than "default for any new org").

### Decision 6 — `resolveInstanceForOrg` fallback resolver

```ts
// packages/api/src/lib/resolve-instance-for-org.ts
export async function resolveInstanceForOrg(
  orgId: string,
  prisma: PrismaClient,
): Promise<ControlaiInstance | null> {
  const own = await prisma.controlaiInstance.findFirst({
    where: { orgId, legacy: false },
    orderBy: { createdAt: 'asc' },
  });
  if (own) return own;
  const adminOrg = await prisma.organization.findFirst({ where: { isSystemAdmin: true }, select: { id: true } });
  if (!adminOrg) return null;
  return prisma.controlaiInstance.findFirst({
    where: { orgId: adminOrg.id, legacy: false },
    orderBy: { createdAt: 'asc' },
  });
}
```

**Callsites updated** to use this instead of dereferencing `sg.project.instance` / `site.site.project.instance`:
- `apply.ts` (preview + commit handlers)
- `gateway.ts` (`detectBrokerEndpoint`, `issueFromDaemon`, `getProvisioningPayload`)

If both lookups fail, throw `TRPCError({ code: 'PRECONDITION_FAILED', message: 'Admin daemon not configured. Set DEFAULT_DAEMON_BASE_URL and DEFAULT_DAEMON_BEARER_TOKEN.' })`.

### Decision 7 — Loosen `project.create` "instance belongs to same org" check

`project.create` currently rejects with `FORBIDDEN 'Instance does not belong to this organization'` when `instance.orgId !== ctx.orgId`. New rule: accept if `instance.orgId === ctx.orgId` **OR** the instance's org has `isSystemAdmin === true`. This allows a non-admin org's Project to point at the admin org's instance row directly (so daemon calls work without resolver gymnastics).

The default `Project.instanceId` when caller's org has no instance is the admin's instance id (resolved via `resolveInstanceForOrg(ctx.orgId, prisma)` at project-create time).

### Decision 8 — Default `parentBrokerId` for non-admin orgs

When a non-admin org calls `broker.create` (or whatever creates its first broker), and the input does not specify `parentBrokerId`, default it to the System Root Broker's id (`prisma.broker.findFirst({ where: { isSystemRoot: true } })`). This means:
- The non-admin org's broker inherits cert/key/endpoint via `resolveBrokerChain`.
- Its `identitySourceBrokerId` (`getPoolId`) resolves to the System Root Broker id.
- It joins the same MQTT pool as admin — one `mqtt.connect` shared.

Admin can therefore see all traffic from non-admin orgs (they're literally on the same subscriber set), which matches the "admin tests then migrates" workflow.

**Org-scoped guards on broker procedures stay enforced.** Non-admin orgs cannot see/edit admin's broker rows directly — only inherit identity by referencing it as `parentBrokerId`. The existing org-isolation checks in `broker.list / get / update / delete` continue to filter by `siteGroup.project.orgId === ctx.orgId`.

### Decision 9 — Simplified `/setup` form

The 3-step wizard is replaced wholesale. New `/setup/page.tsx`:

```mermaid
flowchart LR
  Login["/sign-in success"] --> Check{User has org?}
  Check -->|yes| Dash["/orgs/[firstOrgId]/projects"]
  Check -->|no| Form["/setup<br/>(1 field: org name)"]
  Form -->|submit| Create["trpc.org.create"]
  Create --> Dash2["/orgs/[newOrgId]/projects"]
```

The form auto-derives slug (`name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 48)`). Slug collisions surface inline error `'Organisation slug already taken. Try a different name.'` with the existing error UI styling.

Strings live in `apps/web/lib/i18n/setup.ts` (new) with keys like `setup.orgName.label`, `setup.submit`, `setup.slugTaken`. Default values are English; Korean translations can be added later without code change.

### Decision 10 — Skip `/setup` for admin user

After login, the layout redirect logic becomes:
1. No session → `/sign-in`.
2. User has at least one org membership → render dashboard.
3. User has zero org memberships AND `getSetupState().firstUserDone === true` AND `firstInstanceDone === true` (admin already exists) → `/setup` (1-field form).
4. User has zero org memberships AND nothing is bootstrapped (first install) → `/setup` (1-field form, but copy hints that this org will become the admin org if env is unset).

The wizard's old "first user becomes admin" logic is removed. Admin designation is **only** set via `bootstrapAdmin`.

### Decision 11 — Instrumentation hook

```ts
// apps/web/instrumentation.ts (NEW or extend if exists)
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { bootstrapAdmin } = await import('@controlai-web/api/lib/bootstrap-admin');
    const { prisma } = await import('@controlai-web/db');
    try {
      const result = await bootstrapAdmin(prisma);
      if (Object.values(result.bootstrapped).some(Boolean)) {
        console.log('[bootstrapAdmin]', result.bootstrapped);
      }
    } catch (err) {
      console.error('[bootstrapAdmin] failed:', err);
    }
  }
}
```

Idempotency means the second-and-later boots produce zero log lines (all `bootstrapped: { ... }` flags are `false`).

### Decision 12 — Audit log entries

Every successful create path inside `bootstrapAdmin` writes an `AuditLog` row scoped to the admin org with `actorUserId = adminUserId`:
- `action: 'admin.bootstrap.user.create'`
- `action: 'admin.bootstrap.org.create'`
- `action: 'admin.bootstrap.account.create'`
- `action: 'admin.bootstrap.instance.create'`
- `action: 'admin.bootstrap.rootBroker.create'`

Re-runs that hit the upsert/skip branches write nothing. This makes the first-ever bootstrap auditable and silent re-deploys non-noisy.

### Decision 13 — Error copy for missing admin daemon

When `resolveInstanceForOrg` returns null (no admin org or admin has no instance), the daemon-touching procedures throw:

```
TRPCError({
  code: 'PRECONDITION_FAILED',
  message: 'Admin daemon not configured. Set DEFAULT_DAEMON_BASE_URL and DEFAULT_DAEMON_BEARER_TOKEN environment variables and restart the server.',
});
```

The web UI surfaces this verbatim in a toast (i18n key `error.adminDaemonMissing`).

### Decision 14 — Tests

- `packages/api/src/lib/__tests__/bootstrap-admin.test.ts`: dev-fallback path, env path, idempotency (re-run upserts but never overwrites password), `bootstrapped` flag accuracy.
- `packages/api/src/lib/__tests__/resolve-instance-for-org.test.ts`: own-instance path, fallback-to-admin path, null when no admin.
- `packages/api/src/routers/__tests__/org.test.ts` extension: `org.create` for a user with zero memberships produces an org WITHOUT a ControlaiInstance row (asserts the auth hook no longer fires).
- `packages/api/src/routers/__tests__/project.test.ts`: `project.create` accepts admin-org instance for non-admin-org caller.
- `packages/api/src/routers/__tests__/broker.test.ts` extension: `broker.create` with no `parentBrokerId` for non-admin org defaults to System Root Broker.
- `apps/web/app/(setup)/setup/__tests__/page.test.tsx`: renders single field, submits, redirects.

## Risks / Trade-offs

| Risk                                                                                                                                                                | Mitigation                                                                                                                                                                                                                                       |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Removing `bootstrapDefaultInstance` from `afterCreateOrganization` could surprise downstream code that assumed every org has an instance.                           | Add an `apps/web` typecheck pass + the `resolveInstanceForOrg` callsites cover the only known consumers (apply, gateway). Audit script in tasks.md greps for `.project.instance` and `.instance.id` access to catch any missed sites.            |
| Non-admin orgs joining admin's MQTT pool means admin sees all telemetry. Could be a privacy/multi-tenant concern at scale.                                          | Documented in design as the intended behavior for the "admin tests then migrates" workflow. The future per-org daemon-provisioner spec will isolate. Until then, the only user is the operator themselves (single tenant in practice).           |
| Password rotation via env-driven bootstrap is intentionally NOT supported.                                                                                          | Documented as out-of-scope. Future CLI spec will cover. Operator can rotate manually via `pnpm db:execute` if needed.                                                                                                                            |
| `Project.instanceId` cross-org reference loosens existing isolation.                                                                                                | New isolation rule is explicit: instance.org must equal caller's org OR be `isSystemAdmin`. Tests cover both branches. Future per-org provisioner will tighten by making each org always have its own instance, at which point the loosening is reverted. |
| `instrumentation.ts` runs on every Next.js boot. In serverless/edge environments it could run repeatedly.                                                           | Guard with `NEXT_RUNTIME === 'nodejs'` (instrumentation is Node-only). Each cold boot does at most one cheap `findFirst` (the upsert short-circuits).                                                                                            |
| Dev fallback creates `admin@localhost.dev` automatically — could leak into production if operator forgets to set env.                                               | Add a `NODE_ENV === 'production' && !ADMIN_EMAIL` check that **throws** at startup. Production deploys MUST set the env vars; dev gets the convenience.                                                                                          |

## Migration Plan

1. Land schema changes (none needed — `isSystemAdmin` field already exists).
2. Land `bootstrapAdmin` + helpers + tests behind no flag.
3. Update `seed.ts` to delegate to `bootstrapAdmin`. Run on a throwaway DB to confirm.
4. Add `instrumentation.ts`. Restart dev server, confirm log shows bootstrap result once.
5. Remove `bootstrapDefaultInstance` from auth hook.
6. Replace `/setup` page.
7. Update layout skip-`/setup` logic.
8. Update `apply.ts`, `gateway.ts`, `project.ts`, `broker.ts` to use new helpers.
9. Run full typecheck + tests.
10. Manual smoke: fresh DB → admin auto-bootstraps → admin login → goes straight to dashboard. Sign up a 2nd user → /setup 1-field form → create org → dashboard works → can run apply (using admin's daemon via fallback).

## Open Questions

- Should `pnpm db:seed` still print human-readable credentials at the end (current behavior: `✅ Seeded user: admin@localhost.dev (password: devpassword)`)? **Decision (default):** yes for dev fallback, no for env path (don't print env-driven secrets).
- Should the new 1-field `/setup` form include a "you'll join admin's daemon pool" disclosure for transparency? **Decision (default):** small subtitle line: `Your organisation will share infrastructure with the system admin until your own daemon is provisioned.` (i18n key `setup.poolDisclosure`).

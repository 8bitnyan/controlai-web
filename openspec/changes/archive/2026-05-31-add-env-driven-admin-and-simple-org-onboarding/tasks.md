# Implementation Tasks

## 1. Admin bootstrap helper

- [ ] 1.1 Create `packages/api/src/lib/bootstrap-admin.ts` exporting `bootstrapAdmin(prisma): Promise<{ adminUserId, adminOrgId, adminInstanceId, systemRootBrokerId, bootstrapped }>` per design Decision 2.
- [ ] 1.2 Implement env-var read with dev fallback policy (Decision 1): all five `ADMIN_*` env vars must be set, OR none → use dev defaults (`admin@localhost.dev` / `devpassword` / `Dev Admin` / `dev-org` / `Dev Org`). Mixed → throw `BootstrapEnvPartialError`.
- [ ] 1.3 Implement upsert sequence per Decision 3: user → account (password write-once) → organization (isSystemAdmin:true) → membership (OWNER) → instance (skip-if-exists by baseURL) → call `bootstrapSystemRootBroker`.
- [ ] 1.4 Add prod guard: `if (process.env.NODE_ENV === 'production' && !process.env.ADMIN_EMAIL) throw new Error('ADMIN_* env vars required in production')`.
- [ ] 1.5 Write `AuditLog` rows for each genuine create per Decision 12.
- [ ] 1.6 Unit tests `packages/api/src/lib/__tests__/bootstrap-admin.test.ts`: dev-fallback, env-path, idempotent re-run never overwrites password, prod-missing-env throws, partial env throws, bootstrapped-flag accuracy, instance skip-by-baseURL.

## 2. Instance resolver

- [ ] 2.1 Create `packages/api/src/lib/resolve-instance-for-org.ts` exporting `resolveInstanceForOrg(orgId, prisma): Promise<ControlaiInstance | null>` per Decision 6.
- [ ] 2.2 Unit tests covering own-instance path, fallback-to-admin path, null when no admin org, null when admin org has no instance.

## 3. Replace `bootstrapSystemAdminOrg`

- [ ] 3.1 Delete `packages/api/src/lib/bootstrap-system-admin.ts` (the oldest-wins heuristic).
- [ ] 3.2 Update `apps/web/app/(app)/layout.tsx`: remove `bootstrapSystemAdminOrg` import + call. Replace with module-level guarded `bootstrapAdmin` call (per Decision 4) for dev convenience.
- [ ] 3.3 Update any other callers (grep for `bootstrapSystemAdminOrg`) to use `bootstrapAdmin` or `prisma.organization.findFirst({ where: { isSystemAdmin: true } })` directly.

## 4. Disable `bootstrapDefaultInstance` in auth hook

- [ ] 4.1 Edit `packages/api/src/auth.ts`: remove the `bootstrapDefaultInstance` call from `organizationHooks.afterCreateOrganization`. If hook becomes empty, remove the hook entirely.
- [ ] 4.2 Update `packages/api/src/lib/bootstrap-default-instance.ts` to be invoked only from `bootstrapAdmin` (no behavior change, just narrow callers).
- [ ] 4.3 Tests: add a test that calls `auth.api.createOrganization` for a non-admin user and asserts NO `ControlaiInstance` row is created.

## 5. tRPC: loosened `project.create` instance check

- [ ] 5.1 Update `packages/api/src/routers/project.ts` `create` procedure: accept `instance.orgId === ctx.orgId` OR `instance.org.isSystemAdmin === true`. Per Decision 7.
- [ ] 5.2 When caller's org has no instance of its own, default `Project.instanceId` to admin's instance id (via `resolveInstanceForOrg`).
- [ ] 5.3 Tests: existing positive path still passes; new test covering non-admin-org creating project that points at admin's instance succeeds.

## 6. Daemon-touching callsites use resolver

- [ ] 6.1 Update `packages/api/src/routers/apply.ts` `preview` + `commit` to use `resolveInstanceForOrg(ctx.orgId, prisma)` instead of `sg.project.instance`. Throw `PRECONDITION_FAILED` with Decision 13 copy when null.
- [ ] 6.2 Update `packages/api/src/routers/gateway.ts` `detectBrokerEndpoint`, `issueFromDaemon`, `getProvisioningPayload` similarly.
- [ ] 6.3 Grep audit: `rg -n "\.project\.instance\b|sg\.project\.instance|site\.site\.project\.instance" packages/api/src/` — every remaining match must either be intentional (admin-only path) or routed through the resolver. Report findings.
- [ ] 6.4 Tests: extend `apply.test.ts` + add `gateway.test.ts` cases for null-instance throw + fallback-to-admin success.

## 7. tRPC: default `parentBrokerId` for non-admin orgs

- [ ] 7.1 Update `packages/api/src/routers/broker.ts` `create` procedure: when caller's org is NOT system-admin AND `input.parentBrokerId` is null/unset, default to `prisma.broker.findFirst({ where: { isSystemRoot: true } })` id per Decision 8.
- [ ] 7.2 Existing org-isolation checks (siteGroup.project.orgId === ctx.orgId) remain — non-admin orgs still can't directly list/read admin's broker rows.
- [ ] 7.3 Tests: extend `broker.test.ts` — non-admin org broker.create with no parent defaults to system root; admin org broker.create with no parent leaves parentBrokerId null (existing behavior preserved).

## 8. Web: replace `/setup` wizard with 1-field form

- [ ] 8.1 Delete the existing 3-step wizard body in `apps/web/app/(setup)/setup/page.tsx`. Keep the file path and Suspense boundary.
- [ ] 8.2 Implement single-field form per Decision 9: `name` input, auto-derived slug preview, submit calls `trpc.org.create({ name, slug })`, redirects to `/orgs/{newOrgId}/projects`.
- [ ] 8.3 Inline slug-collision error handling with i18n key `setup.slugTaken`.
- [ ] 8.4 Pool disclosure subtitle (Open Question default): `setup.poolDisclosure`.
- [ ] 8.5 Create `apps/web/lib/i18n/setup.ts` with English defaults for all `setup.*` keys.
- [ ] 8.6 Tests `apps/web/app/(setup)/setup/__tests__/page.test.tsx`: renders one field, submits, mocked redirect target asserted.

## 9. Web: skip-`/setup` for admin

- [ ] 9.1 Update `apps/web/app/(app)/layout.tsx` redirect logic per Decision 10. Users with at least one org membership always go to dashboard; only zero-org users see `/setup`.
- [ ] 9.2 (No new test for layout — covered by manual smoke 12.5.)

## 10. Instrumentation hook

- [ ] 10.1 Create or extend `apps/web/instrumentation.ts` per Decision 11.
- [ ] 10.2 Verify Next.js config has `experimental.instrumentationHook = true` or equivalent (read `apps/web/next.config.ts`; add if missing).
- [ ] 10.3 Confirm first boot logs `[bootstrapAdmin] { user: true, org: true, ... }` exactly once; second boot logs nothing.

## 11. Seed delegation

- [ ] 11.1 Edit `packages/db/prisma/seed.ts` to call `bootstrapAdmin(prisma)` instead of inline upserts. Keep dev-friendly stdout summary (per Open Question default) when env unset.
- [ ] 11.2 Manual run `pnpm --filter @controlai-web/db db:seed` against the current Neon DB — confirm admin org is upserted, marked `isSystemAdmin:true`, instance present (or skipped per missing env).

## 12. Verification

- [ ] 12.1 `pnpm typecheck` across all packages.
- [ ] 12.2 `pnpm --filter @controlai-web/api test` — new + existing tests green.
- [ ] 12.3 `pnpm --filter web typecheck` + targeted `pnpm --filter web test -- setup/page.test`.
- [ ] 12.4 `openspec validate add-env-driven-admin-and-simple-org-onboarding --strict`.
- [ ] 12.5 Manual smoke: fresh DB → run seed → log in as admin → straight to dashboard (no /setup). Sign up a 2nd user via `/sign-up` → land at `/setup` 1-field form → submit `Other Org` → land at `/orgs/{id}/projects`. From that org create a Project (defaults to admin's instance) and a Site/Broker (defaults to system root parent). Confirm broker inherits cert via `getPoolId` and joins admin's MQTT pool.
- [ ] 12.6 Manual smoke: with `DEFAULT_DAEMON_*` unset in dev, admin bootstraps without an instance; daemon-touching ops throw the Decision 13 copy verbatim.
- [ ] 12.7 Manual smoke: in `NODE_ENV=production` simulation with `ADMIN_EMAIL` unset, server startup throws per task 1.4.

## 13. Spec sync + archive

- [ ] 13.1 Run `openspec archive add-env-driven-admin-and-simple-org-onboarding --yes`.
- [ ] 13.2 Confirm `openspec validate --specs --strict` passes including `setup-and-onboarding` + `instance-resolution` capabilities.

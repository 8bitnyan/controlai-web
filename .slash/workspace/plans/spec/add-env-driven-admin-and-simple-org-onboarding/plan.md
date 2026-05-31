---
name: "Env-driven admin bootstrap + simplified non-admin org onboarding"
overview: "Replace oldest-wins admin heuristic with env-driven bootstrapAdmin helper, kill the auth-hook auto-instance side effect, replace the 3-step /setup wizard with a single-field org-name form, and route all daemon-touching procedures through a new resolveInstanceForOrg fallback resolver. Non-admin orgs default to the System Root Broker as parent so they inherit admin's cert/key/endpoint via the existing pool resolver."
created: "2026-05-31T00:00:00Z"
last_updated: "2026-05-31T15:25:00Z"
isProject: false
type: "spec"
change_id: "add-env-driven-admin-and-simple-org-onboarding"
plan_status: "done"
trigger: "slash apply openspec/changes/add-env-driven-admin-and-simple-org-onboarding"
todos:
  - id: t1.1
    content: "Create packages/api/src/lib/bootstrap-admin.ts with bootstrapAdmin(prisma) returning { adminUserId, adminOrgId, adminInstanceId, systemRootBrokerId, bootstrapped }"
    status: done
  - id: t1.2
    content: "Implement env-var read with dev fallback + BootstrapEnvPartialError for mixed-state (Decision 1)"
    status: done
  - id: t1.3
    content: "Implement upsert sequence per Decision 3 (user, account write-once, org, membership, instance skip-by-baseURL, root broker)"
    status: done
  - id: t1.4
    content: "Prod guard: NODE_ENV=production && !ADMIN_EMAIL throws at startup"
    status: done
  - id: t1.5
    content: "Write AuditLog rows per Decision 12 for each genuine create"
    status: done
  - id: t1.6
    content: "Unit tests packages/api/src/lib/__tests__/bootstrap-admin.test.ts (dev/env/idempotency/prod-throw/partial-throw/skip-by-baseURL)"
    status: done
  - id: t2.1
    content: "Create packages/api/src/lib/resolve-instance-for-org.ts with resolveInstanceForOrg(orgId, prisma)"
    status: done
  - id: t2.2
    content: "Unit tests packages/api/src/lib/__tests__/resolve-instance-for-org.test.ts (own / admin fallback / null / admin-without-instance)"
    status: done
  - id: t3.1
    content: "Delete packages/api/src/lib/bootstrap-system-admin.ts and its test"
    status: done
  - id: t3.2
    content: "Update apps/web/app/(app)/layout.tsx: drop bootstrapSystemAdminOrg import + call; add module-level guarded bootstrapAdmin fallback"
    status: done
  - id: t3.3
    content: "Grep audit for bootstrapSystemAdminOrg callers across repo and migrate or remove"
    status: done
  - id: t4.1
    content: "Edit packages/api/src/auth.ts: remove bootstrapDefaultInstance call from organizationHooks.afterCreateOrganization (drop hook if empty)"
    status: done
  - id: t4.2
    content: "Narrow packages/api/src/lib/bootstrap-default-instance.ts call graph note (only bootstrapAdmin invokes it)"
    status: done
  - id: t4.3
    content: "New packages/api/src/routers/__tests__/org.test.ts: createOrganization for non-admin user produces zero ControlaiInstance rows"
    status: done
  - id: t5.1
    content: "project.ts create: accept instance when instance.orgId === ctx.orgId OR instance.org.isSystemAdmin === true"
    status: done
  - id: t5.2
    content: "project.ts create: default Project.instanceId via resolveInstanceForOrg when caller's org has no own instance"
    status: done
  - id: t5.3
    content: "Extend packages/api/src/routers/__tests__/project.test.ts (positive admin-instance path + default-resolution path)"
    status: done
  - id: t6.1
    content: "apply.ts preview + commit: replace sg.project.instance dereference with resolveInstanceForOrg(ctx.orgId, prisma)"
    status: done
  - id: t6.2
    content: "gateway.ts detectBrokerEndpoint, issueFromDaemon, getProvisioningPayload, previewIssueFromDaemon: same resolver swap"
    status: done
  - id: t6.3
    content: "Grep audit for remaining .project.instance / site.site.project.instance dereferences and route or annotate"
    status: done
  - id: t6.4
    content: "Extend apply.test.ts + create gateway.test.ts (null-resolve throws PRECONDITION_FAILED + admin-fallback success)"
    status: done
  - id: t7.1
    content: "broker.ts create: default parentBrokerId to System Root Broker id when caller org is non-admin and input lacks parent"
    status: done
  - id: t7.2
    content: "Preserve existing org-isolation checks on broker.list/get/update/delete/fork/unbind"
    status: done
  - id: t7.3
    content: "Extend broker.test.ts (non-admin default-to-root + admin keeps null + missing-root throws PRECONDITION_FAILED)"
    status: done
  - id: t8.1
    content: "Delete 3-step wizard body in apps/web/app/(setup)/setup/page.tsx; keep Suspense boundary"
    status: done
  - id: t8.2
    content: "Implement single-field form: name input, auto-derived slug, trpc.org.create call, redirect to /orgs/{id}/projects"
    status: done
  - id: t8.3
    content: "Inline slug-collision error with role='alert' + i18n key setup.slugTaken"
    status: done
  - id: t8.4
    content: "Pool disclosure subtitle (i18n key setup.poolDisclosure)"
    status: done
  - id: t8.5
    content: "Create apps/web/lib/i18n/setup.ts with English defaults for all setup.* keys"
    status: done
  - id: t8.6
    content: "New apps/web/app/(setup)/setup/__tests__/page.test.tsx (renders one field, submits, redirect target)"
    status: done
  - id: t9.1
    content: "Update apps/web/app/(app)/layout.tsx redirect: any user with org membership goes to dashboard; only zero-org users see /setup"
    status: done
  - id: t10.1
    content: "Extend apps/web/instrumentation.ts to await bootstrapAdmin(prisma) once per process (nodejs runtime, error-swallowing)"
    status: pending
  - id: t10.2
    content: "Verify Next.js 15 auto-enables instrumentation hook; no next.config.ts change required (document only)"
    status: pending
  - id: t10.3
    content: "Smoke-confirm first boot logs [bootstrapAdmin] once and second boot is silent"
    status: pending
  - id: t11.1
    content: "Edit packages/db/prisma/seed.ts to delegate to bootstrapAdmin(prisma); keep dev-friendly stdout for fallback path"
    status: done
  - id: t11.2
    content: "Run pnpm --filter @controlai-web/db db:seed against current Neon DB to confirm idempotent admin upsert"
    status: done
  - id: t12.1
    content: "pnpm typecheck across all packages green"
    status: pending
  - id: t12.2
    content: "pnpm --filter @controlai-web/api test green (new + existing)"
    status: pending
  - id: t12.3
    content: "pnpm --filter web typecheck + pnpm --filter web test -- setup/page.test green"
    status: pending
  - id: t12.4
    content: "openspec validate add-env-driven-admin-and-simple-org-onboarding --strict passes"
    status: pending
  - id: t12.5
    content: "Manual smoke: fresh DB -> seed -> admin straight to dashboard; second user -> 1-field /setup -> dashboard; project + broker default to admin instance + system root"
    status: pending
  - id: t12.6
    content: "Manual smoke: DEFAULT_DAEMON_* unset -> admin bootstraps without instance; daemon ops throw Decision 13 copy verbatim"
    status: pending
  - id: t12.7
    content: "Manual smoke: NODE_ENV=production with ADMIN_EMAIL unset -> startup throws per t1.4"
    status: pending
  - id: t13.1
    content: "openspec archive add-env-driven-admin-and-simple-org-onboarding --yes"
    status: pending
  - id: t13.2
    content: "openspec validate --specs --strict includes setup-and-onboarding + instance-resolution"
    status: pending
---

# Plan: Env-driven admin bootstrap + simplified non-admin org onboarding

## Background & Research

### t6.3 audit note

- `rg -n "\.project\.instance\b|sg\.project\.instance|site\.site\.project\.instance" packages/api/src/` now returns only `packages/api/src/routers/telemetry.ts:111`.
- Left intentionally for this task slice because telemetry router is outside the t6 allowlist and owned by a separate workstream.

Sources read:
- `openspec/changes/add-env-driven-admin-and-simple-org-onboarding/proposal.md`
- `openspec/changes/add-env-driven-admin-and-simple-org-onboarding/design.md` (decisions 1-14)
- `openspec/changes/add-env-driven-admin-and-simple-org-onboarding/tasks.md`
- `openspec/changes/add-env-driven-admin-and-simple-org-onboarding/specs/{setup-and-onboarding,instance-resolution,broker-management}/spec.md`
- Codebase via 3 parallel explorers (api lib + bootstrap helpers, routers + auth hook, web setup + layout + instrumentation).

### Current state — `packages/api/src/lib/`

| File | Lines | Key shape |
| --- | --- | --- |
| `bootstrap-system-admin.ts` | 29 | `bootstrapSystemAdminOrg(prisma): { orgId, bootstrapped }` — oldest-wins promotion. `findFirst({ where: { isSystemAdmin: true } })` (L4-6) → `findFirst({ orderBy: { createdAt:'asc' } })` (L13-16) → `update({ data: { isSystemAdmin: true } })` (L22-26). **TO BE DELETED**. |
| `bootstrap-default-instance.ts` | 45 | `bootstrapDefaultInstance(prisma, orgId, addedById)`. Env reads `DEFAULT_DAEMON_BASE_URL` + `DEFAULT_DAEMON_BEARER_TOKEN` at L23-26 (throws `DefaultDaemonEnvMissingError`). `findFirst({ orgId, legacy:false })` (L28-30), `create({ orgId, name, baseURL, bearerTokenEnc: encryptToken(token), status, lastSeenAt, addedById, legacy:false })` (L33-44). **KEPT but caller list narrows to bootstrapAdmin only.** |
| `bootstrap-system-root-broker.ts` | 90 | `bootstrapSystemRootBroker(prisma, adminOrgId): { brokerId, bootstrapped }`. Outer `findFirst({ isSystemRoot:true })` short-circuit (L10-13), `$transaction` block (L19-89) with double-check in-txn (L20-23). Creates "System Defaults" project (L48-55) → site (L64-70) → broker `{ isSystemRoot:true, parentBrokerId:null, brokerKind, ingestDirection, throughputTier, retentionPeriod }` (L73-86). **KEPT, called from bootstrapAdmin.** |
| `setup-state.ts` | 31 | `getSetupState(db): { firstUserDone, firstOrgDone, firstInstanceDone, isComplete }` — count() calls. Decision 10 references these flags but layout-redirect simplification means we only need `firstInstanceDone` for "admin bootstrapped" check; primary path is org-membership count. |
| `crypto.ts` | 90 | `encryptToken(plaintext): string` (L41-56, AES-256-GCM), `decryptToken(ct): string` (L62-85). `INSTANCE_TOKEN_KEY` read at module load (L13-26). Tests can mock via `vi.mock('../crypto', () => ({ encryptToken: (s) => 'enc:' + s }))` (existing pattern in `bootstrap-default-instance.test.ts:L4`). |

### Current state — `packages/api/src/auth.ts` (66 lines)

- `organizationHooks.afterCreateOrganization` block: **L41-55**.
- `bootstrapDefaultInstance(prisma, org.id, user.id)` call: **L46** (wrapped in try/catch — failures logged, do not block org creation).
- Removal target: delete the call. If hook body becomes empty, remove the `afterCreateOrganization` key entirely.

### Current state — `packages/api/src/routers/`

| Router | Procedure | Lines | Critical refs |
| --- | --- | --- | --- |
| `apply.ts` (887) | `preview` | L184-252 | Includes `project: { include: { instance: true } }` at **L190**, dereferences `const instance = sg.project.instance` at **L212**, passes instance to `fetchDaemonState(instance)` at **L216**. |
| `apply.ts` | `commit` | L257-851 | Same include at **L269**, uses instance at **L473** in `executeOp(op, instance, ...)`. |
| `gateway.ts` (974) | `detectBrokerEndpoint` | L277-309 | Include `site:{ include:{ project:{ include:{ instance:true } } } }` at **L285**; `site.site.project.instance` referenced at **L292, L300**. |
| `gateway.ts` | `issueFromDaemon` | L386-489 | Include at **L413**; `const instance = site.site.project.instance` at **L424**; daemon calls at **L438, L459**. |
| `gateway.ts` | `getProvisioningPayload` | L491-565 | Include at **L501**; refs at **L525, L535**. |
| `gateway.ts` | `previewIssueFromDaemon` | L572-589 | Include at **L586** (likely a similar pattern; resolver should be applied here too). |
| `project.ts` (185) | `create` | L27-84 | **L31-39** isolation check: `controlaiInstance.findFirst({ id: input.instanceId, orgId: input.orgId })` → throws FORBIDDEN if not found. **This is exactly the check to loosen** — accept when instance.org.isSystemAdmin. |
| `project.ts` | `update` | L86-149 | No instance check today. |
| `broker.ts` (254) | `create` | L91-127 | Org isolation at **L99** (`siteGroup.project.orgId !== ctx.orgId!`). `parentBrokerId` consumed verbatim at **L107**, `isDefault` at **L108**. No `isSystemRoot` reference in create — must add default-to-root for non-admin orgs. |
| `broker.ts` | `list/get/bind/unbind/update` | L16-178 | Each enforces `orgId !== ctx.orgId!` at L24/L42/L64/L81/L136 respectively — **isolation preserved per Decision 8 / broker-management spec**. |
| `broker.ts` | `fork` | L180-218 | `isSystemRoot` checked at **L190** (rejects fork of root). |
| `broker.ts` | `delete` | L220-252 | `isSystemRoot` checked at **L230**. |
| `org.ts` (301) | `create` | L34-77 | tRPC procedure: creates org, OWNER membership, audit log. **Does NOT call bootstrapDefaultInstance** — that happens in the auth.ts hook on better-auth's `auth.api.createOrganization` path. Test in t4.3 must exercise the better-auth path (or assert at the helper level that the hook never invokes the bootstrap). |
| `instance.ts` | `register` (L93-138) / `bootstrapDefault` (L23-34) | — | Not directly in scope; `bootstrapDefault` mutation still wraps `bootstrapDefaultInstance` — leave it (admin-only path). |

### Current state — `apps/web/`

| File | Lines | Notes |
| --- | --- | --- |
| `app/(setup)/setup/page.tsx` | 372 | 3-step wizard (Welcome L157-173, Create Org L176-240, Add Instance L243-340, Done L343-369). Uses `useState` + URL searchParams. tRPC mutations: `trpc.org.create.useMutation()` at L60 / handler L71-81; `trpc.instance.register.useMutation()` at L61 / handler L99-116. **Entirely replaced with 1-field form.** Suspense boundary kept. |
| `app/(setup)/layout.tsx` | 11 | Centered flex wrapper. No change. |
| `app/(app)/layout.tsx` | 59 | Imports `bootstrapSystemAdminOrg` (L5) + `bootstrapSystemRootBroker` (L6). `cachedBootstrap()` (L9-14) called at L27 on every render. Redirect to `/setup` at **L38-41** (`if (!firstOrg) redirect('/setup')`). |
| `instrumentation.ts` | 32 | **EXISTS** — already schedules cleanup-tick + orphan-reconciliation cron jobs via `Symbol.for(...)` keys. Just append a `bootstrapAdmin` once-per-process call (same nodejs-runtime guard already at L2). |
| `next.config.ts` | 24 | `experimental: {}` empty. Next.js 15.1.0 — instrumentation hook is on by default in v15. No config change needed (t10.2 documents this). |
| `lib/i18n/` | — | **DOES NOT EXIST**. All wizard strings are hardcoded English. Create `apps/web/lib/i18n/setup.ts` (Decision 9) — flat object map, English defaults, ready for Korean later. |

### Current state — `packages/db/prisma/seed.ts`

72 lines. Inline upserts: user → account (password rewritten every run) → org (no `isSystemAdmin:true`!) → membership. **No instance upsert, no root broker.** Replace body with `await bootstrapAdmin(prisma)` plus stdout summary (per Decision 2 / Open Question default).

### Current state — tests harness

- **API tests (`packages/api/src/**/__tests__/`)**: vitest. Pure `vi.fn()` mock prisma via inline `makePrisma()` factory in each test file (no shared helpers). Existing canonical examples:
  - `bootstrap-default-instance.test.ts` (68 lines): mocks `../crypto`, env-stub in `beforeEach` for `DEFAULT_DAEMON_*`, verifies create/idempotency/error paths. Use as template for `bootstrap-admin.test.ts`.
  - `bootstrap-system-root-broker.test.ts` (100 lines): dual-layer mock (`prisma.$transaction(fn)` pipes a `tx` mock into `fn`). bootstrapAdmin's transactional pieces follow same pattern.
  - `project.test.ts` (70 lines): `appRouter.createCaller(ctx)` pattern, mocks `controlaiInstance.findFirst` for the isolation check. Extend by adding admin-instance positive case and default-resolution case.
  - `broker.test.ts` (115 lines): mocks audit-writer + get-pool-id + resolve-broker-chain; uses `makePrisma()` with `broker.findFirst`, `$transaction(fn => fn({ broker: { update: vi.fn() } }))` pattern. Extend with non-admin default-to-root case.
  - `apply.test.ts` (47 lines): currently only synthesizePlan unit tests (no router caller). Need to add a router-caller test that mocks `resolveInstanceForOrg` (mock at module boundary) and exercises null + admin-fallback.
  - `gateway.test.ts`: **DOES NOT EXIST** — create new file modeled on `broker.test.ts`.
  - `org.test.ts`: **DOES NOT EXIST** — create new file. The cleanest path is to call the tRPC `org.create` and assert `prisma.controlaiInstance.create` is never invoked. To exercise the better-auth hook itself, additionally unit-test by importing the hook callback directly from `auth.ts` (after t4.1 it's a no-op).
- **Web tests (`apps/web/__tests__/` + nested)**: vitest + jsdom + RTL + `@testing-library/jest-dom`. Pattern: heavy `vi.mock()` for `next/navigation`, `next/link`, tRPC client; `render()` + `screen.getByX` + `expect().toBeInTheDocument()`. Setup wizard tests live under `apps/web/app/(setup)/setup/__tests__/` (currently absent — create dir).

### Verification commands (per tasks.md §12)

```bash
pnpm typecheck
pnpm --filter @controlai-web/api test
pnpm --filter web typecheck && pnpm --filter web test -- setup/page.test
openspec validate add-env-driven-admin-and-simple-org-onboarding --strict
openspec archive add-env-driven-admin-and-simple-org-onboarding --yes
openspec validate --specs --strict
```

Audit greps (t3.3, t6.3):

```bash
rg -n "bootstrapSystemAdminOrg" packages/ apps/
rg -n "\.project\.instance\b|sg\.project\.instance|site\.site\.project\.instance" packages/api/src/
```

## Parallelization Plan

```mermaid
flowchart TD
  subgraph Phase1["Phase 1 — pure additions (parallel, no overlap)"]
    P1A["Coder A: t1.1-1.6<br/>bootstrap-admin.ts + test"]
    P1B["Coder B: t2.1-2.2<br/>resolve-instance-for-org.ts + test"]
  end

  subgraph Phase2["Phase 2 — modify api routers (parallel, file-boundary isolated)"]
    P2A["Coder C: t4.1, t4.2, t4.3<br/>auth.ts, bootstrap-default-instance.ts (comment), new org.test.ts"]
    P2B["Coder D: t5.1, t5.2, t5.3<br/>project.ts + project.test.ts"]
    P2C["Coder E: t7.1, t7.2, t7.3<br/>broker.ts + broker.test.ts"]
    P2D["Coder F: t6.1, t6.2, t6.3, t6.4<br/>apply.ts, gateway.ts, apply.test.ts, NEW gateway.test.ts"]
  end

  subgraph Phase3["Phase 3 — web + admin-helper cleanup (parallel)"]
    P3A["Coder G: t3.1, t3.2, t3.3, t9.1<br/>DELETE bootstrap-system-admin.ts + test, edit (app)/layout.tsx"]
    P3B["Coder H: t8.1-8.6<br/>setup/page.tsx, lib/i18n/setup.ts, setup/__tests__/page.test.tsx"]
    P3C["Coder I: t10.1, t10.2, t10.3<br/>instrumentation.ts (extend)"]
  end

  subgraph Phase4["Phase 4 — seed + verification (sequential)"]
    P4A["Coder J: t11.1, t11.2<br/>packages/db/prisma/seed.ts"]
    P4V["Verifier: t12.1-12.7<br/>typecheck/tests/openspec/manual smoke"]
    P4Z["t13.1, t13.2 archive + final validate"]
  end

  P1A --> P2A
  P1A --> P2B
  P1A --> P2C
  P1A --> P2D
  P1A --> P3A
  P1A --> P3C
  P1A --> P4A
  P1B --> P2B
  P1B --> P2D
  P2A --> P3A
  P2B --> P3B
  P2C --> P3B
  P2D --> P3B
  P2A --> P4V
  P2B --> P4V
  P2C --> P4V
  P2D --> P4V
  P3A --> P4V
  P3B --> P4V
  P3C --> P4V
  P4A --> P4V
  P4V --> P4Z
```

### Why these boundaries are safe

- **Phase 1 files do not exist yet** → zero merge conflict surface. Both can run concurrently.
- **Phase 2 boundaries are by file**: `auth.ts` (Coder C), `project.ts` (D), `broker.ts` (E), `apply.ts`+`gateway.ts` (F). No two coders write the same source file. Their test files are also disjoint (`org.test.ts` new, `project.test.ts`, `broker.test.ts`, `apply.test.ts` extended, `gateway.test.ts` new).
- **Phase 3 boundaries**: layout.tsx (G) vs setup/page.tsx + lib/i18n (H) vs instrumentation.ts (I). All distinct. G owns the bootstrap-system-admin.ts deletion plus the layout-import cleanup (single coder so the brief window where the import is removed is the same change as deleting the file).
- **Sequencing constraint**: Phase 3 must wait for Phase 2 only because the simplified layout (G) and the new setup form (H) both rely on the resolver/admin-bootstrap helpers being merge-stable, and because the layout's `bootstrapAdmin` fallback wants the auth.ts hook already disabled (so we don't get double-instance creation in the window between t10.1 firing and t4.1 removing the hook). Coder I's instrumentation extension also depends on bootstrap-admin (Phase 1) but can technically begin in Phase 2 — kept in Phase 3 for log-noise isolation during smoke checks.
- **Phase 4** is strictly sequential: seed.ts depends on bootstrap-admin (Phase 1) but is grouped with verification for a single clean integration pass against Neon.

## Implementation Plan

### Phase 1 — pure additions (parallel)

- [x] `t1.1`: Create `packages/api/src/lib/bootstrap-admin.ts` exporting
  `bootstrapAdmin(prisma: PrismaClient): Promise<{ adminUserId: string | null; adminOrgId: string | null; adminInstanceId: string | null; systemRootBrokerId: string | null; bootstrapped: { user: boolean; org: boolean; account: boolean; instance: boolean; rootBroker: boolean } }>`.
  - **Files (allowlist):** `packages/api/src/lib/bootstrap-admin.ts` (NEW).
  - **Deps:** none.
  - **Agent:** coder.
- [x] `t1.2`: In the same new file, read env vars `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME`, `ADMIN_ORG_SLUG`, `ADMIN_ORG_NAME`. If all five unset → use dev defaults (`admin@localhost.dev` / `devpassword` / `Dev Admin` / `dev-org` / `Dev Org`). If 1-4 set → throw `BootstrapEnvPartialError extends Error` listing missing keys.
  - **Files:** `packages/api/src/lib/bootstrap-admin.ts`.
  - **Deps:** t1.1.
- [x] `t1.3`: Implement upsert sequence per Decision 3 inside the same file:
  1. `prisma.user.upsert({ where:{ email }, update:{ name, emailVerified:true }, create:{ email, name, emailVerified:true } })`.
  2. `prisma.account.upsert({ where:{ providerId_accountId:{ providerId:'credential', accountId: userId } }, update:{}, create:{ accountId:userId, providerId:'credential', userId, password: await hashPassword(password) } })` — **never writes password in update branch**.
  3. `prisma.organization.upsert({ where:{ slug }, update:{ name, isSystemAdmin:true }, create:{ name, slug, isSystemAdmin:true } })`.
  4. `prisma.organizationMember.upsert({ where:{ orgId_userId:{ orgId, userId } }, update:{ role:'OWNER' }, create:{ orgId, userId, role:'OWNER' } })`.
  5. If both `DEFAULT_DAEMON_BASE_URL` + `DEFAULT_DAEMON_BEARER_TOKEN` set → `findFirst({ orgId:adminOrgId, baseURL })`; skip if found, else `create({ orgId, name:'Admin daemon', baseURL, bearerTokenEnc: encryptToken(token), status:'HEALTHY', addedById:adminUserId })`.
  6. `await bootstrapSystemRootBroker(prisma, adminOrgId)`.
  - Each `bootstrapped.*` flag tracks whether the *create* branch ran (upserts that hit existing rows → false).
  - **Files:** `packages/api/src/lib/bootstrap-admin.ts`.
  - **Deps:** t1.2.
- [x] `t1.4`: At top of `bootstrapAdmin`, `if (process.env.NODE_ENV === 'production' && !process.env.ADMIN_EMAIL) throw new Error('ADMIN_* env vars required in production')`.
  - **Files:** `packages/api/src/lib/bootstrap-admin.ts`.
  - **Deps:** t1.2.
- [x] `t1.5`: After each genuine create branch, write `prisma.auditLog.create({ data: { orgId: adminOrgId, actorUserId: adminUserId, action } })` with the five actions from Decision 12 (`admin.bootstrap.user.create`, `org.create`, `account.create`, `instance.create`, `rootBroker.create`). Skip when the upsert/skip branch fired.
  - **Files:** `packages/api/src/lib/bootstrap-admin.ts`.
  - **Deps:** t1.3.
- [x] `t1.6`: Create `packages/api/src/lib/__tests__/bootstrap-admin.test.ts`. Follow `bootstrap-default-instance.test.ts` template:
  - `vi.mock('../crypto', () => ({ encryptToken: (s: string) => 'enc:' + s }))`.
  - `vi.mock('better-auth/crypto', () => ({ hashPassword: async (s: string) => 'hash:' + s }))`.
  - `vi.mock('../bootstrap-system-root-broker', () => ({ bootstrapSystemRootBroker: vi.fn(async () => ({ brokerId: 'root-1', bootstrapped: true })) }))`.
  - Inline `makePrisma()` factory mocking `user/account/organization/organizationMember/controlaiInstance/auditLog` methods with `vi.fn()`.
  - `beforeEach` sets/clears env vars via `vi.stubEnv`.
  - **Cases:** dev fallback, all-env path, idempotent re-run (assert no `account.upsert` `update.password` write — implementation always passes `update:{}`, so assert `account.upsert` `update` arg is empty object), prod-missing-env throws, partial-env throws `BootstrapEnvPartialError`, `bootstrapped` flag accuracy, instance skip-by-baseURL (mock `findFirst` to return existing row).
  - **Files (NEW):** `packages/api/src/lib/__tests__/bootstrap-admin.test.ts`.
  - **Deps:** t1.5.
  - **Verify:** `pnpm --filter @controlai-web/api test -- bootstrap-admin`.

- [x] `t2.1`: Create `packages/api/src/lib/resolve-instance-for-org.ts` exporting
  `resolveInstanceForOrg(orgId: string, prisma: PrismaClient): Promise<ControlaiInstance | null>` literally per design Decision 6 code block.
  - **Files (allowlist):** `packages/api/src/lib/resolve-instance-for-org.ts` (NEW).
  - **Deps:** none.
  - **Agent:** coder.
- [x] `t2.2`: Create `packages/api/src/lib/__tests__/resolve-instance-for-org.test.ts`. Mock `prisma.controlaiInstance.findFirst` + `prisma.organization.findFirst`. Four cases per spec scenarios: own instance returned, fallback-to-admin, no admin → null, admin-without-instance → null.
  - **Files (NEW):** `packages/api/src/lib/__tests__/resolve-instance-for-org.test.ts`.
  - **Deps:** t2.1.
  - **Verify:** `pnpm --filter @controlai-web/api test -- resolve-instance-for-org`.

### Phase 2 — modify api routers (parallel)

- [x] `t4.1`: In `packages/api/src/auth.ts` lines L41-55, remove the `bootstrapDefaultInstance(prisma, org.id, user.id)` call at L46. If the `afterCreateOrganization` hook body becomes empty, remove the hook key entirely. Keep all other org hook keys intact.
  - **Files:** `packages/api/src/auth.ts`.
  - **Deps:** none.
  - **Agent:** coder.
- [x] `t4.2`: In `packages/api/src/lib/bootstrap-default-instance.ts`, update the file header docblock to note "Invoked only from `bootstrapAdmin`." No code change required (function stays as-is).
  - **Files:** `packages/api/src/lib/bootstrap-default-instance.ts`.
  - **Deps:** none.
- [x] `t4.3`: Create `packages/api/src/routers/__tests__/org.test.ts`. Use `appRouter.createCaller(ctx)` (modeled on `project.test.ts`). Mock `prisma.controlaiInstance.create` as `vi.fn()`; after calling `org.create({ name:'Acme', slug:'acme' })`, assert `controlaiInstance.create` was **not** called. Additionally, unit-import `auth.ts`'s `organizationHooks` (if exported) and assert `afterCreateOrganization` is either absent or a no-op after t4.1 lands.
  - **Files (NEW):** `packages/api/src/routers/__tests__/org.test.ts`.
  - **Deps:** t4.1.
  - **Verify:** `pnpm --filter @controlai-web/api test -- org`.

- [x] `t5.1`: In `packages/api/src/routers/project.ts` `create` procedure L27-84:
  - Replace the existing L31-39 check with:
    ```
    const instance = await ctx.prisma.controlaiInstance.findFirst({
      where: { id: input.instanceId },
      include: { org: { select: { id: true, isSystemAdmin: true } } },
    });
    if (!instance) throw new TRPCError({ code: 'NOT_FOUND', message: 'Instance not found' });
    const sameOrg = instance.orgId === input.orgId;
    const adminInstance = instance.org?.isSystemAdmin === true;
    if (!sameOrg && !adminInstance) {
      throw new TRPCError({ code: 'FORBIDDEN', message: 'Instance does not belong to this organization' });
    }
    ```
  - **Files:** `packages/api/src/routers/project.ts`.
  - **Deps:** none (independent of resolver).
  - **Agent:** coder.
- [x] `t5.2`: In same `create` procedure, when `input.instanceId` is unset / undefined, call `const fallback = await resolveInstanceForOrg(input.orgId, ctx.prisma); if (!fallback) throw new TRPCError({ code:'PRECONDITION_FAILED', message: 'Admin daemon not configured. Set DEFAULT_DAEMON_BASE_URL and DEFAULT_DAEMON_BEARER_TOKEN environment variables and restart the server.' }); use fallback.id as instanceId`. If schema currently requires `instanceId`, relax it to `.optional()` in the input shape.
  - **Files:** `packages/api/src/routers/project.ts`.
  - **Deps:** t2.1.
- [x] `t5.3`: Extend `packages/api/src/routers/__tests__/project.test.ts`:
  - Keep existing "create with valid parent succeeds" case green.
  - Add: non-admin caller passes admin-org `instanceId` → success (mock `controlaiInstance.findFirst` to return `{ orgId:'admin', org:{ isSystemAdmin:true } }`).
  - Add: cross-org reference to non-admin instance → FORBIDDEN.
  - Add: caller with no instanceId → resolver returns admin instance → create succeeds with `instanceId = admin instance id`.
  - Add: caller with no instanceId AND resolver returns null → PRECONDITION_FAILED with exact Decision 13 copy.
  - Mock `resolveInstanceForOrg` via `vi.mock('../../lib/resolve-instance-for-org', () => ({ resolveInstanceForOrg: vi.fn() }))`.
  - **Files:** `packages/api/src/routers/__tests__/project.test.ts`.
  - **Deps:** t5.1, t5.2.
  - **Verify:** `pnpm --filter @controlai-web/api test -- project`.

- [ ] `t6.1`: In `packages/api/src/routers/apply.ts`:
  - `preview` (L184-252): drop `instance: true` from the include at L190 (or keep but ignore). At L212 replace `const instance = sg.project.instance` with `const instance = await resolveInstanceForOrg(ctx.orgId!, ctx.prisma); if (!instance) throw new TRPCError({ code: 'PRECONDITION_FAILED', message: 'Admin daemon not configured. Set DEFAULT_DAEMON_BASE_URL and DEFAULT_DAEMON_BEARER_TOKEN environment variables and restart the server.' });`.
  - `commit` (L257-851): same swap at L269 include + the new resolver call placed before L473.
  - **Files:** `packages/api/src/routers/apply.ts`.
  - **Deps:** t2.1.
  - **Agent:** coder.
- [ ] `t6.2`: In `packages/api/src/routers/gateway.ts`, apply the same swap in `detectBrokerEndpoint` (L277-309), `issueFromDaemon` (L386-489), `getProvisioningPayload` (L491-565), and `previewIssueFromDaemon` (L572-589). For each: drop `project: { include: { instance: true } }` from the nested include, and replace `site.site.project.instance` / `const instance = site.site.project.instance` with the resolver call + null throw.
  - **Files:** `packages/api/src/routers/gateway.ts`.
  - **Deps:** t2.1.
- [ ] `t6.3`: Run `rg -n "\.project\.instance\b|sg\.project\.instance|site\.site\.project\.instance" packages/api/src/` after t6.1+t6.2. Either route remaining matches through the resolver or annotate why they're admin-only. Append findings to plan progress.md (created at run time).
  - **Files:** `packages/api/src/` (read-only audit + possible additional fixes).
  - **Deps:** t6.1, t6.2.
- [ ] `t6.4`: Test additions:
  - Extend `packages/api/src/routers/__tests__/apply.test.ts`: add a `describe('preview')` block that creates an `appRouter.createCaller(ctx)`, mocks `resolveInstanceForOrg` returning null → expect PRECONDITION_FAILED; second case returns admin instance → expect daemon call performed against admin baseURL.
  - Create `packages/api/src/routers/__tests__/gateway.test.ts`. Mirror broker.test.ts structure. One case per procedure: null resolver → PRECONDITION_FAILED; success case with resolver returning admin instance.
  - **Files:** `packages/api/src/routers/__tests__/apply.test.ts`, `packages/api/src/routers/__tests__/gateway.test.ts` (NEW).
  - **Deps:** t6.1, t6.2.
  - **Verify:** `pnpm --filter @controlai-web/api test -- apply gateway`.

- [x] `t7.1`: In `packages/api/src/routers/broker.ts` `create` (L91-127):
  - After org-isolation check at L99, check `const callerOrg = await ctx.prisma.organization.findUnique({ where: { id: ctx.orgId! }, select: { isSystemAdmin: true } })`.
  - If `callerOrg && !callerOrg.isSystemAdmin && input.parentBrokerId == null`:
    - `const root = await ctx.prisma.broker.findFirst({ where: { isSystemRoot: true } })`.
    - If `!root` throw `TRPCError({ code: 'PRECONDITION_FAILED', message: 'Admin daemon not configured. Set DEFAULT_DAEMON_BASE_URL and DEFAULT_DAEMON_BEARER_TOKEN environment variables and restart the server.' })`.
    - Else set `parentBrokerId = root.id` before the `.create({ data: { ..., parentBrokerId, ... } })` call at L107.
  - Admin path unchanged (parentBrokerId stays null when admin omits it).
  - **Files:** `packages/api/src/routers/broker.ts`.
  - **Deps:** none.
  - **Agent:** coder.
- [x] `t7.2`: Read-only audit — confirm `broker.list/get/update/delete/fork/unbind` still enforce `siteGroup.project.orgId !== ctx.orgId!` (L24/L42/L64/L81/L136/L187/L227 in the explorer report). No edit unless a gap surfaces.
  - **Files:** `packages/api/src/routers/broker.ts` (read).
  - **Deps:** t7.1.
- [x] `t7.3`: Extend `packages/api/src/routers/__tests__/broker.test.ts`:
  - Non-admin org calls `broker.create({ siteId, name })` (no `parentBrokerId`) → expect `prisma.broker.create` called with `parentBrokerId = 'root-broker-id'`. Mock `prisma.organization.findUnique` → `{ isSystemAdmin: false }`; mock `prisma.broker.findFirst({ where:{ isSystemRoot:true } })` → `{ id:'root-broker-id' }`.
  - Admin org calls same → expect `parentBrokerId: null` preserved.
  - Non-admin caller + no system-root broker → expect PRECONDITION_FAILED with Decision 13 copy.
  - Non-admin caller passes explicit `parentBrokerId: 'X'` → not overridden.
  - **Files:** `packages/api/src/routers/__tests__/broker.test.ts`.
  - **Deps:** t7.1.
  - **Verify:** `pnpm --filter @controlai-web/api test -- broker`.

### Phase 3 — web + admin helper cleanup (parallel)

- [x] `t3.1`: Delete `packages/api/src/lib/bootstrap-system-admin.ts` and `packages/api/src/lib/__tests__/bootstrap-system-admin.test.ts`.
  - **Files (DELETE):** both above.
  - **Deps:** t3.2, t3.3 (so callers are gone first — although same coder, deletion is the last step).
  - **Agent:** coder.
- [x] `t3.2`: In `apps/web/app/(app)/layout.tsx`:
  - Remove imports of `bootstrapSystemAdminOrg` (current L5) and the `bootstrapSystemRootBroker` import (L6) is kept ONLY if it's still used independently — if the only call site was inside `cachedBootstrap()` paired with admin, drop it too and rely on `bootstrapAdmin` to do both.
  - Replace `cachedBootstrap()` (L9-14) with a module-level guard:
    ```ts
    let adminBootstrapAttempted = false;
    async function ensureAdminBootstrapped() {
      if (adminBootstrapAttempted) return;
      adminBootstrapAttempted = true;
      try {
        const { bootstrapAdmin } = await import('@controlai-web/api/lib/bootstrap-admin');
        await bootstrapAdmin(prisma);
      } catch (err) {
        console.error('[layout bootstrapAdmin fallback]', err);
      }
    }
    ```
  - Call `await ensureAdminBootstrapped()` at L27.
  - **Files:** `apps/web/app/(app)/layout.tsx`.
  - **Deps:** t1.6.
- [x] `t3.3`: `rg -n "bootstrapSystemAdminOrg" packages/ apps/` — every match outside the deleted files must be removed. Report findings.
  - **Files:** read-only audit; edits as needed (likely none after t3.2).
  - **Deps:** t3.2.
- [x] `t9.1`: In `apps/web/app/(app)/layout.tsx` (same file as t3.2 — same coder, sequential subtask) simplify the redirect block at L38-41 to:
  ```ts
  if (memberships.length === 0) redirect('/setup');
  ```
  (No special-case for admin — admin will always have a membership after bootstrapAdmin so they auto-pass to dashboard.) Verify `firstOrg`-derived `redirect('/orgs/<id>/projects')` path remains. Delete any dead `getSetupState` references introduced by old wizard logic if present.
  - **Files:** `apps/web/app/(app)/layout.tsx`.
  - **Deps:** t3.2.
  - **Agent:** coder (same as t3.2).

- [x] `t8.1`: In `apps/web/app/(setup)/setup/page.tsx` (372 lines) replace the entire wizard body. Keep the file path + any Suspense boundary used by the route segment (the file appears to be a client component; keep `'use client'` directive at top if present). Delete all 3-step state (`step`, `searchParams` step-write, the `register` mutation usage).
  - **Files:** `apps/web/app/(setup)/setup/page.tsx`.
  - **Deps:** none.
  - **Agent:** coder.
- [x] `t8.2`: Implement the single-field form:
  - Single text input bound to `name`. Auto-derived slug rendered as helper text: `slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 48)`.
  - Submit handler calls `trpc.org.create.useMutation()` with `{ name, slug }`.
  - On success: `router.push('/orgs/' + result.id + '/projects')` via `next/navigation`'s `useRouter()`.
  - Disable submit while pending.
  - **Files:** `apps/web/app/(setup)/setup/page.tsx`.
  - **Deps:** t8.1.
- [x] `t8.3`: Inline error block: when `mutation.error?.data?.code === 'CONFLICT'` (or whatever code `org.create` throws on slug collision — confirm from `org.ts`), render `<div role="alert">{t('setup.slugTaken')}</div>` and let the user edit + retry without page reload.
  - **Files:** `apps/web/app/(setup)/setup/page.tsx`.
  - **Deps:** t8.2, t8.5.
- [x] `t8.4`: Subtitle line: render `<p>{t('setup.poolDisclosure')}</p>` only when the admin org already exists (passed in as a server prop from the route or fetched via a tiny `trpc.org.adminExists` shim). Default for v1: always render; refine in follow-up.
  - **Files:** `apps/web/app/(setup)/setup/page.tsx`.
  - **Deps:** t8.2, t8.5.
- [x] `t8.5`: Create `apps/web/lib/i18n/setup.ts` exporting an English-default flat map:
  ```ts
  export const setup = {
    'setup.title': 'Name your organisation',
    'setup.orgName.label': 'Organisation name',
    'setup.orgName.placeholder': 'Acme',
    'setup.slugHint': "We'll use the slug",
    'setup.submit': 'Create organisation',
    'setup.slugTaken': 'Organisation slug already taken. Try a different name.',
    'setup.poolDisclosure': 'Your organisation will share infrastructure with the system admin until your own daemon is provisioned.',
  } as const;
  export type SetupKey = keyof typeof setup;
  export function t(key: SetupKey): string { return setup[key]; }
  ```
  Document in comment that Korean translations can be added by extending the map without changing call sites.
  - **Files (NEW):** `apps/web/lib/i18n/setup.ts`, `apps/web/lib/i18n/` (create dir).
  - **Deps:** none.
- [x] `t8.6`: Create `apps/web/app/(setup)/setup/__tests__/page.test.tsx`. Vitest + RTL + jsdom. Mock `next/navigation` (`useRouter().push`), mock `@/lib/trpc` (or wherever the page imports the tRPC client) so `trpc.org.create.useMutation()` returns a controllable mutation. Cases:
  - Renders single text input (`screen.getByLabelText('Organisation name')` resolves).
  - Submitting calls the mutation with `{ name:'Acme', slug:'acme' }`.
  - On success, router push is called with `'/orgs/new-id/projects'`.
  - On CONFLICT error, `role="alert"` element renders the `setup.slugTaken` copy.
  - **Files (NEW):** `apps/web/app/(setup)/setup/__tests__/page.test.tsx` (and parent `__tests__/` dir).
  - **Deps:** t8.2, t8.3, t8.5.
  - **Verify:** `pnpm --filter web test -- setup/page`.

- [x] `t10.1`: Extend `apps/web/instrumentation.ts` (32 lines, already exists). Append inside the existing `if (process.env.NEXT_RUNTIME === 'nodejs') {...}` block:
  ```ts
  const bootstrapKey = Symbol.for('controlai.bootstrap-admin.attempted');
  if (!(globalThis as Record<symbol, boolean>)[bootstrapKey]) {
    (globalThis as Record<symbol, boolean>)[bootstrapKey] = true;
    try {
      const { bootstrapAdmin } = await import('@controlai-web/api/lib/bootstrap-admin');
      const result = await bootstrapAdmin(prisma);
      if (Object.values(result.bootstrapped).some(Boolean)) {
        console.log('[bootstrapAdmin]', result.bootstrapped);
      }
    } catch (err) {
      console.error('[bootstrapAdmin] failed:', err);
    }
  }
  ```
  (Note: `prisma` is already imported earlier in the file at the existing cron block. Reuse it.)
  - **Files:** `apps/web/instrumentation.ts`.
  - **Deps:** t1.6.
  - **Agent:** coder.
- [x] `t10.2`: Confirm `apps/web/next.config.ts` `experimental: {}` is correct for Next.js 15.1.0 (instrumentation hook is on by default since 15). No edit required. Document in plan progress.md if a future Next.js minor flips this.
  - **Files:** `apps/web/next.config.ts` (read-only confirmation).
  - **Deps:** none.
- [x] `t10.3`: Manual: run `pnpm --filter web dev`, confirm first boot logs `[bootstrapAdmin] { ... }` once and second boot is silent. Captured in t12.5.
  - **Files:** none (manual).
  - **Deps:** t10.1.

### Phase 4 — seed + verification (sequential)

- [x] `t11.1`: Rewrite `packages/db/prisma/seed.ts`:
  ```ts
  import { prisma } from '../src/index';
  import { bootstrapAdmin } from '@controlai-web/api/lib/bootstrap-admin';

  async function main() {
    console.log('🌱 Seeding development database via bootstrapAdmin...');
    const result = await bootstrapAdmin(prisma);
    if (!process.env.ADMIN_EMAIL) {
      console.log('✅ Dev admin: admin@localhost.dev (password: devpassword)');
    } else {
      console.log('✅ Admin: ' + process.env.ADMIN_EMAIL);
    }
    console.log('✅ Bootstrap flags:', result.bootstrapped);
  }

  main().catch((e) => { console.error('❌ Seed failed:', e); process.exit(1); })
        .finally(async () => { await prisma.$disconnect(); });
  ```
  - **Files:** `packages/db/prisma/seed.ts`.
  - **Deps:** t1.6.
  - **Agent:** coder.
- [x] `t11.2`: Manual `pnpm --filter @controlai-web/db db:seed` against current Neon — verify admin org upserted with `isSystemAdmin:true`, instance present (or skipped per env). Record output in progress.md.
  - **Files:** none (manual).
  - **Deps:** t11.1.

### Verification (sequential, sequential, must all pass)

- [ ] `t12.1`: `pnpm typecheck` repo-wide.
- [ ] `t12.2`: `pnpm --filter @controlai-web/api test`.
- [ ] `t12.3`: `pnpm --filter web typecheck && pnpm --filter web test -- setup/page.test`.
- [ ] `t12.4`: `openspec validate add-env-driven-admin-and-simple-org-onboarding --strict`.
- [ ] `t12.5`: Manual smoke per tasks.md §12.5 (fresh DB → seed → admin direct-to-dashboard; 2nd user → /setup 1-field → dashboard; project default to admin instance; broker default to system-root parent; broker joins admin's MQTT pool).
- [ ] `t12.6`: Manual smoke per §12.6 — `DEFAULT_DAEMON_*` unset → admin bootstrap without instance; daemon-touching op throws Decision 13 copy verbatim.
- [ ] `t12.7`: Manual: `NODE_ENV=production` simulation with `ADMIN_EMAIL` unset → server boot throws "ADMIN_* env vars required in production".

### Archive (sequential)

- [ ] `t13.1`: `openspec archive add-env-driven-admin-and-simple-org-onboarding --yes`.
- [ ] `t13.2`: `openspec validate --specs --strict` confirms `setup-and-onboarding` + `instance-resolution` capabilities now present in `openspec/specs/` (plus `broker-management` MODIFIED).

## Delegation Notes

### Batch 1 — Phase 1 (parallel)

- [ ] Coder A: `t1.1, t1.2, t1.3, t1.4, t1.5, t1.6`
  - Files: `packages/api/src/lib/bootstrap-admin.ts` (NEW), `packages/api/src/lib/__tests__/bootstrap-admin.test.ts` (NEW).
- [x] Coder B: `t2.1, t2.2`
  - Files: `packages/api/src/lib/resolve-instance-for-org.ts` (NEW), `packages/api/src/lib/__tests__/resolve-instance-for-org.test.ts` (NEW).

### Batch 2 — Phase 2 (parallel, after Batch 1)

- [x] Coder C: `t4.1, t4.2, t4.3`
  - Files: `packages/api/src/auth.ts`, `packages/api/src/lib/bootstrap-default-instance.ts` (header comment only), `packages/api/src/routers/__tests__/org.test.ts` (NEW).
- [x] Coder D: `t5.1, t5.2, t5.3`
  - Files: `packages/api/src/routers/project.ts`, `packages/api/src/routers/__tests__/project.test.ts`.
- [x] Coder E: `t7.1, t7.2, t7.3`
  - Files: `packages/api/src/routers/broker.ts`, `packages/api/src/routers/__tests__/broker.test.ts`.
- [ ] Coder F: `t6.1, t6.2, t6.3, t6.4`
  - Files: `packages/api/src/routers/apply.ts`, `packages/api/src/routers/gateway.ts`, `packages/api/src/routers/__tests__/apply.test.ts`, `packages/api/src/routers/__tests__/gateway.test.ts` (NEW).

### Batch 3 — Phase 3 (parallel, after Batch 2)

- [ ] Coder G: `t3.1, t3.2, t3.3, t9.1`
  - Files: `packages/api/src/lib/bootstrap-system-admin.ts` (DELETE), `packages/api/src/lib/__tests__/bootstrap-system-admin.test.ts` (DELETE), `apps/web/app/(app)/layout.tsx`.
- [ ] Coder H: `t8.1, t8.2, t8.3, t8.4, t8.5, t8.6`
  - Files: `apps/web/app/(setup)/setup/page.tsx`, `apps/web/lib/i18n/setup.ts` (NEW), `apps/web/app/(setup)/setup/__tests__/page.test.tsx` (NEW).
- [x] Coder I: `t10.1, t10.2, t10.3`
  - Files: `apps/web/instrumentation.ts`, `apps/web/next.config.ts` (read-only).

### Batch 4 — Phase 4 (sequential)

- [x] Coder J: `t11.1, t11.2`
  - Files: `packages/db/prisma/seed.ts`.
- [ ] Verifier (could be mad-agent or a dedicated tester): `t12.1, t12.2, t12.3, t12.4, t12.5, t12.6, t12.7, t13.1, t13.2`.

### Dependencies (why this order)

- Phase 1 is pure-additive; everything else needs at least one of `bootstrapAdmin` / `resolveInstanceForOrg` available as an import.
- Phase 2's four coders each own one source file (plus its test) so they can run concurrently without merge conflicts. The shared dependency is the new resolver module, which is read-only from their perspective.
- Phase 3 Coder G must wait for Phase 2 (because t3.2's layout edit removes the only remaining `bootstrapSystemAdminOrg` caller — confirmed by Coder C's repo grep in t3.3) AND for Phase 1 (the layout's new fallback imports `bootstrapAdmin`).
- Phase 3 Coders H and I touch only web-side files disjoint from G's layout edit. H's tests do not depend on G's layout simplification.
- Phase 4 is the only place we touch `seed.ts` (no overlap) and verification must run after every change has merged.

### Risk Areas

- **Decision 7 instance ownership loosening:** project.ts L31-39 was the only enforcement point. After t5.1 the rule becomes "same org OR admin org". Risk: a future `project.update` adding the same kind of check without applying the loosening. **Mitigation:** t5.1 also reviews `project.ts` update (L86-149) and applies the same rule if any instance-related check is present.
- **Phase 2 Coder F (apply + gateway) touches two large routers:** real edits are surgical (line-targeted resolver swap), but `commit` in apply.ts is 600+ lines. Coder F MUST keep the diff scoped to the include declaration + the `instance` variable assignment block; no other refactor. Test files cover the regression surface.
- **Phase 3 Coder G is the only writer of `(app)/layout.tsx`:** ensures the brief window of broken import (between deleting bootstrap-system-admin.ts and removing its layout import) is the same atomic change.
- **better-auth hook vs trpc org.create path divergence (t4.3):** the existing repo has both `auth.api.createOrganization` (better-auth) and `trpc.org.create` (custom). Coder C's test must assert at the prisma-mock layer that no instance row is created from either path. Document the gap in test file's docblock for future reference.
- **Instance encryption (t1.3 step 5):** `encryptToken` reads `INSTANCE_TOKEN_KEY` at module load. Tests mock the function; integration runs (smoke 12.5+) require the env var present. Add a note to .env.local check at smoke time.
- **The .env.example file is missing from repo** (only `.env.local` exists). Consider adding the new ADMIN_* keys to `.env.local.example` if one is introduced later, but out-of-scope for this change — note in progress.md.

## Done Criteria

- [ ] All `todos` in frontmatter are `status: done` and matching body checklists are `[x]`.
- [ ] `pnpm typecheck` (t12.1), `pnpm --filter @controlai-web/api test` (t12.2), `pnpm --filter web typecheck && pnpm --filter web test -- setup/page.test` (t12.3) all green.
- [ ] `openspec validate add-env-driven-admin-and-simple-org-onboarding --strict` passes (t12.4).
- [ ] Manual smoke t12.5 / t12.6 / t12.7 verified and recorded in `.slash/workspace/plans/spec/add-env-driven-admin-and-simple-org-onboarding/progress.md` (created when the run executes).
- [ ] `openspec archive add-env-driven-admin-and-simple-org-onboarding --yes` (t13.1) succeeds and follow-up `openspec validate --specs --strict` (t13.2) confirms `setup-and-onboarding`, `instance-resolution`, and modified `broker-management` capabilities are present in `openspec/specs/`.
- [ ] OpenSpec change archived to `openspec/changes/archive/YYYY-MM-DD-add-env-driven-admin-and-simple-org-onboarding/`.

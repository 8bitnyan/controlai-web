# Tasks — Recursive Hierarchy + System Default Broker

## 1. Prisma Schema

- [ ] 1.1 Add `Project.parentProjectId String?` self-FK with `onDelete: SetNull`
- [ ] 1.2 Add `Site.parentSiteId String?` self-FK with `onDelete: SetNull` (Prisma model Site = physical `SiteGroup` table)
- [ ] 1.3 Add `Broker.parentBrokerId String?` self-FK with `onDelete: SetNull` (Prisma model Broker = physical `Site` table)
- [ ] 1.4 Add `Organization.isSystemAdmin Boolean @default(false)`
- [ ] 1.5 Add `Broker.isDefault Boolean @default(false)`
- [ ] 1.6 Add `Broker.isSystemRoot Boolean @default(false)`
- [ ] 1.7 Add indexes on `parentProjectId`, `parentSiteId`, `parentBrokerId`
- [ ] 1.8 Generate migration: `pnpm prisma migrate dev --name recursive_hierarchy_default_broker --create-only`
- [ ] 1.9 Edit migration SQL: add partial unique indexes for `Organization.isSystemAdmin = true` and `Broker.isSystemRoot = true`
- [ ] 1.10 Edit migration SQL: add depth-limit trigger functions per design.md §Migration Plan (Project max 3, Site max 3, Broker max 2)
- [ ] 1.11 Edit migration SQL: add cycle-prevention trigger functions for each of the 3 entities
- [ ] 1.12 Edit migration SQL: data step to promote oldest org to admin if none
- [ ] 1.13 Edit migration SQL: data step to adopt the deployed broker as system root for the admin org (per design.md §Data migration)
- [ ] 1.14 Apply migration: `pnpm prisma migrate dev`
- [ ] 1.15 Run `pnpm prisma generate`

## 2. Resolution Helpers

- [ ] 2.1 Create `packages/api/src/lib/resolve-broker-chain.ts`. Export `resolveBrokerChain(brokerId: string, prisma: PrismaClient): Promise<ResolvedBroker>` using a Postgres recursive CTE
- [ ] 2.2 Cache resolution per-request via `React.cache()` wrapper for server components and tRPC procedures
- [ ] 2.3 Create `packages/api/src/lib/resolve-site-brokers.ts`. Export `resolveSiteBrokers(siteId: string, prisma: PrismaClient): Promise<ResolvedBroker[]>` walking up `parentSiteId` until finding ≥1 broker or root
- [ ] 2.4 Add unit tests for both helpers: single-level chain, two-level chain, no-brokers walk-to-root, cycle short-circuit (defensive)

## 3. Bootstrap Helpers

- [ ] 3.1 Create `packages/api/src/lib/bootstrap-system-admin.ts` exporting `bootstrapSystemAdminOrg(prisma)`: promote oldest org if none has `isSystemAdmin = true`. Idempotent.
- [ ] 3.2 Create `packages/api/src/lib/bootstrap-system-root-broker.ts` exporting `bootstrapSystemRootBroker(prisma, adminOrgId)`: if no Broker has `isSystemRoot = true`, create a placeholder Project + Site + Broker under the admin org with `isSystemRoot = true` and meta-defaults `MOSQUITTO/BI/MID/D1`. Identity fields NULL until Apply runs.
- [ ] 3.3 Wire both bootstraps into `apps/web/app/(app)/layout.tsx` server component after session check; use `React.cache()` for per-request dedupe.
- [ ] 3.4 Unit tests for both bootstraps covering empty, partial, fully-bootstrapped states.

## 4. tRPC — `systemDefaults` Router

- [ ] 4.1 Create `packages/api/src/routers/systemDefaults.ts`
- [ ] 4.2 Procedure `get` (protectedProcedure): return resolved root Broker meta-fields, or hardcoded fallbacks if no root exists
- [ ] 4.3 Procedure `update` (protectedProcedure): require `ctx.session.user`'s active org `isSystemAdmin = true`; update the `isSystemRoot` Broker's meta-fields only (kind/ingest/throughput/retention); never touch identity fields here
- [ ] 4.4 Procedure `bootstrap` (protectedProcedure): admin-only; calls `bootstrapSystemRootBroker` explicitly (for the admin setup page)
- [ ] 4.5 Register router in `packages/api/src/root.ts`
- [ ] 4.6 Tests: `get` returns fallbacks when empty, returns row when set; `update` rejects non-admin; `update` succeeds for admin and never touches identity fields; `bootstrap` is idempotent

## 5. tRPC — `site.create` Auto-Broker for Root Sites Only

- [ ] 5.1 Open `packages/api/src/routers/site.ts`
- [ ] 5.2 Wrap `create` mutation in `ctx.prisma.$transaction`
- [ ] 5.3 In input schema, add optional `parentSiteId: z.string().nullable().optional()`
- [ ] 5.4 After `tx.site.create({...})`, check: if `parentSiteId` is null (root site only), look up `isSystemRoot` Broker; insert child Broker with `parentBrokerId = root.id`, `isDefault = true`, `name = '기본 브로커'`, meta-fields cloned from root; identity fields NULL
- [ ] 5.5 If `parentSiteId` is provided (sub-site), do NOT auto-create a broker (it inherits via `resolveSiteBrokers`)
- [ ] 5.6 Tests: root site triggers auto-broker, sub-site does not, transaction rolls back on broker insert failure

## 6. tRPC — `broker.list` and `broker.get` Resolution

- [ ] 6.1 Open `packages/api/src/routers/broker.ts`
- [ ] 6.2 In `list` procedure, after fetching brokers for the site, call `resolveBrokerChain` per row to materialize identity. Return resolved shapes.
- [ ] 6.3 In `get` procedure (if exists), same resolution.
- [ ] 6.4 Tests: leaf broker reads return root's cert/endpoint; root broker returns its own values; meta-fields come from the row itself, not the root

## 7. tRPC — `broker.fork` Mutation

- [ ] 7.1 Add `fork` procedure: input `{ brokerId, orgId }`. Reject if broker is already root.
- [ ] 7.2 Resolve identity from chain, copy onto the leaf row, set `parentBrokerId = NULL`. Wrap in transaction.
- [ ] 7.3 Optional follow-up TODO: trigger Apply to provision a new daemon-side identity for the forked broker (out of scope for this change — leave the existing cert/endpoint until user runs Apply manually).
- [ ] 7.4 Tests: fork succeeds on leaf, fails on root, identity correctly snapshotted

## 8. tRPC — `site.list` Tree Shape

- [ ] 8.1 Existing `site.list` returns flat array — keep this for backward compat
- [ ] 8.2 Add `site.tree` procedure returning grouped `{ root: Site, children: Site[] }[]` for UI consumption (or keep flat and let UI shape it)
- [ ] 8.3 Same for `project.tree` if needed for project list page

## 9. tRPC — Depth & Cycle Guards in Update Procedures

- [ ] 9.1 In `project.update`, `site.update`, `broker.update`: when changing `parentXxxId`, walk the chain in app code, reject cycles and depth violations with clean error messages (Korean per design.md §Decision 11)
- [ ] 9.2 Trigger-level errors are caught and re-thrown as `TRPCError({ code: 'BAD_REQUEST' })` with the Korean message
- [ ] 9.3 Tests: cycle attempt rejected, depth-4 attempt rejected for Project and Site, depth-3 attempt rejected for Broker

## 10. MQTT Bridge — Walk-to-Root Resolution

- [ ] 10.1 Open `apps/mqtt-bridge/src/broker-registry.ts`
- [ ] 10.2 In `getBrokerConfig(brokerId)`, replace direct broker fetch with `resolveBrokerChain(brokerId)` call
- [ ] 10.3 Add in-process LRU cache (e.g., `lru-cache` package) keyed on brokerId with short TTL (5–30s) to avoid repeated CTE on hot paths
- [ ] 10.4 Tests: leaf broker resolves to root's MQTT URL and cert; cache invalidated correctly

## 11. UI — Brokers Tab

- [ ] 11.1 Open `apps/web/components/brokers/brokers-client.tsx`
- [ ] 11.2 Render `<Badge variant="secondary">기본</Badge>` next to name when `broker.isDefault === true`
- [ ] 11.3 Render `<Badge variant="default">시스템 루트</Badge>` next to name when `broker.isSystemRoot === true`
- [ ] 11.4 When `broker.parentBrokerId` is set, render small chip `"← 부모: {parentName}"` (fetch parent name via the same list)
- [ ] 11.5 In the action menu, add `"부모에서 분리 (포크)"` item; disable when `isSystemRoot` or when `parentBrokerId === null`
- [ ] 11.6 Wire fork action to `trpc.broker.fork.useMutation`; on success invalidate `trpc.broker.list`
- [ ] 11.7 Hide delete action on `isSystemRoot === true`
- [ ] 11.8 Tests: each badge renders only when matching flag is true; fork button gated correctly

## 12. UI — Broker Form Identity Hiding for Leaves

- [ ] 12.1 Open `apps/web/components/domain/broker-form.tsx`
- [ ] 12.2 Add `mode: 'create' | 'edit'` prop (or derive from `existingBroker` presence)
- [ ] 12.3 In create mode, fetch `trpc.systemDefaults.get` and merge into `defaultValues`
- [ ] 12.4 In edit mode on a leaf (`parentBrokerId !== null`): show meta-field selects editable, show identity fields read-only with note "시스템 루트에서 상속" and a button "포크하여 ID 편집" (calls fork mutation)
- [ ] 12.5 In edit mode on root: all fields editable
- [ ] 12.6 Tests: prefill, leaf hides identity, root shows everything, fork button visible only on leaf

## 13. UI — System Defaults Admin Page

- [ ] 13.1 Create `apps/web/app/(app)/orgs/[orgId]/settings/system-defaults/page.tsx` as async server component
- [ ] 13.2 Server-side check `org.isSystemAdmin`; render forbidden message if false
- [ ] 13.3 Render `<SystemDefaultsForm initialValues={...} />` if admin
- [ ] 13.4 Create client component `system-defaults-form.tsx`: 4 selects (kind/ingest/throughput/retention), submit calls `trpc.systemDefaults.update`
- [ ] 13.5 Render read-only identity panel below the form: endpoint URL, controlaiTenantId, cert thumbprint (first 8 chars of fingerprint)
- [ ] 13.6 Render `"사보이드 데몬에 재프로비저닝"` button that navigates to the existing Apply pipeline UI for the root broker (or shows a TODO message if Apply UI for a single broker doesn't exist yet — flag for follow-up)
- [ ] 13.7 Korean heading and description per design.md §Decision 11

## 14. UI — Sidebar Item

- [ ] 14.1 Open `apps/web/components/layout/app-shell.tsx`
- [ ] 14.2 Accept new prop `isSystemAdmin?: boolean`
- [ ] 14.3 In `apps/web/app/(app)/layout.tsx`, pass `currentOrg.isSystemAdmin` to AppShell
- [ ] 14.4 In the org-level sidebar nav array, conditionally append `{ label: '시스템 기본값', href: '/orgs/${currentOrg.id}/settings/system-defaults', icon: ShieldCheck }` after Settings when `isSystemAdmin` is true
- [ ] 14.5 Import `ShieldCheck` from `lucide-react`

## 15. UI — Project Tree List

- [ ] 15.1 Open the project list page `apps/web/app/(app)/orgs/[orgId]/projects/page.tsx` (and the sidebar Projects section if present)
- [ ] 15.2 Group flat list by `parentProjectId`; render tree with one level of indentation per depth
- [ ] 15.3 In the sidebar, render child projects nested under parents with a small chevron / disclosure
- [ ] 15.4 Tests: 3-level tree renders correctly

## 16. UI — Contextual Project Sidebar Site Tree

- [ ] 16.1 Open `apps/web/components/layout/app-shell.tsx` (or wherever the contextual project sidebar lives from the prior iteration)
- [ ] 16.2 Group sites by `parentSiteId`; render tree
- [ ] 16.3 Indent sub-sites under their parent; the `+ 새 현장` button at the bottom now opens a dialog asking optionally for `parentSiteId`
- [ ] 16.4 Tests: site tree renders, sub-site creation correctly attaches `parentSiteId`

## 17. UI — Sub-Site Broker Fork Action

- [ ] 17.1 On the Brokers tab of a sub-site, if `resolveSiteBrokers` returned the parent's brokers, render banner: "이 현장은 부모 현장의 브로커를 사용 중입니다."
- [ ] 17.2 Add button "브로커 분리 (이 현장에서 독립 사용)" that creates a fresh leaf broker on the sub-site (parentBrokerId = system root, not parent site's broker)
- [ ] 17.3 Tests: banner shows correctly, fork action creates leaf

## 18. Type Updates — Shared Types

- [ ] 18.1 Export `ResolvedBroker` type from `@controlai-web/shared-types`
- [ ] 18.2 Export `BrokerKind`, `IngestDirection`, `ThroughputTier`, `RetentionPeriod` enums if not already

## 19. Tests — Unit & Integration

- [ ] 19.1 All unit tests covered in sections 2–17
- [ ] 19.2 Integration test: full flow — admin sets template, non-admin creates 현장, broker auto-created with correct identity from root and correct meta from template
- [ ] 19.3 Integration test: admin updates template, new 현장 creation inherits new defaults, existing leaves NOT affected unless explicitly re-pulled
- [ ] 19.4 Integration test: sub-site creation — no broker created, resolveSiteBrokers returns parent's brokers
- [ ] 19.5 Integration test: fork action — leaf becomes root, identity snapshotted

## 20. Verification Gates

- [ ] 20.1 `pnpm typecheck` clean across all packages
- [ ] 20.2 `pnpm test` clean (flag any NEW failures beyond pre-existing device-node.spec.tsx)
- [ ] 20.3 `openspec validate add-recursive-hierarchy-default-broker --strict` passes
- [ ] 20.4 Manual smoke: existing physical board still connects after migration; new 현장 has working broker; admin can edit template; sub-site inherits parent's broker

## 21. Documentation

- [ ] 21.1 Add design notes to `.slash/design/` if needed (hierarchy UI patterns, fork action UX)
- [ ] 21.2 Update README only if external API surface changes (none expected)

## 22. Spec Lifecycle

- [ ] 22.1 `openspec validate add-recursive-hierarchy-default-broker --strict`
- [ ] 22.2 Sync via openspec-sync-specs skill
- [ ] 22.3 Archive via openspec-archive-change skill

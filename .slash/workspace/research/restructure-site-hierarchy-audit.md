## Restructure Site Hierarchy Audit

| Task | Verdict | Evidence |
|------|---------|----------|
| 1.1 | DONE | `/Users/8bitnyan/Documents/ThinkTank/controlai-web/packages/db/prisma/schema.prisma:1-10` adds the top-of-file `@@map`/rename comment block and points to `openspec/changes/restructure-site-hierarchy/design.md`. |
| 1.2 | DONE | `/Users/8bitnyan/Documents/ThinkTank/controlai-web/packages/db/prisma/schema.prisma:202-235` defines `model Site`, keeps `@@map("SiteGroup")`, and `Project.sites` replaces the old `siteGroups` back-relation. |
| 1.3 | DONE | `/Users/8bitnyan/Documents/ThinkTank/controlai-web/packages/db/prisma/schema.prisma:239-272` defines `model Broker`, maps it with `@@map("Site")`, renames Prisma FK to `siteId @map("siteGroupId")`, and relation `site Site`. |
| 1.4 | DONE | `/Users/8bitnyan/Documents/ThinkTank/controlai-web/packages/db/prisma/schema.prisma:360-391` shows `Device.siteId @map("siteGroupId")`, `Device.brokerId @map("siteId")`, relation `site Site`, relation `broker Broker?`. |
| 1.5 | DONE | `/Users/8bitnyan/Documents/ThinkTank/controlai-web/packages/db/prisma/schema.prisma:416-448` shows `Gateway.siteId @map("siteGroupId")`, relation `site Site`, and `@@unique([siteId, canvasNodeId])`. |
| 1.6 | DONE | `/Users/8bitnyan/Documents/ThinkTank/controlai-web/packages/db/prisma/schema.prisma:297-336` renames `NodeConfig.siteId`, `Dashboard.siteId`, and `ApplyRun.siteId` with `@map("siteGroupId")` and updates relations to `site`. |
| 1.7 | DONE | `/Users/8bitnyan/Documents/ThinkTank/controlai-web/packages/db/prisma/schema.prisma:450-466` adds `model FloorPlan` with fresh `siteId` FK to `Site`. |
| 1.8 | DONE | `/Users/8bitnyan/Documents/ThinkTank/controlai-web/packages/db/prisma/schema.prisma:468-473` defines `enum FloorPlanKind { PLAN SECTION ELEVATION OTHER }`. |
| 1.9 | DONE | `/Users/8bitnyan/Documents/ThinkTank/controlai-web/packages/db/prisma/schema.prisma:475-491` adds `model DevicePlacement` with `(x, y, rotation, layer, notes)` and `@@unique([floorPlanId, deviceKey])`. |
| 1.10 | DONE | `/Users/8bitnyan/Documents/ThinkTank/controlai-web/packages/db/prisma/schema.prisma:493-500` adds `model ProjectDashboard` with `projectId String @unique` and `layout Json @default("[]")`. |
| 1.11 | DONE | `/Users/8bitnyan/Documents/ThinkTank/controlai-web/packages/db/prisma/schema.prisma:221-230` gives `Site` the back-relations `brokers`, `floorPlans`, `dashboard`; there is no `sites Site[]` relation on `Site`. |
| 1.12 | DONE | `/Users/8bitnyan/Documents/ThinkTank/controlai-web/packages/db/prisma/schema.prisma:200-203` adds `Project.dashboard ProjectDashboard?`. |
| 2.1 | DONE | `glob packages/db/prisma/migrations/**/_restructure_*` found `/Users/8bitnyan/Documents/ThinkTank/controlai-web/packages/db/prisma/migrations/20260530120000_restructure_site_hierarchy/migration.sql`. |
| 2.2 | DONE | `/Users/8bitnyan/Documents/ThinkTank/controlai-web/packages/db/prisma/migrations/20260530120000_restructure_site_hierarchy/migration.sql:1-51` contains only `CREATE TABLE`/`CREATE INDEX` statements for `FloorPlan`, `DevicePlacement`, and `ProjectDashboard`; no `ALTER TABLE` appears in that file. |
| 2.3 | DONE | `pnpm --filter @controlai-web/db prisma migrate diff --from-schema-datasource prisma/schema.prisma --to-schema-datamodel prisma/schema.prisma --script` returned no output, i.e. empty diff. |
| 2.4 | DONE | `set -a && source ".env" && psql "$DATABASE_URL" -Atc "SELECT column_name FROM information_schema.columns WHERE table_name='Device' ORDER BY ordinal_position;"` returned `deviceKey,siteGroupId,canvasNodeId,siteId,...`, confirming physical columns `siteGroupId` and `siteId` still exist. |
| 2.5 | PARTIAL | `/Users/8bitnyan/Documents/ThinkTank/controlai-web/packages/db/prisma/seed.ts:1-26` has no `siteGroup`/legacy `Site` Prisma-name usage to update, but there is no seed-run/idempotency evidence in this audit. |
| 3.1 | DONE | `/Users/8bitnyan/Documents/ThinkTank/controlai-web/packages/shared-types/src/telemetry.ts:1-19` keeps `SiteGroupInboundEvent` unchanged and adds `export type SiteInboundEvent = SiteGroupInboundEvent;`. |
| 3.2 | DONE | `/Users/8bitnyan/Documents/ThinkTank/controlai-web/packages/shared-types/src/index.ts:24-30` re-exports telemetry via `export * from './telemetry';`, which includes `SiteInboundEvent`. |
| 3.3 | PARTIAL | `/Users/8bitnyan/Documents/ThinkTank/controlai-web/packages/shared-types/src/validation.ts:71-98` keeps canonical `*SiteGroupSchema` names instead of renaming them to `*SiteSchema`, and `/Users/8bitnyan/Documents/ThinkTank/controlai-web/packages/shared-types/src/validation.ts:102-135` aliases `CreateBrokerSchema as CreateSiteSchema` etc., but does not implement the exact alias pattern requested for both old/new names. |
| 3.4 | DONE | `/Users/8bitnyan/Documents/ThinkTank/controlai-web/packages/shared-types/src/apply.ts:5-20` preserves `createSite`, `updateSite`, `bindDeviceSite`, and `bindDeviceSiteDescendants` discriminator strings unchanged. |
| 4.1 | DONE | `/Users/8bitnyan/Documents/ThinkTank/controlai-web/packages/api/src/routers/site.ts:11-177` exports `siteRouter` and uses `ctx.prisma.site` throughout. |
| 4.2 | DONE | `/Users/8bitnyan/Documents/ThinkTank/controlai-web/packages/api/src/routers/site.ts:4-9` and `/Users/8bitnyan/Documents/ThinkTank/controlai-web/packages/api/src/routers/broker.ts:5-10` use the shared-types Zod exports/aliases instead of the old router-local schema names. |
| 4.3 | DONE | `/Users/8bitnyan/Documents/ThinkTank/controlai-web/packages/api/src/routers/broker.ts:15-272` exports `brokerRouter` and uses `ctx.prisma.broker` for broker CRUD. |
| 4.4 | DONE | `/Users/8bitnyan/Documents/ThinkTank/controlai-web/packages/api/src/routers/floorPlan.ts:31-119` defines `list/create/update/delete` and gates access through org membership plus `Site -> Project -> Org` checks. |
| 4.5 | DONE | `/Users/8bitnyan/Documents/ThinkTank/controlai-web/packages/api/src/routers/devicePlacement.ts:39-98` defines `listByFloorPlan`, `listByDevice`, `upsert`, and `delete`; `upsert` uses `where: { floorPlanId_deviceKey: ... }`. |
| 4.6 | DONE | `/Users/8bitnyan/Documents/ThinkTank/controlai-web/packages/api/src/routers/projectDashboard.ts:17-60` defines `get({ projectId })` and `upsert({ projectId, layout })`. |
| 4.7 | DONE | `/Users/8bitnyan/Documents/ThinkTank/controlai-web/packages/api/src/root.ts:22-44` registers `site`, `broker`, `floorPlan`, `devicePlacement`, `projectDashboard`, and the `siteGroup: siteRouter` alias. |
| 4.8 | DONE | `grep -R "trpc\.site\.|trpc\.broker\." apps/web` showed site CRUD on `/apps/web/components/layout/app-shell.tsx:73-85` and `/apps/web/app/(app)/orgs/[orgId]/projects/[projectId]/page.tsx:19-33`, while broker CRUD uses `/apps/web/components/brokers/brokers-client.tsx:15-28` and `/apps/web/components/domain/broker-form.tsx:80-92`; no browser broker CRUD remains on `trpc.site.*`. |
| 4.9 | DONE | `/Users/8bitnyan/Documents/ThinkTank/controlai-web/packages/api/src/routers/stream.ts:63-87` keeps `siteGroupToken` and adds `siteToken`; both emit JWTs with preserved `siteGroupId` payload field. |
| 5.1 | DONE | `/Users/8bitnyan/Documents/ThinkTank/controlai-web/apps/simulator/src/routes.ts:132-157` keeps `/sitegroups/:id/inbound` and adds `/sites/:id/inbound` pointing to the same handler. |
| 5.2 | DONE | `/Users/8bitnyan/Documents/ThinkTank/controlai-web/apps/simulator/src/routes/sitegroup-simulation.ts:6-37` keeps the file name and adds both `POST /sitegroups/:siteGroupId/simulation` and `POST /sites/:siteId/simulation` to the same handler. |
| 5.3 | DONE | `/Users/8bitnyan/Documents/ThinkTank/controlai-web/apps/simulator/src/manager.ts:35-36,89-90,193-194,424-425,773-774` preserves `siteGroup` naming and adds `preserved for wire-compat` comments around the metric label, token bucket, parser param, emitter key, and `reconcileSiteGroup`. |
| 5.4 | DONE | `grep "siteGroup token preserved for wire-compat" apps/simulator/src/*.ts` matched `/Users/8bitnyan/Documents/ThinkTank/controlai-web/apps/simulator/src/boot-reconcile.ts:5`, `/.../lifecycle-listener.ts:4`, `/.../cbor-codec.ts:4`, and `/.../types.ts:3`, showing those files kept `siteGroup` naming. |
| 6.1 | NOT_DONE | `glob apps/web/**/use-sitegroup-inbound*` returned no files; the actual hook is `/Users/8bitnyan/Documents/ThinkTank/controlai-web/apps/web/hooks/use-site-inbound.ts:27-63`, which exports `useSiteInbound` directly and does not keep `useSiteGroupInbound` as the canonical export. |
| 6.2 | PARTIAL | `glob apps/web/components/**/sites-client.tsx` and `glob apps/web/components/**/site-form.tsx` returned no files, but the replacement broker UI already uses `trpc.broker.*` in `/Users/8bitnyan/Documents/ThinkTank/controlai-web/apps/web/components/brokers/brokers-client.tsx:15-28` and `/Users/8bitnyan/Documents/ThinkTank/controlai-web/apps/web/components/domain/broker-form.tsx:80-92`. |
| 6.3 | DONE | `grep "trpc\.siteGroup\." apps/web` returned no matches, so there are no `trpc.siteGroup.*` browser calls left to accidentally break. |
| 6.4 | NOT_DONE | `glob apps/web/app/**/site-groups/**` returned no paths, while only `/Users/8bitnyan/Documents/ThinkTank/controlai-web/apps/web/app/(app)/orgs/[orgId]/projects/[projectId]/sites/[siteId]/...` routes exist; the legacy `/site-groups/` pages are not present. |
| 7.1 | DONE | `/Users/8bitnyan/Documents/ThinkTank/controlai-web/apps/mqtt-bridge/src/broker-registry.ts:48-63` now resolves brokers via `prisma.broker.findUnique`, and `/Users/8bitnyan/Documents/ThinkTank/controlai-web/apps/mqtt-bridge/src/jwt.ts:3-9` keeps the JWT `siteId` claim for wire compatibility. |
| 7.2 | DONE | `/Users/8bitnyan/Documents/ThinkTank/controlai-web/apps/stream-service/src/routes.ts:69-79,100-120` uses `prisma.gateway.findFirst({ select: { siteId } })`, `prisma.broker.findUnique`, and preserves the `/sites/:siteId/stream` route. |
| 8.1 | PARTIAL | `/Users/8bitnyan/Documents/ThinkTank/controlai-web/packages/api/src/lib/apply-planner.ts:125-144,261-272,295-351` understands `brokerId`, but still carries fallback/compat fields such as `devicesByCanvasNodeId?: Map<string, { brokerId?: string | null; siteId?: string | null }>` and legacy `siteId` fallback logic instead of a fully-clean rename. |
| 8.2 | DONE | `/Users/8bitnyan/Documents/ThinkTank/controlai-web/packages/api/src/lib/apply-executor.ts:12-17,62-83` treats the daemon `createSite` response as the resolved `controlaiSiteId` for downstream ops, matching the new Broker storage semantics. |
| 8.3 | DONE | `/Users/8bitnyan/Documents/ThinkTank/controlai-web/packages/api/src/routers/apply.ts:186-245,264-344,523-551` preserves input `siteGroupId`, aliases it to internal `siteId` immediately, uses `ctx.prisma.site` for 현장 lookups and `ctx.prisma.broker` for broker rows. |
| 8.4 | DONE | `/Users/8bitnyan/Documents/ThinkTank/controlai-web/packages/api/src/routers/device.ts:8-29,35-65,128-167` keeps tRPC input `siteGroupId` but aliases to internal `siteId` for Prisma calls. |
| 8.5 | DONE | `/Users/8bitnyan/Documents/ThinkTank/controlai-web/packages/api/src/routers/gateway.ts:113-140,157-183,956-958` keeps input `siteGroupId`, uses `Gateway.siteId` internally, and the cert revoke path now uses `tenantId: gw.siteId`. |
| 9.1 | PARTIAL | `/Users/8bitnyan/Documents/ThinkTank/controlai-web/packages/api/src/__tests__/apply-planner.test.ts:177-231` still describes legacy `Device.siteId` behavior in test names, and `/Users/8bitnyan/Documents/ThinkTank/controlai-web/packages/api/src/routers/__tests__/apply.test.ts:29-38` still uses `{ siteId: 's1' }` map fixtures instead of a clean `brokerId` naming pass. |
| 9.2 | DONE | `glob apps/simulator/src/__tests__/*.test.ts` lists only the preserved simulator test files, and `pnpm test` showed `@controlai-web/simulator:test: Test Files 5 passed (5)`. |
| 9.3 | DONE | `/Users/8bitnyan/Documents/ThinkTank/controlai-web/packages/api/src/routers/__tests__/floorPlan.test.ts:38-65`, `/.../devicePlacement.test.ts:35-71`, and `/.../projectDashboard.test.ts:23-48` exist, and `pnpm test` reported all three files passing. |
| 10.1 | DONE | `/Users/8bitnyan/Documents/ThinkTank/controlai-web/docs/device-signal-discovery.md:1-4` adds the requested naming callout verbatim. |
| 10.2 | DONE | `/Users/8bitnyan/Documents/ThinkTank/controlai-web/docs/topic-schema-migration.md:7-16` now describes the flag on `Site (현장; physical table \`SiteGroup\`)`. |
| 10.3 | N/A | `/Users/8bitnyan/Documents/ThinkTank/controlai-web/openspec/project.md:1-31` is still the stock project template and does not contain a glossary/model-name section to update. |
| 11.1 | DONE | `glob openspec/changes/restructure-site-hierarchy/specs/site-hierarchy/*` found `/Users/8bitnyan/Documents/ThinkTank/controlai-web/openspec/changes/restructure-site-hierarchy/specs/site-hierarchy/spec.md`. |
| 11.2 | DONE | `glob openspec/changes/restructure-site-hierarchy/specs/organization/*` found `/Users/8bitnyan/Documents/ThinkTank/controlai-web/openspec/changes/restructure-site-hierarchy/specs/organization/spec.md`. |
| 11.3 | DONE | `openspec validate restructure-site-hierarchy --strict` returned `Change 'restructure-site-hierarchy' is valid`. |
| 12.1 | DONE | `/Users/8bitnyan/Documents/ThinkTank/controlai-web/openspec/changes/add-multi-broker-multi-ingest-and-identity-rewrite/tasks.md:5-6` contains the coordination note about `Site.driverId`/`Site.driverConfig` meaning the renamed `Broker` model. |
| 12.2 | NOT_DONE | `grep "Site\.driverId\|Site\.driverConfig\|Site\.brokerKind\|Site\.retention" openspec/changes/add-default-daemon-sandbox/tasks.md` still finds conflicting Prisma-name references at `/Users/8bitnyan/Documents/ThinkTank/controlai-web/openspec/changes/add-default-daemon-sandbox/tasks.md:93-94`; no confirmation note was added. |
| 13.1 | NOT_DONE | `pnpm typecheck` failed in `web`, e.g. `components/canvas/__tests__/canvas-validation.spec.tsx(65,35): error TS2339` and `components/canvas/nodes/device-node.tsx(30,21): error TS2538`. |
| 13.2 | NOT_DONE | `pnpm test` did not finish cleanly: `components/brokers/__tests__/brokers-client.test.tsx` had 5 failures (`Cannot read properties of undefined (reading 'list')`) and `components/canvas/__tests__/device-node.spec.tsx` plus `canvas-validation.spec.tsx` also failed before the command timed out. |
| 13.3 | NOT_DONE | `git log --oneline --grep="restructure-site-hierarchy\|floorPlan\|devicePlacement\|projectDashboard\|siteGroupToken\|siteToken" -20` returned only `2f90849 feat(api): stream.siteGroupToken mutation + SiteGroupInboundEvent type`; this audit found no smoke-test note, run log, or commit evidence that the manual dev smoke was performed. |
| 13.4 | DONE | `openspec validate restructure-site-hierarchy --strict` returned `Change 'restructure-site-hierarchy' is valid`. |
| 13.5 | NOT_DONE | The change still exists at `/Users/8bitnyan/Documents/ThinkTank/controlai-web/openspec/changes/restructure-site-hierarchy/`; it has not been moved to `openspec/changes/archive/...`. |

## Summary

- DONE: 48
- PARTIAL: 5
- NOT_DONE: 7
- N/A: 1

### Still NOT_DONE by section

- **6. apps/web**: 6.1, 6.4
- **12. Coordination with other in-flight changes**: 12.2
- **13. Acceptance / final verification**: 13.1, 13.2, 13.3, 13.5

### PARTIAL by section

- **2. Migration**: 2.5
- **3. Shared-types**: 3.3
- **6. apps/web**: 6.2
- **8. apps/api Apply pipeline**: 8.1
- **9. Tests**: 9.1

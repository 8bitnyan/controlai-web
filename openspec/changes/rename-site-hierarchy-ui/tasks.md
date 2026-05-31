# Tasks — Rename Site Hierarchy UI

## 1. next.config.ts — 308 Redirects

- [x] 1.1 Open `next.config.ts` in the workspace root
- [x] 1.2 Locate the `redirects()` export function (or create if missing)
- [x] 1.3 Add first redirect entry: source `/orgs/:orgId/projects/:projectId/site-groups/:siteGroupId`, destination `/orgs/:orgId/projects/:projectId/sites/:siteGroupId`, permanent: true (HTTP 308)
- [x] 1.4 Add second redirect entry for nested routes: source `/orgs/:orgId/projects/:projectId/site-groups/:siteGroupId/:path*`, destination `/orgs/:orgId/projects/:projectId/sites/:siteGroupId/:path*`, permanent: true
- [x] 1.5 Verify `next.config.ts` syntax is valid (no TypeScript errors)
- [x] 1.6 Document the redirects with a comment block explaining why (link to design.md Decision 1)

## 2. Route Folder Migration — git mv Operations

- [x] 2.1 From project root: `git mv apps/web/app/\(app\)/orgs/[orgId]/projects/[projectId]/site-groups/[siteGroupId] apps/web/app/\(app\)/orgs/[orgId]/projects/[projectId]/sites/[siteGroupId]`
- [x] 2.2 Inside the new `sites/` folder: `git mv [siteGroupId] [siteId]`
- [x] 2.3 Verify git status shows the rename: `git status | grep rename`

## 3. Route Param Name Updates

- [x] 3.1 In `apps/web/app/(app)/orgs/[orgId]/projects/[projectId]/sites/[siteId]/page.tsx`, replace all `params.siteGroupId` with `params.siteId`
- [x] 3.2 In `apps/web/app/(app)/orgs/[orgId]/projects/[projectId]/sites/[siteId]/layout.tsx`, replace all `params.siteGroupId` with `params.siteId`
- [x] 3.3 In `apps/web/app/(app)/orgs/[orgId]/projects/[projectId]/sites/[siteId]/site-group-tab-client.tsx` (will be renamed), replace `siteGroupId` with `siteId` in param/prop usage
- [x] 3.4 In `apps/web/app/(app)/orgs/[orgId]/projects/[projectId]/sites/[siteId]/dashboard/page.tsx`, replace all `params.siteGroupId` with `params.siteId`
- [x] 3.5 In `apps/web/app/(app)/orgs/[orgId]/projects/[projectId]/sites/[siteId]/devices/page.tsx`, replace all `params.siteGroupId` with `params.siteId`
- [x] 3.6 In `apps/web/app/(app)/orgs/[orgId]/projects/[projectId]/sites/[siteId]/gateways/page.tsx`, replace all `params.siteGroupId` with `params.siteId`
- [x] 3.7 In `apps/web/app/(app)/orgs/[orgId]/projects/[projectId]/sites/[siteId]/gateways/[gatewayId]/page.tsx`, replace all `params.siteGroupId` with `params.siteId`
- [x] 3.8 In `apps/web/app/(app)/orgs/[orgId]/projects/[projectId]/sites/[siteId]/gateways/[gatewayId]/register/page.tsx`, replace all `params.siteGroupId` with `params.siteId`
- [x] 3.9 In `apps/web/app/(app)/orgs/[orgId]/projects/[projectId]/sites/[siteId]/gateways/[gatewayId]/provision/page.tsx`, replace all `params.siteGroupId` with `params.siteId`

## 4. Component File Renames

- [x] 4.1 `git mv apps/web/components/sites/ apps/web/components/brokers/`
- [x] 4.2 `git mv apps/web/components/brokers/sites-client.tsx apps/web/components/brokers/brokers-client.tsx`
- [x] 4.3 Update export name in `brokers-client.tsx` from `SitesClient` to `BrokersClient`
- [x] 4.4 `git mv apps/web/components/domain/site-form.tsx apps/web/components/domain/broker-form.tsx`
- [x] 4.5 Update export name in `broker-form.tsx` from `SiteForm` to `BrokerForm`
- [x] 4.6 `git mv apps/web/app/\(app\)/orgs/[orgId]/projects/[projectId]/sites/[siteId]/site-group-tab-client.tsx apps/web/app/\(app\)/orgs/[orgId]/projects/[projectId]/sites/[siteId]/site-tab-client.tsx`
- [x] 4.7 Update export name in `site-tab-client.tsx` from `SiteGroupTabClient` to `SiteTabClient`
- [x] 4.8 `git mv apps/web/hooks/use-sitegroup-inbound.ts apps/web/hooks/use-site-inbound.ts`
- [x] 4.9 Update exported function name in hook from `useSiteGroupInbound` to `useSiteInbound`
- [x] 4.10 Remove the back-compat alias `export const useSiteGroupInbound = useSiteInbound` (not needed anymore)

## 5. Update Imports — Component Renames

- [x] 5.1 In `sites/[siteId]/sites/page.tsx`, update: `import { BrokersClient } from '@/components/brokers/brokers-client'`
- [x] 5.2 In `sites/[siteId]/layout.tsx`, update: `import { SiteTabClient } from './site-tab-client'`
- [x] 5.3 Find all imports of `SiteForm` in the codebase (e.g., dialog components) and update to `BrokerForm`
- [x] 5.4 Find all imports of `useSiteGroupInbound` hook and update to `useSiteInbound`
- [x] 5.5 Run TypeScript compiler to verify all import paths resolve: `pnpm -r run typecheck`

## 6. tRPC Call Site Updates — sites/[siteId]/page.tsx

- [x] 6.1 In `apps/web/app/(app)/orgs/[orgId]/projects/[projectId]/sites/[siteId]/page.tsx`, replace `trpc.siteGroup.list` with `trpc.site.list`
- [x] 6.2 Replace `trpc.siteGroup.create` with `trpc.site.create`
- [x] 6.3 Replace `trpc.siteGroup.delete` with `trpc.site.delete`
- [x] 6.4 Update variable names from `createSiteGroup`/`deleteSiteGroup` to `createSite`/`deleteSite` (or keep old names; choose per code style)
- [x] 6.5 Update any state variable names (e.g., `siteGroups`) to `sites`

## 7. tRPC Call Site Updates — brokers-client.tsx

- [x] 7.1 In `apps/web/components/brokers/brokers-client.tsx`, replace `trpc.site.list` with `trpc.broker.list`
- [x] 7.2 Replace `trpc.site.unbind` (if exists) with `trpc.broker.unbind`
- [x] 7.3 Replace `trpc.site.delete` with `trpc.broker.delete`
- [x] 7.4 Update any cached query keys: `trpc.site.list.invalidate()` → `trpc.broker.list.invalidate()`

## 8. tRPC Call Site Updates — canvas/nodes/device-node.tsx

- [x] 8.1 In `apps/web/components/canvas/nodes/device-node.tsx`, replace `trpc.site.list` with `trpc.broker.list`
- [x] 8.2 Verify the broker list is used only for the canvas node dropdown/selector

## 9. Copy Migration — sites/[siteId]/page.tsx (Brokers tab)

- [x] 9.1 Create new page.tsx for the Brokers tab at `apps/web/app/(app)/orgs/[orgId]/projects/[projectId]/sites/[siteId]/brokers/page.tsx`
- [x] 9.2 Add heading: `<h1 className="text-2xl font-bold">브로커</h1>` (or similar styling)
- [x] 9.3 Add description/help text: "브로커는 MQTT 메시지 브로커 인스턴스입니다."
- [x] 9.4 Import `BrokersClient` component and render it
- [x] 9.5 Add `+ 새 브로커` button that opens the broker creation modal
- [x] 9.6 Wrap in proper layout div with padding/spacing

## 10. Copy Migration — Project Detail Page

- [x] 10.1 In `apps/web/app/(app)/orgs/[orgId]/projects/[projectId]/page.tsx`, replace all occurrences of "Site Groups" with "현장"
- [x] 10.2 Replace "New Site Group" button label with "새 현장"
- [x] 10.3 Replace dialog title "Create a new site group" with "새 현장 만들기"
- [x] 10.4 Replace form label "Site group name" with "현장 이름"
- [x] 10.5 Replace "No site groups yet" empty state with "아직 현장이 없습니다"
- [x] 10.6 Replace "Create a site group to organise your physical deployments" with "물리적 배치를 구성하기 위해 현장을 추가하세요" or similar
- [x] 10.7 Replace card description "site group" with "현장"

## 11. Copy Migration — brokers-client.tsx (Brokers List)

- [x] 11.1 In `apps/web/components/brokers/brokers-client.tsx`, replace heading "Sites in this group" with "이 현장의 브로커"
- [x] 11.2 Replace description "Sites represent distinct broker infrastructure..." with "브로커는 MQTT 메시지 브로커 인스턴스로, 장치 데이터를 수집하고 처리합니다."
- [x] 11.3 Replace action menu item "Delete site" with "브로커 삭제"
- [x] 11.4 Update table headers if needed (e.g., "Site name" → "브로커 이름")

## 12. Copy Migration — broker-form.tsx (Broker Creation/Edit)

- [x] 12.1 In `apps/web/components/domain/broker-form.tsx`, replace form label "Site name" with "브로커 이름"
- [x] 12.2 Replace label "Broker" with "종류" or "브로커 종류"
- [x] 12.3 Replace button text "Create site" with "브로커 추가"
- [x] 12.4 Replace button text "Save changes" with "변경 사항 저장"
- [x] 12.5 Update any form field placeholders to Korean equivalents (e.g., "production-mqtt-broker")

## 13. Copy Migration — app-shell.tsx (Sidebar)

- [x] 13.1 In `apps/web/components/layout/app-shell.tsx`, find the nav section
- [x] 13.2 Add new menu item for "All Sites (현장)" with link to `/orgs/${currentOrgId}/sites`
- [x] 13.3 Place it logically (e.g., below "Projects" or in a separate section)
- [x] 13.4 Verify the link is functional (page will be a stub in next section)

## 14. Copy Migration — site-groups/[siteGroupId] to sites/[siteId]

- [x] 14.1 Search for any remaining hardcoded "site-groups" strings in layout/breadcrumb components
- [x] 14.2 Update breadcrumb logic to show 현장 names and hierarchy in Korean
- [x] 14.3 Verify breadcrumbs display correctly on all sub-pages

## 15. Copy Migration — Org Settings Delete Copy

- [x] 15.1 In `apps/web/app/(app)/orgs/[orgId]/settings/page.tsx`, find the "Delete organisation" section
- [x] 15.2 Replace English danger message with Korean: "이 작업은 되돌릴 수 없습니다. 모든 프로젝트와 현장이 영구적으로 삭제됩니다."
- [x] 15.3 Verify the message is clear and actionable

## 16. Tab Order Reshuffle — sites/[siteId]/site-tab-client.tsx

- [x] 16.1 In `apps/web/app/(app)/orgs/[orgId]/projects/[projectId]/sites/[siteId]/site-tab-client.tsx`, locate the `TABS` array
- [x] 16.2 Update order to: `Canvas | Dashboard | Devices | Gateways | Brokers`
- [x] 16.3 Verify URL suffixes are correct: `['', '/dashboard', '/devices', '/gateways', '/brokers']`
- [x] 16.4 Update any labels if needed (e.g., "Sites" → "브로커")

## 17. Tab Order Reshuffle — sites/[siteId]/layout.tsx

- [x] 17.1 In the layout file, verify the TABS array matches what's in site-tab-client.tsx
- [x] 17.2 Ensure breadcrumb is passed correctly to all tab routes

## 18. Empty State Cards — Brokers Tab

- [x] 18.1 Create brokers empty state component or inline UI: dashed border card
- [x] 18.2 Add icon and heading: "아직 브로커가 없습니다"
- [x] 18.3 Add description: "이 현장에서 사용할 MQTT 브로커를 추가하세요"
- [x] 18.4 Add primary CTA button: "새 브로커 추가" (triggers modal)
- [x] 18.5 Style to match existing empty states in the app

## 19. Broker Creation Modal

- [x] 19.1 Create or update a modal dialog for broker creation in the Brokers tab
- [x] 19.2 Button `+ 새 브로커` on brokers list page opens this modal
- [x] 19.3 Modal uses `BrokerForm` component inside
- [x] 19.4 On successful submit, modal closes and list refreshes (`trpc.broker.list.invalidate()`)
- [x] 19.5 On error, show error message inside modal

## 20. Site Empty State — Project Detail

- [x] 20.1 In project detail page, create empty state when site list is empty
- [x] 20.2 Dashed border card with icon
- [x] 20.3 Headline: "아직 현장이 없습니다"
- [x] 20.4 Description: "Add your first 현장 to organize physical deployments"
- [x] 20.5 CTA button: "새 현장"

## 21. Breadcrumb Rendering

- [x] 21.1 Verify breadcrumb component renders 현장 names at the site detail level
- [x] 21.2 Breadcrumb path example: Projects > 프로젝트 이름 > 현장 이름
- [x] 21.3 Test on a few routes (canvas, devices, gateways, brokers)

## 22. Placeholder "All Sites" Page

- [x] 22.1 Create `apps/web/app/(app)/orgs/[orgId]/sites/page.tsx`
- [x] 22.2 Add a simple layout with heading "All Sites (현장)"
- [x] 22.3 Add a TODO comment: "TODO: Implement org-level All Sites listing and management. See design.md Decision 11."
- [x] 22.4 For now, show placeholder text: "This page will list all sites (현장) across all projects in this organisation. Coming soon."
- [x] 22.5 Ensure layout and breadcrumbs are correct

## 23. TypeScript Compilation Check

- [x] 23.1 Run `pnpm -r run typecheck` from project root
- [x] 23.2 Verify all workspace packages pass type-checking
- [x] 23.3 Fix any remaining import errors or type mismatches

## 24. Redirect Testing

- [x] 24.1 Start dev server: `pnpm dev`
- [x] 24.2 Navigate to old URL: `/orgs/org1/projects/proj1/site-groups/sg1/`
- [x] 24.3 Verify browser redirects to `/orgs/org1/projects/proj1/sites/sg1/` (address bar shows new URL)
- [x] 24.4 Verify HTTP response code is 308 (use DevTools Network tab)
- [x] 24.5 Test nested route redirect: `/orgs/org1/projects/proj1/site-groups/sg1/devices` → `/orgs/org1/projects/proj1/sites/sg1/devices`

## 25. Route Param Propagation Testing

- [x] 25.1 Open a site detail page from the project list (e.g., click on a site card)
- [x] 25.2 Verify the URL shows `/sites/[siteId]` (with actual ID)
- [x] 25.3 Navigate through tabs (Canvas, Dashboard, Devices, Gateways, Brokers)
- [x] 25.4 Verify each tab loads correctly and param is preserved
- [x] 25.5 Verify layout/header render correctly on each tab

## 26. Brokers Tab Testing

- [x] 26.1 Open Brokers tab on a site detail page
- [x] 26.2 If site has 0 brokers, verify empty state displays correctly
- [x] 26.3 Click `+ 새 브로커` button, verify modal opens
- [x] 26.4 Fill out broker creation form (if backend supports test data, create a real broker)
- [x] 26.5 Verify list refreshes after submit
- [x] 26.6 Verify broker deletion works (if applicable)

## 27. Korean Copy Rendering

- [x] 27.1 Open site detail, project detail, org settings pages
- [x] 27.2 Verify all Korean text (현장, 브로커, etc.) renders correctly (no encoding/display issues)
- [x] 27.3 Check on multiple browsers (Chrome, Firefox, Safari) if possible
- [x] 27.4 Verify Korean labels in breadcrumbs, buttons, form fields

## 28. Sidebar "All Sites" Link Testing

- [x] 28.1 Open app shell with sidebar visible
- [x] 28.1 Verify "All Sites (현장)" menu item appears
- [x] 28.2 Click it, verify it navigates to `/orgs/[orgId]/sites`
- [x] 28.3 Verify placeholder page displays with TODO comment

## 29. Smoke Test — tRPC Calls

- [x] 29.1 Open project detail page, create a new site (현장)
- [x] 29.2 Verify site appears in list (trpc.site.list called correctly)
- [x] 29.3 Open site detail, verify data loads (layout queries work)
- [x] 29.4 If broker list exists, verify Brokers tab shows them (trpc.broker.list called)
- [x] 29.5 Try to create a broker (if backend supports), verify trpc.broker.create mutation works

## 30. Form Labels Verification

- [x] 30.1 Open site creation modal on project detail
- [x] 30.2 Verify form label says "현장 이름"
- [x] 30.3 Open broker creation modal
- [x] 30.4 Verify form labels are in Korean (브로커 이름, 종류, 수집 방향, etc.)
- [x] 30.5 Verify button text ("브로커 추가", "변경 사항 저장") is correct

## 31. Edge Cases — Long Names

- [x] 31.1 Test with long site/현장 names in breadcrumbs (verify layout doesn't break)
- [x] 31.2 Test with long broker names in list (verify table doesn't overflow)

## 32. Accessibility Check (Optional)

- [x] 32.1 Verify form labels are properly associated with inputs
- [x] 32.2 Verify buttons have proper ARIA labels (especially modal close buttons)
- [x] 32.3 Verify keyboard navigation works in modal (Tab, Escape)

## 33. Cleanup — Remove Back-Compat Code

- [x] 33.1 Verify no code remains calling `useSiteGroupInbound` (should be `useSiteInbound` now)
- [x] 33.2 Verify no code imports from old `sites-client` path (should be `brokers-client`)
- [x] 33.3 Search codebase for any `SiteForm` imports (should be `BrokerForm`)
- [x] 33.4 Search for any remaining references to old component names and update them

## 34. Documentation Update

- [x] 34.1 Add a note to `docs/` or project README about the URL change (if applicable)
- [x] 34.2 Update any internal wikis or developer guides referencing old URLs

## 35. Final Validation

- [x] 35.1 Run full test suite: `pnpm -r run test`
- [x] 35.2 Verify no new test failures (tests should pass with updated imports/names)
- [x] 35.3 Run linter: `pnpm -r run lint`
- [x] 35.4 Fix any linting errors

## 36. OpenSpec Spec File Validation

- [x] 36.1 Run `openspec validate rename-site-hierarchy-ui --strict`
- [x] 36.2 Fix any validation errors (requirements without scenarios, etc.)

## 37. Git Commit Organization

- [x] 37.1 Organize commits into logical chunks (e.g., route folder rename, component renames, copy updates, tRPC updates, tests)
- [x] 37.2 Ensure each commit has a clear, descriptive message
- [x] 37.3 Reference the change ID in commit body: `openspec: rename-site-hierarchy-ui`

## 38. Final Review

- [x] 38.1 Manually review all changed files for consistency (naming, spacing, imports)
- [x] 38.2 Verify no debug code or TODOs left behind (except the "All Sites" placeholder)
- [x] 38.3 Check that all tRPC calls use correct namespaces (`trpc.site.*` for 현장, `trpc.broker.*` for broker)
- [x] 38.4 Confirm all Korean copy is grammatically correct (ask native speaker if available)

## 39. Update OpenSpec Task Status

- [x] 39.1 Mark all tasks in this list as complete (`[x]`)
- [x] 39.2 Update `openspec/changes/rename-site-hierarchy-ui/proposal.md` status (if there's a status field)

## 40. Prepare for Archive

- [x] 40.1 Ensure all acceptance tests pass
- [x] 40.2 Create a summary of changes for the PR/commit message
- [x] 40.3 Note any known issues or deferred work (e.g., real "All Sites" page)

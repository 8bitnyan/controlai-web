---
name: "Rename Site Hierarchy UI"
overview: "Apply the deferred UI rename from restructure-site-hierarchy: rename Next.js routes /site-groups/[siteGroupId] → /sites/[siteId] with 308 redirects, rename internal components (sites-client → brokers-client, site-form → broker-form, use-sitegroup-inbound → use-site-inbound, site-group-tab-client → site-tab-client), reorder site detail tabs to Canvas|Dashboard|Devices|Gateways|Brokers, build dedicated Brokers tab with creation modal and empty state, migrate user-facing copy to Korean (현장/브로커), migrate trpc.siteGroup.* → trpc.site.* in apps/web, add org-sidebar stub for All Sites (현장), and update org-delete copy. Scope is apps/web only; wire contracts (JWT, MQTT, tRPC input field names like siteGroupId) remain frozen per Decision 12."
created: "2026-05-30T00:00:00Z"
last_updated: "2026-05-30T00:00:00Z"
isProject: false
type: "spec"
change_id: "rename-site-hierarchy-ui"
plan_status: "done"
trigger: "slash apply rename-site-hierarchy-ui — apply the UI follow-up to restructure-site-hierarchy"
todos:
  - id: redirects-next-config
    content: "Add 308 permanent redirects (bare + nested) from /site-groups/[siteGroupId] → /sites/[siteId] in apps/web/next.config.ts with explanatory comment"
    status: done
  - id: interface-designer-brokers-surface
    content: "Run Interface-Designer to author design guidance for Brokers-tab empty state, broker-creation modal, sites empty state, sidebar All Sites stub, Korean-first label tone — write docs under .slash/design/"
    status: done
  - id: route-folder-rename
    content: "git mv route folder site-groups/[siteGroupId] → sites/[siteId] and inner sites/ subroute → brokers/ (SERIALIZING — blocks all D-phase work)"
    status: done
  - id: components-sites-folder-rename
    content: "git mv apps/web/components/sites/ → apps/web/components/brokers/ and sites-client.tsx → brokers-client.tsx; rename export SitesClient → BrokersClient"
    status: done
  - id: site-form-file-rename
    content: "git mv apps/web/components/domain/site-form.tsx → broker-form.tsx; rename export SiteForm → BrokerForm; rename props interface SiteFormProps → BrokerFormProps"
    status: done
  - id: hook-rename-and-cleanup
    content: "git mv apps/web/hooks/use-sitegroup-inbound.ts → use-site-inbound.ts; promote useSiteInbound to primary export; remove back-compat alias useSiteGroupInbound"
    status: done
  - id: tab-client-rename
    content: "git mv site-group-tab-client.tsx → site-tab-client.tsx inside renamed route folder; rename export SiteGroupTabClient → SiteTabClient"
    status: done
  - id: layout-tsx-update
    content: "In sites/[siteId]/layout.tsx: rename params.siteGroupId → siteId, update import path to ./site-tab-client + SiteTabClient, replace TABS array with Canvas|Dashboard|Devices|Gateways|Brokers order and Korean Brokers label"
    status: done
  - id: canvas-page-params-update
    content: "In sites/[siteId]/page.tsx (canvas): rename params.siteGroupId → siteId; keep siteGroupId prop name on <Canvas /> at wire boundary (frozen)"
    status: done
  - id: dashboard-page-params-update
    content: "In sites/[siteId]/dashboard/page.tsx: rename params.siteGroupId → siteId; keep siteGroupId at any wire/prop boundary that is frozen"
    status: done
  - id: devices-page-params-update
    content: "In sites/[siteId]/devices/page.tsx: rename params.siteGroupId → siteId; preserve frozen prop names downstream"
    status: done
  - id: gateways-page-params-update
    content: "In sites/[siteId]/gateways/page.tsx and gateways/[gatewayId]/{page,register/page,provision/page}.tsx: rename params.siteGroupId → siteId; preserve frozen prop names downstream"
    status: done
  - id: brokers-page-tsx-create
    content: "Convert renamed sites/[siteId]/brokers/page.tsx (was sites/page.tsx): rename params, swap import to BrokersClient, add Korean heading 브로커 + description, add + 새 브로커 button wired to creation modal"
    status: done
  - id: brokers-client-update
    content: "In components/brokers/brokers-client.tsx: keep tRPC namespace trpc.broker.*; migrate copy to Korean (이 현장의 브로커, description, 브로커 삭제, table headers); wire empty state per design; expose modal-open prop or local state for creation modal"
    status: done
  - id: broker-form-update
    content: "In components/domain/broker-form.tsx: migrate copy to Korean (브로커 이름, 종류, 수집 방향, 처리량 등급, 보존 기간, 브로커 추가, 변경 사항 저장, error/saving states); keep tRPC input wire fields siteGroupId frozen; rename internal variables only"
    status: done
  - id: project-detail-trpc-and-copy
    content: "In projects/[projectId]/page.tsx: migrate trpc.siteGroup.* → trpc.site.* (7 call sites: list/create/delete + 2 invalidations + mutations); keep wire input field siteGroupId; rename local variable names (siteGroups → sites, createSiteGroup → createSite, deleteSiteGroup → deleteSite); migrate ALL copy to Korean (현장, 새 현장, 새 현장 만들기, 현장 이름, 아직 현장이 없습니다, empty-state description, card footer, delete-dialog resource type); update href to /sites/{id}"
    status: done
  - id: usesiteinbound-importers-update
    content: "Update 4 importers (canvas.tsx L31, device-tree.tsx L6, live-broker-log.tsx L4, sensor-io-stream.tsx L7) to import { useSiteInbound } from '@/hooks/use-site-inbound' and update call sites"
    status: done
  - id: app-shell-sidebar-update
    content: "In components/layout/app-shell.tsx: insert new sidebar nav item 'All Sites (현장)' → /orgs/${currentOrg.id}/sites in main nav block (after Projects, before Instances), with appropriate icon"
    status: done
  - id: org-settings-delete-copy
    content: "In orgs/[orgId]/settings/page.tsx L239: replace 'All projects and site groups will be permanently deleted.' with Korean copy '이 작업은 되돌릴 수 없습니다. 모든 프로젝트와 현장이 영구적으로 삭제됩니다.'"
    status: done
  - id: all-sites-placeholder-page
    content: "Create new file apps/web/app/(app)/orgs/[orgId]/sites/page.tsx with placeholder heading 'All Sites (현장)', TODO comment referencing design.md Decision 11, and placeholder body text"
    status: done
  - id: breadcrumb-audit
    content: "Audit apps/web for any remaining 'site-groups' string in breadcrumb logic / hardcoded paths / aria labels; ensure breadcrumb renders 현장 names in Korean hierarchy on sites/[siteId] subtree"
    status: done
  - id: residual-symbol-sweep
    content: "Grep apps/web for residual symbols: SitesClient | SiteForm | SiteFormProps | SiteGroupTabClient | useSiteGroupInbound | from '@/components/sites' | from '@/hooks/use-sitegroup-inbound' — fix any stragglers; confirm zero matches"
    status: done
  - id: vitest-redirect-and-route
    content: "Add/extend vitest tests: 308 redirect entries present in next.config (bare + nested), TABS array order, brokers-client empty state Korean copy, site-form Korean labels (apps/web/test/ or co-located *.test.tsx)"
    status: done
  - id: typecheck-gate
    content: "Run pnpm -r run typecheck from repo root; verify zero errors across workspace"
    status: done
  - id: lint-gate
    content: "Run pnpm -r run lint; fix lint regressions introduced by rename"
    status: done
  - id: test-gate
    content: "Run pnpm -r run test; verify all suites pass (including new redirect/copy tests)"
    status: done
  - id: manual-smoke-redirect
    content: "Manual smoke: pnpm dev; hit /orgs/o/projects/p/site-groups/sg/{,/devices,/dashboard,/gateways} → confirm 308 + redirected URL in address bar (Network tab)"
    status: done
  - id: manual-smoke-tabs-and-modal
    content: "Manual smoke: open a site, walk tabs Canvas|Dashboard|Devices|Gateways|Brokers, open Brokers empty state, click + 새 브로커, verify modal renders broker-form with Korean labels, submit, list refreshes via trpc.broker.list.invalidate"
    status: done
  - id: manual-smoke-korean-copy
    content: "Manual smoke: project detail page (Korean 현장 copy, empty state), Brokers tab (Korean 브로커 copy, empty state), org-settings delete dialog (Korean copy), sidebar All Sites (현장) item, placeholder /orgs/o/sites page"
    status: done
  - id: openspec-validate
    content: "Run openspec validate rename-site-hierarchy-ui --strict and fix any spec validation errors (DO NOT edit openspec/ files — flag back to mad-agent if any)"
    status: done
  - id: final-review-and-commit-org
    content: "Final pass: review changed-file diff for consistency, organize git commits into logical chunks (redirects | route folder rename | component renames | param updates | tRPC migration | copy migration | sidebar+settings+placeholder | tests), commit with 'openspec: rename-site-hierarchy-ui' trailer"
    status: done
---

# Plan: Rename Site Hierarchy UI

## Background & Research

### Source documents (read in full)
- `openspec/changes/rename-site-hierarchy-ui/proposal.md` (91 lines)
- `openspec/changes/rename-site-hierarchy-ui/design.md` (260 lines, 16 locked decisions)
- `openspec/changes/rename-site-hierarchy-ui/tasks.md` (292 lines, 40 sections)

### Reality vs. tasks.md — important deviations

tasks.md assumes `next.config.ts` lives at the repo root and the `trpc.site.*` → `trpc.broker.*` rename in `brokers-client.tsx` / `device-node.tsx` is pending. The codebase says otherwise:

1. **`next.config.ts` lives at `apps/web/next.config.ts`** (8 lines, no `redirects()` yet — must be added). There is no `next.config.ts` at the repo root.
2. **`sites-client.tsx` and `device-node.tsx` already use `trpc.broker.*`** — the parent `restructure-site-hierarchy` change migrated those call sites. Tasks 7 and 8 of tasks.md are largely NO-OPS for the namespace migration; only copy/import-path work remains there.
3. **`site-form.tsx` has zero importers in apps/web today** — it is an orphan. Wiring it into the new Brokers-tab creation modal (Section 19) is therefore a real integration step, not a pure rename.
4. **The only file still calling `trpc.siteGroup.*` is `apps/web/app/(app)/orgs/[orgId]/projects/[projectId]/page.tsx`** (7 call sites). That is the single hot spot for the apps/web tRPC namespace migration.

### Current route tree (to be renamed)

`apps/web/app/(app)/orgs/[orgId]/projects/[projectId]/site-groups/[siteGroupId]/`
- `layout.tsx` — server layout, declares `TABS`, builds `base = /orgs/.../site-groups/${siteGroupId}`
- `page.tsx` — Canvas (ReactFlow) page
- `site-group-tab-client.tsx` — client tab nav
- `sites/page.tsx` — current Sites (broker) list page; renders `<SitesClient />`
- `devices/page.tsx`
- `dashboard/page.tsx`
- `gateways/page.tsx`
- `gateways/[gatewayId]/{page,register/page,provision/page}.tsx`

### Current TABS array (apps/web/app/(app)/orgs/[orgId]/projects/[projectId]/site-groups/[siteGroupId]/layout.tsx, lines 16-22)

```ts
const TABS = [
  { label: 'Canvas', suffix: '' },
  { label: 'Sites', suffix: '/sites' },
  { label: 'Devices', suffix: '/devices' },
  { label: 'Dashboard', suffix: '/dashboard' },
  { label: 'Gateways', suffix: '/gateways' },
] as const;
```

Target (Decision 5 — Canvas | Dashboard | Devices | Gateways | Brokers):

```ts
const TABS = [
  { label: 'Canvas', suffix: '' },
  { label: 'Dashboard', suffix: '/dashboard' },
  { label: 'Devices', suffix: '/devices' },
  { label: 'Gateways', suffix: '/gateways' },
  { label: '브로커', suffix: '/brokers' },
] as const;
```

### Param destructuring pattern (every page.tsx / layout.tsx in the tree)

```ts
// layout.tsx L9-13, L25, L42
interface Props {
  params: Promise<{ orgId: string; projectId: string; siteGroupId: string }>;
}
const { orgId, projectId, siteGroupId } = await params;
const base = `/orgs/${orgId}/projects/${projectId}/site-groups/${siteGroupId}`;
// canvas page.tsx L9, L14, L23 — same shape, passes siteGroupId={siteGroupId} prop
// sites/page.tsx L7, L11, L28 — passes <SitesClient orgId={orgId} projectId={projectId} siteGroupId={siteGroupId} />
// devices/page.tsx L7, L11, L28 — same shape
// gateways/page.tsx L10, L15, L33 — same shape
// dashboard/page.tsx L11, L15, L44 — same shape
```

After rename: type `siteId: string`, destructure `siteId`, build `base = /orgs/${orgId}/projects/${projectId}/sites/${siteId}`. **Prop values passed downstream to Canvas / DashboardGrid / DevicesClient / GatewaysClient KEEP the name `siteGroupId={siteId}` at the wire boundary** (Decision 12 — siteGroupId stays frozen on tRPC input field, and all four child components key their tRPC queries on `siteGroupId`).

### sites/page.tsx (becomes brokers/page.tsx) — current shape

```ts
// L1-4 imports
import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth-server';
import { prisma } from '@controlai-web/db';
import { SitesClient } from '@/components/sites/sites-client';
// L26-30 render
<div className="p-6 space-y-4">
  <SitesClient orgId={orgId} projectId={projectId} siteGroupId={siteGroupId} />
</div>
```

Target: import path `@/components/brokers/brokers-client`, render `<BrokersClient orgId={orgId} projectId={projectId} siteGroupId={siteId} />` plus Korean heading block + `+ 새 브로커` modal trigger (Section 9 + 19).

### sites-client.tsx (becomes brokers-client.tsx) — current shape

71 lines. Already on `trpc.broker.*` namespace. English strings to migrate (with line numbers):

- L21: "Loading sites…" → "브로커 불러오는 중…"
- L22: "No sites yet. Add broker nodes to the canvas and click Apply." → empty-state per Decision 8 ("아직 브로커가 없습니다" + description "이 현장에서 사용할 MQTT 브로커를 추가하세요" + CTA "새 브로커 추가")
- L27: "Sites in this group" → "이 현장의 브로커"
- L28: "Sites represent distinct broker infrastructure instances mapped to your canvas broker nodes." → "브로커는 MQTT 메시지 브로커 인스턴스로, 장치 데이터를 수집하고 처리합니다."
- L32: Table headers "Node / Name", "Kind", "Site ID", "Tenant ID", "SNI", "Bridge Cert", "Actions" — rename header "Node / Name" to keep parity, plan a Korean header pass with mad-agent if needed.
- L40: "Unbound", L41: "Drift: bound node missing from canvas" — keep English (operator/debug terms) unless designer says otherwise
- L52: "Issue mqtt-bridge cert (Coming soon)" — keep English
- L53: "Detach from canvas" → keep English (debug/admin action)
- L54: "Delete site" → "브로커 삭제"

Pattern for empty state to mirror (gateways-client.tsx L71-72):

```tsx
<div className="rounded-lg border border-dashed py-12 text-center text-sm text-muted-foreground">
  No gateways yet — click New gateway to add one.
</div>
```

### site-form.tsx (becomes broker-form.tsx) — current shape

215 lines. Already on `trpc.broker.create` / `trpc.broker.update`. Wire input field `siteGroupId` stays frozen (Decision 12). Korean copy migration (with line numbers):

- L126 "Site name" → "브로커 이름"
- L138 "Broker" → "종류"
- L145 "Select broker" → "종류 선택"
- L155 "Ingest direction" → "수집 방향"
- L162 "Select direction" → "방향 선택"
- L172 "Throughput tier" → "처리량 등급"
- L179 "Select tier" → "등급 선택"
- L189 "Retention" → "보존 기간"
- L196 "Select retention" → "보존 기간 선택"
- L208 "Saving…" / "Creating…" → "저장 중…" / "생성 중…"
- L210 "Save changes" / "Create site" → "변경 사항 저장" / "브로커 추가"
- L113 "Failed to save site" → "브로커 저장에 실패했습니다"

### use-sitegroup-inbound.ts (becomes use-site-inbound.ts) — current shape

35 lines. `useSiteGroupInbound` is the primary export at L7; `useSiteInbound` is a back-compat alias at L35. After rename: `useSiteInbound` is the primary; the alias is **deleted** (Decision 16). Importer fan-out (4 sites — all use the primary name today, not the alias):

- `apps/web/components/devices/live-broker-log.tsx` L4 import, L231 usage
- `apps/web/components/devices/device-tree.tsx` L6 import, L258 usage
- `apps/web/components/canvas/canvas.tsx` L31 import, L171 usage
- `apps/web/components/dashboard/widgets/sensor-io-stream.tsx` L7 import, L225 usage

### projects/[projectId]/page.tsx — tRPC migration call sites

7 call sites (all `trpc.siteGroup.*` → `trpc.site.*`), input field `siteGroupId` stays frozen on the wire:

```ts
// L30 trpc.siteGroup.list.useQuery({ projectId, orgId })
// L36 trpc.siteGroup.create.useMutation
// L38 utils.siteGroup.list.invalidate({ projectId, orgId })
// L44 trpc.siteGroup.delete.useMutation
// L46 utils.siteGroup.list.invalidate({ projectId, orgId })
// L53 createSiteGroup.mutateAsync({ projectId, name: siteGroupName, orgId })
// L144 deleteSiteGroup.mutateAsync({ siteGroupId: sg.id, orgId })  // siteGroupId input field FROZEN
```

Korean copy migration (with line numbers from explorer):
- L69 "Site Groups" → "현장"
- L76 "New Site Group" → "새 현장"
- L81 "Create a new site group" → "새 현장 만들기"
- L90 "Site group name" → "현장 이름"
- L123 "No site groups yet" → "아직 현장이 없습니다"
- L125 "Create a site group to organise your physical deployments." → "Add your first 현장 to organize physical deployments" (Decision 9 — bilingual)
- L135 navigation href `/site-groups/${sg.id}` → `/sites/${sg.id}`
- L142 "site group" → "현장"
- L151 "Site group" (card footer) → "현장"

### app-shell.tsx (sidebar)

148 lines. Current main nav items (L42-60):
- L45 "Projects" → `/orgs/${currentOrg.id}/projects`
- L50 "Instances" → `/orgs/${currentOrg.id}/instances`
- L55 "Settings" → `/orgs/${currentOrg.id}/settings`

Insertion target for new "All Sites (현장)" item: between Projects and Instances (Decision 11), linking to `/orgs/${currentOrg.id}/sites` (placeholder page is a separate todo).

### org settings delete copy

`apps/web/app/(app)/orgs/[orgId]/settings/page.tsx` L239:

```ts
"All projects and site groups will be permanently deleted."
```

→ Decision 14 Korean copy: `"이 작업은 되돌릴 수 없습니다. 모든 프로젝트와 현장이 영구적으로 삭제됩니다."`

### next.config.ts (apps/web/next.config.ts) — current shape

8 lines. No `redirects()`. Target shape (Decision 1):

```ts
// In NextConfig:
async redirects() {
  return [
    // 308 permanent redirects for the rename-site-hierarchy-ui change.
    // See openspec/changes/rename-site-hierarchy-ui/design.md Decision 1.
    // Old: /orgs/.../site-groups/[siteGroupId][/...]
    // New: /orgs/.../sites/[siteGroupId][/...]
    // (param name preserved at the wire — UI aliases siteId = siteGroupId)
    {
      source: '/orgs/:orgId/projects/:projectId/site-groups/:siteGroupId',
      destination: '/orgs/:orgId/projects/:projectId/sites/:siteGroupId',
      permanent: true,
    },
    {
      source: '/orgs/:orgId/projects/:projectId/site-groups/:siteGroupId/:path*',
      destination: '/orgs/:orgId/projects/:projectId/sites/:siteGroupId/:path*',
      permanent: true,
    },
  ];
}
```

### Design-system gaps (Interface-Designer round recommended)

`.slash/design/DESIGN.md` covers Multi-Site Architecture, Sites Panel, Apply Preview, broker-node provisioning states — but does NOT explicitly cover:
- Empty-state pattern (dashed-border card recipe)
- Broker-creation modal (size, layout, footer button order)
- Sidebar nav item (icon + label tone) for All Sites
- Korean typography (line-height, weight pairings with the existing Inter-based stack)
- Tone for bilingual copy (e.g., empty-state description "Add your first 현장 …")

**Recommendation**: run Interface-Designer BEFORE the D-phase UI work (brokers-page, brokers-client copy, broker-form Korean, app-shell sidebar, all-sites placeholder) so coders have a definitive design reference. Output should land under `.slash/design/` (e.g., `brokers-tab.md`, `empty-states.md`, `sidebar-nav-all-sites.md`, `korean-typography.md`).

### External research

None required for this change — all decisions are locked in design.md, and the technology stack (Next.js 14+ app router redirects, shadcn dialog, existing tRPC client) is already in use across the codebase.

## Testing Plan

Per repo conventions: vitest for unit/integration in apps/web, then `pnpm -r run typecheck` + `pnpm -r run lint` + `pnpm -r run test`. Manual smoke tests for browser-level UX. **Write tests BEFORE the matching implementation changes when feasible (TDD).**

- [ ] `vitest-redirect-and-route`: Add tests asserting (a) `next.config.ts` exports both 308 redirect entries (bare + nested) with `permanent: true`; (b) TABS array order is `Canvas | Dashboard | Devices | Gateways | 브로커` with correct suffixes; (c) brokers-client renders empty-state Korean copy when broker list is empty; (d) broker-form labels render Korean strings ("브로커 이름", "변경 사항 저장", etc.).
- [ ] `manual-smoke-redirect`: Browser-level — `pnpm dev`, hit `/orgs/o/projects/p/site-groups/sg{,/devices,/dashboard,/gateways}`, confirm 308 status (Network tab) and address-bar URL flips to `/sites/sg…`.
- [ ] `manual-smoke-tabs-and-modal`: Browser-level — open a site, walk tabs in new order, open Brokers empty state, click `+ 새 브로커`, verify modal renders broker-form with Korean labels, submit, list refreshes.
- [ ] `manual-smoke-korean-copy`: Browser-level — project detail (Korean 현장 copy + empty state), Brokers tab (Korean 브로커 copy + empty state), org-settings delete dialog (Korean copy), sidebar "All Sites (현장)" item, placeholder `/orgs/o/sites` page.
- [ ] `typecheck-gate`: `pnpm -r run typecheck` — zero errors.
- [ ] `lint-gate`: `pnpm -r run lint` — fix any regressions.
- [ ] `test-gate`: `pnpm -r run test` — all suites pass.
- [ ] `openspec-validate`: `openspec validate rename-site-hierarchy-ui --strict` — flag any errors back to mad-agent (planner / coder must NOT edit openspec/ files).

## Implementation Plan

Strict TDD: where a behavior is testable (redirects, TABS order, copy rendering), the matching `vitest-redirect-and-route` cases land BEFORE the implementation that satisfies them.

### Phase A — Standalone setup (parallel-safe; no collisions with B/C/D)

- [ ] `redirects-next-config`: Add 308 redirect entries (bare + nested) to `apps/web/next.config.ts` with explanatory comment block linking to design.md Decision 1.
- [ ] `interface-designer-brokers-surface`: Run Interface-Designer subagent to produce design guidance for the new UI surfaces (Brokers-tab empty state + creation modal, Sites empty state, Sidebar All Sites stub, Korean-first label tone). Output under `.slash/design/` (e.g., `brokers-tab.md`, `empty-states.md`, `sidebar-nav-all-sites.md`, `korean-typography.md`). Must complete before D-phase UI surfaces (`brokers-page-tsx-create`, `brokers-client-update`, `broker-form-update`, `app-shell-sidebar-update`, `all-sites-placeholder-page`, `project-detail-trpc-and-copy` empty-state portion).

### Phase B — Route folder rename (SERIALIZING — blocks Phase C and Phase D)

- [ ] `route-folder-rename`: Two-step `git mv`:
  1. `git mv 'apps/web/app/(app)/orgs/[orgId]/projects/[projectId]/site-groups' 'apps/web/app/(app)/orgs/[orgId]/projects/[projectId]/sites'`
  2. `git mv 'apps/web/app/(app)/orgs/[orgId]/projects/[projectId]/sites/[siteGroupId]' 'apps/web/app/(app)/orgs/[orgId]/projects/[projectId]/sites/[siteId]'`
  3. `git mv 'apps/web/app/(app)/orgs/[orgId]/projects/[projectId]/sites/[siteId]/sites' 'apps/web/app/(app)/orgs/[orgId]/projects/[projectId]/sites/[siteId]/brokers'`
  4. Confirm `git status` shows three renames; commit on its own to keep blame attribution clean.

### Phase C — Component file renames (parallel-safe after B; each rename touches a distinct file)

- [ ] `components-sites-folder-rename`: `git mv apps/web/components/sites apps/web/components/brokers` THEN `git mv apps/web/components/brokers/sites-client.tsx apps/web/components/brokers/brokers-client.tsx` THEN inside the file rename export `SitesClient` → `BrokersClient`. (Copy migration is in D-phase `brokers-client-update`.)
- [ ] `site-form-file-rename`: `git mv apps/web/components/domain/site-form.tsx apps/web/components/domain/broker-form.tsx`; rename export `SiteForm` → `BrokerForm`; rename `SiteFormProps` → `BrokerFormProps`. (Copy migration is in D-phase `broker-form-update`.)
- [ ] `hook-rename-and-cleanup`: `git mv apps/web/hooks/use-sitegroup-inbound.ts apps/web/hooks/use-site-inbound.ts`; promote `useSiteInbound` (currently the L35 alias) to the primary export with the original implementation body; delete the now-unused `useSiteGroupInbound` alias. **Importer rewiring is D-phase `usesiteinbound-importers-update` and MUST land in the same commit or immediately after.**
- [ ] `tab-client-rename`: `git mv 'apps/web/app/(app)/orgs/[orgId]/projects/[projectId]/sites/[siteId]/site-group-tab-client.tsx' 'apps/web/app/(app)/orgs/[orgId]/projects/[projectId]/sites/[siteId]/site-tab-client.tsx'`; rename export `SiteGroupTabClient` → `SiteTabClient`.

### Phase D — Per-file updates (parallel-by-file after B + C + Interface-Designer)

File-collision rule for parallelization: each task in this phase has an exclusive file allowlist. No two D tasks touch the same file. See Delegation Notes for batching.

- [ ] `layout-tsx-update`: One file — `apps/web/app/(app)/orgs/[orgId]/projects/[projectId]/sites/[siteId]/layout.tsx`. (a) rename param `siteGroupId` → `siteId` in interface + destructure; (b) update `base` URL string from `/site-groups/${siteGroupId}` → `/sites/${siteId}`; (c) update import path / type to `./site-tab-client` + `SiteTabClient`; (d) replace `TABS` array with the new order + Korean Brokers label; (e) ensure the `SiteTabClient` prop name matches the new export.
- [ ] `canvas-page-params-update`: One file — `sites/[siteId]/page.tsx` (canvas). Rename param `siteGroupId` → `siteId` in interface + destructure. Keep `<Canvas siteGroupId={siteId} … />` at the prop boundary (frozen).
- [ ] `dashboard-page-params-update`: One file — `sites/[siteId]/dashboard/page.tsx`. Rename param to `siteId`; pass `<DashboardGrid siteGroupId={siteId} … />` frozen.
- [ ] `devices-page-params-update`: One file — `sites/[siteId]/devices/page.tsx`. Rename param to `siteId`; pass `<DevicesClient siteGroupId={siteId} … />` frozen.
- [ ] `gateways-page-params-update`: Four files — `sites/[siteId]/gateways/page.tsx`, `gateways/[gatewayId]/page.tsx`, `gateways/[gatewayId]/register/page.tsx`, `gateways/[gatewayId]/provision/page.tsx`. Rename param to `siteId`; preserve child prop names.
- [ ] `brokers-page-tsx-create`: One file — `sites/[siteId]/brokers/page.tsx` (renamed from `sites/page.tsx` in Phase B). (a) rename param to `siteId`; (b) swap import to `@/components/brokers/brokers-client` + `BrokersClient`; (c) wrap with Korean heading block (`<h1>브로커</h1>` + description "브로커는 MQTT 메시지 브로커 인스턴스입니다."); (d) add `+ 새 브로커` button using shadcn `Dialog` from `@/components/ui/dialog` wrapping `BrokerForm`; (e) on success invalidate `trpc.broker.list` and close. **Requires Interface-Designer output.**
- [ ] `brokers-client-update`: One file — `apps/web/components/brokers/brokers-client.tsx`. (a) any straggler import path updates; (b) migrate copy per the Background section's line-numbered map (L21, L22 empty state, L27, L28, L54); (c) replace empty-state with dashed-border card per Interface-Designer pattern (headline "아직 브로커가 없습니다", description, CTA "새 브로커 추가" wired to the same Dialog/modal exposed by `brokers-page-tsx-create`); (d) keep tRPC namespace `trpc.broker.*` (already correct); (e) keep wire field `siteId` on `unbind` / `delete` mutations as today.
- [ ] `broker-form-update`: One file — `apps/web/components/domain/broker-form.tsx`. Migrate copy to Korean per the Background section's line-numbered map (L113, L126, L138, L145, L155, L162, L172, L179, L189, L196, L208, L210). KEEP `trpc.broker.create` / `trpc.broker.update` input field name `siteGroupId` and any `siteId` props frozen at the wire (Decision 12). Rename internal variable names only (`createSite`/`updateSite` local vars may become `createBroker`/`updateBroker` for clarity).
- [ ] `project-detail-trpc-and-copy`: One file — `apps/web/app/(app)/orgs/[orgId]/projects/[projectId]/page.tsx`. (a) migrate 7 tRPC call sites from `trpc.siteGroup.*` → `trpc.site.*` (L30 list, L36 create, L38 invalidate, L44 delete, L46 invalidate, L53 createSiteGroup.mutateAsync, L144 deleteSiteGroup.mutateAsync); (b) rename React variables `siteGroups → sites`, `createSiteGroup → createSite`, `deleteSiteGroup → deleteSite`, `siteGroupName → siteName`; (c) **KEEP the input field name `siteGroupId` on the L144 `deleteSiteGroup.mutateAsync({ siteGroupId: sg.id, orgId })` call** — Decision 12 wire-freeze; (d) migrate all Korean copy per the Background line-numbered map (L69, L76, L81, L90, L123, L125, L135 href, L142, L151); (e) add proper empty-state dashed-border card per Decision 9 / Interface-Designer pattern; (f) update navigation `href` from `/site-groups/${sg.id}` → `/sites/${sg.id}`. **Requires Interface-Designer output.**
- [ ] `usesiteinbound-importers-update`: Four files (distinct, parallel within this todo) — `components/canvas/canvas.tsx` (L31, L171), `components/devices/device-tree.tsx` (L6, L258), `components/devices/live-broker-log.tsx` (L4, L231), `components/dashboard/widgets/sensor-io-stream.tsx` (L7, L225). For each: replace `import { useSiteGroupInbound } from '@/hooks/use-sitegroup-inbound'` with `import { useSiteInbound } from '@/hooks/use-site-inbound'`; replace the call name at the usage line.
- [ ] `app-shell-sidebar-update`: One file — `apps/web/components/layout/app-shell.tsx`. Insert new nav item "All Sites (현장)" → `/orgs/${currentOrg.id}/sites` between L45 (Projects) and L50 (Instances), matching surrounding pattern + icon per Interface-Designer guidance. **Requires Interface-Designer output.**
- [ ] `org-settings-delete-copy`: One file — `apps/web/app/(app)/orgs/[orgId]/settings/page.tsx` L239. Replace English string with the locked Korean copy from Decision 14.
- [ ] `all-sites-placeholder-page`: New file — `apps/web/app/(app)/orgs/[orgId]/sites/page.tsx`. Server component with `<h1>All Sites (현장)</h1>`, TODO comment referencing `openspec/changes/rename-site-hierarchy-ui/design.md` Decision 11, and a placeholder paragraph: "This page will list all sites (현장) across all projects in this organisation. Coming soon." **Requires Interface-Designer output for layout/breadcrumb shell.**
- [ ] `breadcrumb-audit`: Read-mostly + targeted edit pass — grep `apps/web` for residual `'site-groups'` / `"Site Group"` / `siteGroupId` in breadcrumb-related files (search components/layout, components/*breadcrumb*, anywhere `/site-groups/` appears in a template literal). Verify breadcrumb renders 현장 names from DB on `sites/[siteId]/*` subtree (Decision 13). Touch only breadcrumb files surfaced by the audit; if those files overlap any other D task, serialize after that task.
- [ ] `residual-symbol-sweep`: Read-mostly verification — grep apps/web for `\bSitesClient\b`, `\bSiteForm\b`, `\bSiteFormProps\b`, `\bSiteGroupTabClient\b`, `\buseSiteGroupInbound\b`, `from '@/components/sites'`, `from '@/hooks/use-sitegroup-inbound'`, `from './site-group-tab-client'`. Resolve any stragglers in their owning files. Confirm zero matches.

### Phase E — Verification (sequential)

- [ ] `vitest-redirect-and-route`: Add the vitest cases described in Testing Plan. **Land tests BEFORE matching D-phase implementation** where feasible (TDD).
- [ ] `typecheck-gate`: `pnpm -r run typecheck` — zero errors.
- [ ] `lint-gate`: `pnpm -r run lint` — fix regressions.
- [ ] `test-gate`: `pnpm -r run test` — all suites pass.
- [ ] `manual-smoke-redirect`: Browser smoke per Testing Plan.
- [ ] `manual-smoke-tabs-and-modal`: Browser smoke per Testing Plan.
- [ ] `manual-smoke-korean-copy`: Browser smoke per Testing Plan.
- [ ] `openspec-validate`: `openspec validate rename-site-hierarchy-ui --strict`. If errors, **flag back to mad-agent** — coder/planner must NOT edit openspec/ files.
- [ ] `final-review-and-commit-org`: Review changed-file diff; organize commits into logical chunks (redirects | route folder rename | component renames | param updates | tRPC migration | copy migration | sidebar+settings+placeholder | tests). Add `openspec: rename-site-hierarchy-ui` trailer to each commit message body.

## Parallelization Plan

The plan exposes intentional serialization points and explicit parallel windows. Phase B (route folder rename) is the primary bottleneck.

| Phase | Tasks | Parallel? | Why |
|------|-------|----------|-----|
| **A** | `redirects-next-config`, `interface-designer-brokers-surface` | ✅ fully parallel | Touch entirely distinct files / surfaces. Designer output is needed before some D tasks but does NOT block Phase B/C. |
| **B** | `route-folder-rename` | ⛔ serializing | Touches the entire route subtree at once. All Phase C/D tasks that reference renamed paths must wait. |
| **C** | `components-sites-folder-rename`, `site-form-file-rename`, `hook-rename-and-cleanup`, `tab-client-rename` | ✅ fully parallel after B | Each touches a distinct file path. None reads or writes the same file as another. |
| **D** | per-file update tasks | ✅ parallel by file allowlist after B + C + Interface-Designer | One coder per file. See file-collision table below. |
| **E** | verification + commit org | ⛔ sequential | Each gate must pass before the next. |

### File-collision audit for Phase D (no two tasks share a file)

| File | Owning task |
|------|------------|
| `sites/[siteId]/layout.tsx` | `layout-tsx-update` (params + import + base URL + TABS reshuffle) |
| `sites/[siteId]/page.tsx` (canvas) | `canvas-page-params-update` |
| `sites/[siteId]/dashboard/page.tsx` | `dashboard-page-params-update` |
| `sites/[siteId]/devices/page.tsx` | `devices-page-params-update` |
| `sites/[siteId]/gateways/page.tsx` + 3 nested | `gateways-page-params-update` |
| `sites/[siteId]/brokers/page.tsx` (renamed sites/page.tsx) | `brokers-page-tsx-create` |
| `components/brokers/brokers-client.tsx` | `brokers-client-update` |
| `components/domain/broker-form.tsx` | `broker-form-update` |
| `projects/[projectId]/page.tsx` | `project-detail-trpc-and-copy` |
| `canvas.tsx`, `device-tree.tsx`, `live-broker-log.tsx`, `sensor-io-stream.tsx` | `usesiteinbound-importers-update` (4-file allowlist, internally parallel-safe) |
| `components/layout/app-shell.tsx` | `app-shell-sidebar-update` |
| `orgs/[orgId]/settings/page.tsx` | `org-settings-delete-copy` |
| `orgs/[orgId]/sites/page.tsx` (NEW) | `all-sites-placeholder-page` |
| breadcrumb-affected files (audit-driven) | `breadcrumb-audit` — must serialize after any other task that owns the same file |
| (read-mostly grep + targeted touch-ups) | `residual-symbol-sweep` — schedule LAST in Phase D |

## Delegation Notes

### Batch 1 — Setup (parallel)
- [ ] Coder A: `redirects-next-config` → files: `apps/web/next.config.ts`
- [ ] Interface-Designer: `interface-designer-brokers-surface` → files under `.slash/design/` (e.g., `brokers-tab.md`, `empty-states.md`, `sidebar-nav-all-sites.md`, `korean-typography.md`)
- [ ] Coder T: `vitest-redirect-and-route` (the redirect + TABS assertions can land now; copy assertions land after Batch 4 Interface-Designer output is settled) → files: `apps/web/test/**/*.test.tsx` (or co-located)

### Batch 2 — Serializing route-tree rename (single agent)
- [ ] Coder B: `route-folder-rename` → uses `git mv`; lands a standalone commit so blame is preserved. **All later batches block on this.**

### Batch 3 — Component renames (parallel after Batch 2)
- [ ] Coder C1: `components-sites-folder-rename` → files: `apps/web/components/sites/` (delete) + `apps/web/components/brokers/brokers-client.tsx` (new file from rename)
- [ ] Coder C2: `site-form-file-rename` → files: `apps/web/components/domain/site-form.tsx` (delete) + `apps/web/components/domain/broker-form.tsx` (new from rename)
- [ ] Coder C3: `hook-rename-and-cleanup` → files: `apps/web/hooks/use-sitegroup-inbound.ts` (delete) + `apps/web/hooks/use-site-inbound.ts` (new from rename)
- [ ] Coder C4: `tab-client-rename` → files: the file inside `sites/[siteId]/` only

### Batch 4 — Param updates (fan-out, fully parallel after Batches 2-3)
- [ ] Coder D1: `layout-tsx-update` → file: `sites/[siteId]/layout.tsx`
- [ ] Coder D2: `canvas-page-params-update` → file: `sites/[siteId]/page.tsx`
- [ ] Coder D3: `dashboard-page-params-update` → file: `sites/[siteId]/dashboard/page.tsx`
- [ ] Coder D4: `devices-page-params-update` → file: `sites/[siteId]/devices/page.tsx`
- [ ] Coder D5: `gateways-page-params-update` → files: `sites/[siteId]/gateways/page.tsx`, `gateways/[gatewayId]/page.tsx`, `gateways/[gatewayId]/register/page.tsx`, `gateways/[gatewayId]/provision/page.tsx`
- [ ] Coder D6: `usesiteinbound-importers-update` → files: `components/canvas/canvas.tsx`, `components/devices/device-tree.tsx`, `components/devices/live-broker-log.tsx`, `components/dashboard/widgets/sensor-io-stream.tsx`

### Batch 5 — UI surfaces (fan-out, parallel after Batches 2-3 + Interface-Designer; orthogonal to Batch 4)
- [ ] Coder E1: `brokers-page-tsx-create` → file: `sites/[siteId]/brokers/page.tsx`
- [ ] Coder E2: `brokers-client-update` → file: `components/brokers/brokers-client.tsx`
- [ ] Coder E3: `broker-form-update` → file: `components/domain/broker-form.tsx`
- [ ] Coder E4: `project-detail-trpc-and-copy` → file: `projects/[projectId]/page.tsx`
- [ ] Coder E5: `app-shell-sidebar-update` → file: `components/layout/app-shell.tsx`
- [ ] Coder E6: `org-settings-delete-copy` → file: `orgs/[orgId]/settings/page.tsx`
- [ ] Coder E7: `all-sites-placeholder-page` → file: `orgs/[orgId]/sites/page.tsx` (NEW)

### Batch 6 — Audit + verification (sequential)
- [ ] Coder F1: `breadcrumb-audit` (read + targeted edits; must serialize after any same-file owner)
- [ ] Coder F2: `residual-symbol-sweep` (last)
- [ ] Coder G: `typecheck-gate` → `lint-gate` → `test-gate` → manual smoke todos → `openspec-validate` → `final-review-and-commit-org`

### Dependencies summary
- A (parallel) → B (single, blocking) → C (parallel) + A:Interface-Designer → D Batch 4 + D Batch 5 (parallel) → F audit → E gates → commit organization.
- Tests (`vitest-redirect-and-route`) start in Batch 1 (redirect + TABS only); copy assertions can be added in Batch 5 alongside the matching implementation.

### Risk Areas
- **Frozen wire field naming (Decision 12)**: easy to over-rename. Every Korean-copy or variable-rename pass on `broker-form.tsx`, `brokers-client.tsx`, `project-detail-trpc-and-copy`, and the canvas/gateway/dashboard pages MUST preserve the literal `siteGroupId` key on tRPC input objects (mutations + queries) and the prop names received by child components (`<Canvas siteGroupId=… />`, `<DevicesClient siteGroupId=… />`, etc.). The variable they ALIAS to can change (`const siteId = …`), but the **wire/key/prop name** stays `siteGroupId` until a future change retires it.
- **Phase B git mv ordering**: must rename `site-groups/` → `sites/` BEFORE renaming `[siteGroupId]` → `[siteId]` to avoid a Next.js route collision between an existing `sites/[siteGroupId]` and the destination `sites/[siteId]`. Then rename the inner `sites/` subroute to `brokers/`.
- **`site-form.tsx` is currently orphan**: nothing imports it. The Brokers-tab creation modal (Batch 5 E1+E2) is the **first** real importer of the renamed `BrokerForm`. Until that wires in, `BrokerForm` is dead code. Sequence Batch 5 E1+E2 together; do not land C2 (file rename) without queuing E2.
- **Interface-Designer dependency**: Batches 5 (UI surfaces) and the copy-side of `vitest-redirect-and-route` need design output. If Interface-Designer is slow or returns sparse output, mad-agent must surface gaps to the user rather than improvising visual decisions.
- **Korean copy editorial review**: Plan does not include a native-Korean review step. Tasks.md 38.4 suggests "ask a native speaker if available" — flag to mad-agent that this is a soft gate and may slip if no reviewer is available.
- **OpenSpec validation may fail on something unrelated**: if `openspec validate --strict` flags an issue, the coder/planner must NOT edit openspec/ files (out of scope). Flag back to mad-agent.
- **next.config.ts location surprise**: tasks.md says workspace root; reality is `apps/web/next.config.ts`. Coder A must use the correct path or the redirects do nothing.
- **Back-compat alias removal (`useSiteGroupInbound`)**: `hook-rename-and-cleanup` (Batch 3 C3) and `usesiteinbound-importers-update` (Batch 4 D6) MUST land together or the build breaks. Recommend a single commit covering both, or sequence C3 immediately followed by D6 with no intervening build.

## Done Criteria

- [ ] All `todos` in frontmatter are `status: done` and matching body checklists are `[x]`
- [ ] All vitest cases in `vitest-redirect-and-route` pass; `pnpm -r run typecheck`, `pnpm -r run lint`, `pnpm -r run test` all green
- [ ] Manual smoke tests pass: 308 redirects work, tabs in new order, Brokers modal renders Korean labels, Korean copy renders correctly across project/site/settings pages, sidebar "All Sites (현장)" link visible and routes to the placeholder
- [ ] `openspec validate rename-site-hierarchy-ui --strict` exits cleanly
- [ ] OpenSpec tasks.md sections 1–38 functionally addressed (with the file-path correction for next.config and the no-op acknowledgement for tasks 7-8's namespace migration); tasks 39–40 are mad-agent post-implementation responsibilities (mark complete + archive prep)
- [ ] No residual references to old names: `SitesClient`, `SiteForm`, `SiteGroupTabClient`, `useSiteGroupInbound`, `@/components/sites`, `@/hooks/use-sitegroup-inbound`, `site-group-tab-client`, hardcoded `/site-groups/` in non-redirect code
- [ ] Wire-frozen invariants intact: every tRPC mutation/query in apps/web still passes `siteGroupId` as the input field key; daemon/JWT/MQTT untouched

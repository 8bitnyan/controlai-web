# Design — Rename Site Hierarchy UI

## Context

The backend `restructure-site-hierarchy` change restructured Prisma models (`SiteGroup`→`Site`, `Site`→`Broker`) and preserved all wire contracts (URLs, JWT, MQTT, event types). The Next.js web UI was left in a back-compat state: routes and labels remained unchanged, with only the back-compat aliases (`trpc.siteGroup.*` still works via `appRouter.siteGroup = appRouter.site`).

This change applies the deferred UI rename (decisions 6.2 / 6.4 in `restructure-site-hierarchy/design.md`), bringing the **user-facing web** in sync with the new terminology and data model structure.

### URL Flow (Old → New)

```mermaid
flowchart LR
    Old["/site-groups/[siteGroupId]/...<br/>(old route)"]
    Redirect["308 Permanent Redirect<br/>via next.config.ts"]
    New["/sites/[siteId]/...<br/>(new canonical)"]
    
    Old -->|redirect| Redirect
    Redirect -->|navigates to| New
    
    subgraph Query["Query Params (frozen)"]
        JWT["JWT: siteGroupId claim"]
        MQTT["MQTT topics: groupId"]
        SSE["SSE event: SiteGroupInboundEvent.siteGroupId"]
    end
    
    New -->|internally aliases| Query
```

### Locked User Decisions (from interview)

| Decision | User Choice |
|----------|-------------|
| **Label language** | Korean-first: 현장 / 브로커 (vs. English) |
| **Tab order** | Canvas, Dashboard, Devices, Gateways, **Brokers** (vs. current Sites in slot 2) |
| **Broker URL subpath** | `/sites/[siteId]/brokers` (vs. `/sites/[siteId]/sites` or singular) |
| **URL param name** | Keep frozen at wire boundary; UI alias `const siteId = input.siteGroupId` inside handler |
| **Breadcrumb** | Show 현장 hierarchy with Korean names |
| **All Sites menu** | Stub link to `/orgs/[orgId]/sites` (placeholder, no real page) |
| **Org delete copy** | Korean: "모든 프로젝트와 현장이 영구적으로 삭제됩니다" |

## Goals / Non-Goals

### Goals
- Make the web UI match the renamed data model: users see "현장" (Site) and "브로커" (Broker), not "Site Groups" / "Sites"
- Provide clean, intuitive URL structure (`/sites/[siteId]`) with stable browser bookmarks via redirects
- Reorganize site detail tabs to prioritize Brokers and introduce dedicated Brokers management surface
- Add Korean-first labels throughout (headings, buttons, form labels, empty states, breadcrumbs)
- Rename internal React components to reflect what they manage (`sites-client` → `brokers-client`, etc.)
- Support multi-broker UX: clear Brokers tab with creation dialog
- Prepare sidebar for future "All Sites" org-level feature (stub only)

### Non-Goals
- Implement FloorPlan editor, DevicePlacement drag-drop, ProjectDashboard widget bindings (deferred change)
- Rename backend APIs / daemon contracts (already frozen in restructure-site-hierarchy)
- Implement "All Sites" org-level page (only menu stub; real page is separate change)
- Touch Prometheus/MQTT/JWT runtime internals (deferred cleanup)
- Multi-broker config deep UI (covered in `add-multi-broker-multi-ingest-and-identity-rewrite`)

## Decisions

### Decision 1: 308 Permanent Redirect for old URLs

**What:** `next.config.ts` declares two redirect entries in the `redirects()` array:
1. `/orgs/[orgId]/projects/[projectId]/site-groups/[siteGroupId]` → `/orgs/[orgId]/projects/[projectId]/sites/[siteId]` (bare path)
2. `/orgs/[orgId]/projects/[projectId]/site-groups/[siteGroupId]/:path*` → `/orgs/[orgId]/projects/[projectId]/sites/[siteId]/:path*` (with nested routes)

Both return HTTP 308 (Permanent Redirect).

**Why:** Browser bookmarks/links still work. Users' old URLs automatically redirect to new canonical path. No manual link updates needed. 308 (vs. 307 or 302) signals permanence, so browsers and caches treat it as authoritative.

**Alternative considered:** Manual redirect page. Rejected — 308 is cleaner and automatic.

### Decision 2: Route folder structure via `git mv` + param rename

**What:** The entire Next.js folder tree `apps/web/app/(app)/orgs/[orgId]/projects/[projectId]/site-groups/[siteGroupId]/` is moved to `apps/web/app/(app)/orgs/[orgId]/projects/[projectId]/sites/[siteId]/` using `git mv`. Internal param references updated from `siteGroupId` to `siteId`.

**Why:** Cleaner git history, preserves line-by-line change attribution. Param rename (`siteGroupId` → `siteId`) matches the new Prisma model terminology.

**Trade-off:** All nested page.tsx, layout.tsx, etc. must be updated for param name — 10+ files. But this is a one-time migration; zero ongoing maintenance.

### Decision 3: Component file renames (full rename, no copy-paste)

**What:** 
- `apps/web/components/sites/sites-client.tsx` → `apps/web/components/brokers/brokers-client.tsx` (folder + file)
- `apps/web/components/domain/site-form.tsx` → `apps/web/components/domain/broker-form.tsx`
- `apps/web/hooks/use-sitegroup-inbound.ts` → `apps/web/hooks/use-site-inbound.ts`
- `apps/web/app/.../site-group-tab-client.tsx` → `apps/web/app/.../site-tab-client.tsx` (moved under new route structure)

**Why:** New names accurately reflect what they do (broker CRUD, site inbound stream). Keeps codebase semantically consistent.

**Risk mitigation:** All import paths updated atomically in same PR. TS compiler catches mismatches.

### Decision 4: Korean-first labels on all UI surfaces

**What:** 
- Page headings: "현장" (not "Site Groups"), "브로커" (not "Sites")
- Buttons: "새 현장", "새 브로커"
- Form labels: "현장 이름", "브로커 이름", "종류", "수집 방향", "처리량 등급", "보존 기간"
- Empty states: "아직 현장이 없습니다", "아직 브로커가 없습니다"
- Breadcrumbs: show 현장 names in Korean hierarchy

**Why:** Product is Korean-first. Users' mental model is in Korean (현장 = deployment area, 브로커 = message broker). English terms ("Site", "Broker") are implementation details.

**Precedent:** Setup wizard still uses "Organisation" in English (universal tenant boundary). Org delete copy uses Korean (프로젝트와 현장).

### Decision 5: Tab order on site detail page

**What:** New order is `Canvas | Dashboard | Devices | Gateways | Brokers` (previously `Canvas | Sites | Devices | Dashboard | Gateways`).

**Why (per research):**
- Canvas first: operator's primary view (visual composition)
- Dashboard second: monitoring and health (daily ops)
- Devices/Gateways: device and gateway config (less frequent)
- Brokers last: broker infrastructure (most advanced, least frequent change)

**Implementation:** Update `TABS` array in `site-tab-client.tsx` (was `site-group-tab-client.tsx`).

### Decision 6: Broker subtab route path

**What:** Brokers list/create page is at `/sites/[siteId]/brokers` (not `/sites/[siteId]/sites` or `/sites/[siteId]/broker` singular).

**Why:** 
- `brokers` is plural (list of brokers)
- Matches site structure: `/sites/{siteId}/devices`, `/sites/{siteId}/gateways`, `/sites/{siteId}/brokers`
- Avoids awkward "sites under site" nesting

### Decision 7: Broker creation via modal dialog

**What:** On the Brokers tab, a `+ 새 브로커` button opens a modal dialog with `broker-form.tsx`. Submit creates broker, invalidates `trpc.broker.list`, closes dialog.

**Why:** Same pattern as site creation (modal on project detail page). Minimizes page navigation, keeps context.

**Consistency:** Matches existing "Sites" (old) creation UX on project detail.

### Decision 8: Broker empty state copy and CTA

**What:** When a site has 0 brokers, show:
- Dashed-border card with icon
- Headline: "아직 브로커가 없습니다"
- Description: "이 현장에서 사용할 MQTT 브로커를 추가하세요"
- Primary CTA: "새 브로커 추가"

**Why:** Clear, actionable. Matches empty state pattern in rest of UI.

### Decision 9: Site (현장) empty state on project detail

**What:** When project has 0 sites, show:
- Dashed-border card
- Headline: "아직 현장이 없습니다"
- Description: "Add your first 현장 to organize physical deployments"
- Primary CTA: "새 현장" button

**Why:** Bilingual headline + English description (acknowledges both 현장 term and site context). CTA action is clear.

### Decision 10: tRPC call updates in apps/web

**What:** 
- `trpc.siteGroup.list/create/update/delete` → `trpc.site.list/create/update/delete` (for site/현장 CRUD)
- `trpc.site.*` (old, for broker CRUD in apps/web) → `trpc.broker.*`

Input field names stay frozen at wire boundary: `siteGroupId` in browser mutation calls (e.g., `mutation.mutate({ siteGroupId: theId, name: ... })`). Inside handler: `const siteId = input.siteGroupId`.

**Why:** 
- Apps/web is the only client we control. Daemon, MQTT bridge, other daemons still see `siteGroupId` wire claim.
- No risk of coordination if web changes namespace but leaves wire frozen.
- Renaming the tRPC namespace keeps apps/web code semantically consistent with the data model.

**Implementation:** 3 files have tRPC calls: `projects/[projectId]/page.tsx`, `brokers-client.tsx` (via sites-client), `device-node.tsx` (reads broker list for canvas).

### Decision 11: Sidebar menu for "All Sites (현장)"

**What:** App shell sidebar gets a new menu item "All Sites (현장)" that links to `/orgs/[orgId]/sites`. The page itself is a placeholder (`page.tsx` with a TODO comment).

**Why:** Preps the UI for future org-level "All Sites" page (deferred to separate change). Users see the menu item early; real functionality lands later.

**Out of scope:** Real page implementation (belongs to separate change).

### Decision 12: Wire field name `siteGroupId` stays in mutation inputs

**What:** Broker mutations keep input field `siteGroupId` (not renamed to `siteId`). Zod schema stays at `z.object({...siteGroupId, ...})`. No alias field.

**Why:** Matches restructure-site-hierarchy Decision 2/3. JWT claims, MQTT broker, and daemon still send `siteGroupId`. If we rename the input field, we risk confusion and drift.

Inside the handler: `const siteId = input.siteGroupId` (clear, no ambiguity).

**Trade-off:** Visual asymmetry in 4–6 places where UI code writes `siteGroupId:` next to a variable named `siteId`. Worth it for wire clarity.

### Decision 13: Breadcrumb updates

**What:** Every page under `sites/[siteId]` breadcrumb shows the 현장 (site) name, not a generic "Site Group" label. Example:
- Projects > 프로젝트 이름 > 현장 이름 > Devices

**Why:** User orientation. Breadcrumbs should show actual entity names (from DB) in the user's language, not generic labels.

### Decision 14: Org delete copy localization

**What:** Org settings "Delete this organisation" dialog shows:
- English copy: "This action cannot be undone. All projects and site groups will be permanently deleted."
- Replaces with Korean: "이 작업은 되돌릴 수 없습니다. 모든 프로젝트와 현장이 영구적으로 삭제됩니다."

**Why:** Consistency. Org delete affects 현장 (sites). Copy should reflect the new terminology.

### Decision 15: Setup wizard copy (unchanged)

**What:** The setup flow (org creation) keeps "Organisation" in English. No change to `(setup)/setup/page.tsx`.

**Why:** Organisation is a universal tenant boundary (not domain-specific). English is appropriate here. The user's operational domain (현장) is project-specific and gets Korean labels.

### Decision 16: Hook export cleaning

**What:** `use-sitegroup-inbound.ts` is renamed to `use-site-inbound.ts`. The function export `useSiteInbound` becomes the primary export. The old `useSiteGroupInbound` alias is removed (no longer needed; all callers have migrated).

**Why:** Cleaner API, single truth. Deprecate the back-compat alias since we control the only client (apps/web).

## Risks / Trade-offs

| Risk | Mitigation |
|------|-----------|
| 308 redirects don't work in old browsers/tools | Standard HTTP; all modern clients support. Legacy tools can manually update links. |
| Git mv + param rename complex merge conflict | Coordinate timing, use linear commit strategy, test thoroughly. |
| Korean labels rendering issues | Test on multiple browsers/fonts. Use standard UTF-8 encoding (already in codebase). |
| "All Sites" placeholder confuses users | Add prominent TODO comment. Consider soft-launch timing to hide from UI until ready. |
| Wire field `siteGroupId` + variable `siteId` confusion | Add clear code comments. ESLint rule to catch misuse. |

## Migration Plan

### Phase 1: Route Structure & Components (no user impact yet)
1. Add 308 redirects to `next.config.ts`
2. Rename route folders via `git mv` (site-groups → sites, param update)
3. Rename component files (sites-client → brokers-client, etc.)
4. Update all imports

### Phase 2: tRPC Calls & Copy (user-visible)
1. Update tRPC calls in 3 call sites (project detail, brokers-client, canvas)
2. Update all UI copy to Korean labels
3. Add brokers tab, empty states, modal dialog

### Phase 3: Testing & Verification
1. Smoke test all routes via 308 redirects
2. Verify param propagation through nested layouts
3. Test broker creation modal
4. Check Korean copy rendering

### Rollback
- Revert `next.config.ts` 308 entries (old URLs go to 404)
- Revert folder/file renames
- Revert tRPC call updates
- Revert copy

Expected impact: none (internal UI change; no data model change, no wire change).

## Open Questions

None — all 16 decisions locked via user interview. Ready to implement.

## References

- Parent change: `openspec/changes/restructure-site-hierarchy/{proposal,design}.md`
- Related spec: `openspec/specs/site-hierarchy/spec.md` (data model)
- Explorer outputs: `.slash/workspace/research/` (UI surfaces, git history, forms, i18n)

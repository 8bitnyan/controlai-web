# Rename Site Hierarchy UI

## Why

The `restructure-site-hierarchy` change completed the backend data model refactoring (Prisma `SiteGroup`→`Site`, `Site`→`Broker`, plus new `FloorPlan`/`DevicePlacement`/`ProjectDashboard` models) and preserved wire-level contracts (URLs, JWT claims, MQTT topics, event names). However, the web UI was left in back-compat mode: routes still use `/site-groups/[siteGroupId]` and copy still says "Site Groups" / "Sites" (the old English terms).

This change applies the **deferred UI surface rename** flagged in `restructure-site-hierarchy` tasks 6.2 and 6.4:

1. **Rename user-facing terminology** to match the new data model: 현장 (Site) and 브로커 (Broker), not "Site Groups" and "Sites"
2. **Restructure routes** to `/sites/[siteId]` with 308 permanent redirects for bookmarks/links
3. **Add Korean-first labels** throughout the UI (headings, buttons, form labels, empty states)
4. **Reorganize tabs on site detail** to `Canvas | Dashboard | Devices | Gateways | Brokers` (Brokers moves from position 2 to position 5)
5. **Add Brokers tab UI** with creation flow (modal dialog)
6. **Rename internal components** (`sites-client` → `brokers-client`, `site-form` → `broker-form`, etc.)
7. **Add sidebar menu stub** for "All Sites (현장)" org-level feature (real implementation deferred)

## What Changes

### UI Surfaces
- **Site detail page** (`/sites/[siteId]/`): canvas, dashboard, devices, gateways, brokers tabs in new order
- **Brokers list & creation** (`/sites/[siteId]/brokers`): moved from `/site-groups/.../sites`; new modal dialog for `+ 새 브로커` button
- **Project detail page**: relabeled "새 현장" site-group creation (same modal, just new Korean labels)
- **Org sidebar**: new menu item "All Sites (현장)" → `/orgs/[orgId]/sites` (placeholder, real page deferred)
- **Breadcrumbs**: show 현장 names instead of "Site Groups"

### Routes & Navigation
- Current `/site-groups/[siteGroupId]/...` → New `/sites/[siteId]/...` (308 permanent redirects via `next.config.ts`)
- Param name change in Next.js: `[siteGroupId]` → `[siteId]`
- Sub-routes: `sites` → `brokers`

### Component & Hook Renames
- `sites-client.tsx` → `brokers-client.tsx` (shows brokers, not old Sites)
- `site-form.tsx` → `broker-form.tsx` (creates brokers, not old Sites)
- `use-sitegroup-inbound.ts` → `use-site-inbound.ts` (remove back-compat alias `useSiteGroupInbound`)
- `site-group-tab-client.tsx` → `site-tab-client.tsx`
- All file paths under `/site-groups/[siteGroupId]/` → `/sites/[siteId]/`

### tRPC Calls
- `trpc.siteGroup.*` → `trpc.site.*` (in apps/web, for 현장 CRUD)
- `trpc.site.*` (old, for broker CRUD) → `trpc.broker.*` (in apps/web only; internal to apps/api Apply pipeline)

### Copy (English → Korean + refine)
| Current | New |
|---------|-----|
| "Site Groups" | "현장" |
| "New Site Group" | "새 현장" |
| "Create a new site group" | "새 현장 만들기" |
| "Site group name" | "현장 이름" |
| "Sites" (tab) | "브로커" |
| "Sites represent distinct broker..." | "브로커는 MQTT 브로커 인스턴스입니다..." |
| "Site name" (form label) | "브로커 이름" |
| "No site groups yet" | "아직 현장이 없습니다" |
| (new) | "아직 브로커가 없습니다" (brokers empty state) |

## Impact

### Affected Code
- **apps/web** (primary): all routes, pages, components, hooks, copy strings
- **packages/shared-types** (minimal): documentation note (no schema change — wire stays frozen)
- **next.config.ts**: 308 redirect entries

### Breaking Changes
- **User bookmarks**: old URLs still work (308 redirects), but browser shows new URL
- **API contracts**: NONE — tRPC input field names preserve `siteGroupId` for JWT/MQTT/daemon-daemon wire compatibility (internal handler aliases to `siteId`)
- **Existing mobile/SDK clients**: unaffected (they use tRPC wire, not Next.js routes)

### User Experience
- **Visual change**: headings, buttons, menu items now in Korean (현장 / 브로커 terminology)
- **Navigation change**: tab order on site detail page (Brokers moved from slot 2 → slot 5)
- **UX improvement**: dedicated Brokers tab with clear separation from site (현장) config
- **Bookmark stability**: old URLs redirect; no manual user action needed

### Testing
- Redirect validation: 308 from `/site-groups/sg1/` → `/sites/site1/`
- Route parameter propagation through nested layouts
- New Brokers tab: empty state, creation modal, list display
- tRPC call sites migrated and functional
- Korean copy rendering (no encoding issues)

## Coordination

- **Parent change**: `restructure-site-hierarchy` (backend/schema done; this is UI follow-up)
- **Related changes**: `add-multi-broker-multi-ingest-and-identity-rewrite` (FloorPlan/DevicePlacement/ProjectDashboard UI deferred to separate change)
- **Notes**: FloorPlan/DevicePlacement/ProjectDashboard UI surfaces are **NOT in scope** — only 현장/브로커 rename + Brokers tab + Korean labels

## Not in Scope

- FloorPlan editor UI, DevicePlacement drag-drop, ProjectDashboard widget bindings (separate change)
- "All Sites" org-level page real implementation (only menu stub here)
- Daemon API rename (external contract, frozen)
- Multi-broker config deep UI dive (covered in `add-multi-broker...` change)

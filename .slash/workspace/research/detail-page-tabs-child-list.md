# Research: Detail-Page Tabs with Child Resource Lists in SaaS Dashboards

**Date**: 2026-05-30
**Type**: Open-source pattern research

## Summary

Three production-grade open-source reference codebases demonstrate the pattern of parent-entity detail pages with tabs for child-resource collections. The dominant URL strategy for tab state is **search params** (`?tab=brokers`), not parallel routes or nested routes — it's simpler, bookmarkable, and avoids hard-navigation bugs. Empty states follow a consistent composition: explanation + suggestion + primary CTA.

---

## 1. Best Reference Codebases

### #1: `Jason-uxui/gray-ui-crm` (Next.js App Router, shadcn/ui)

**Pattern**: Company detail page at `/companies/[companyId]` with 6 workspace tabs (Timeline, Tasks, Notes, Files, Emails, Calendar), each rendered via `<TabsContent>`.

**Structure**:
```
app/(app)/companies/[companyId]/page.tsx    ← Server Component, fetches company, renders client page
components/companies/
  company-detail-page.tsx                    ← Client component, PageHeader + CompanyDetailWorkspace
  company-detail-workspace-shell.tsx         ← URL-synced tab state via useSearchParams
  company-detail-workspace-panels.tsx        ← Tab content: TimelineTab, TasksTab, NotesTab, etc.
  company-detail-sidebar.tsx                 ← Sidebar metadata panel
lib/company-detail-workspace-data.ts         ← Tab definitions + mock data
```

**Tab state management** ([source](https://github.com/Jason-uxui/gray-ui-crm/blob/main/components/companies/company-detail-workspace-shell.tsx#L28-L50)):
- Reads `?tab=` from `useSearchParams()`
- `handleTabChange` constructs new URL via `router.replace(nextUrl, { scroll: false })`
- Default tab (`timeline`) deletes the param; other tabs set it
- Tab definitions array-driven: `workspaceTabs.map(tab => <TabsTrigger>)`

**Tab notifications** ([source](https://github.com/Jason-uxui/gray-ui-crm/blob/main/components/companies/company-detail-workspace-shell.tsx#L67-L69)):
Each `<TabsTrigger>` shows a count badge (e.g., `tabCounts[tab.id]`), computed per-tab from mock data — a pattern that maps to server-driven counts in production.

**Empty state** ([source](https://github.com/Jason-uxui/gray-ui-crm/blob/main/components/companies/company-detail-workspace-panels.tsx#L102-L128)):
Reusable `EmptyWorkspaceState` component shown when any tab has 0 records (Notes, Files, Emails, Calendar tabs). Composition: `<Badge>Empty</Badge>` + `<div>` (title + description) + action buttons.

**Complexity**: Low/medium — good for a single-parent entity, client-tab-local state.

---

### #2: `kiranism/next-shadcn-dashboard-starter` (Next.js App Router, shadcn/ui, TanStack Query, Nuqs)

**Pattern**: Products and Users pages with TanStack Table + URL-synced filters/search/pagination. Not a detail-page-per-se, but demonstrates the **parent-with-child-table** pattern using `nuqs` (type-safe `URLSearchParams` state manager).

**Route structure**: `src/app/dashboard/product/` — product list, product/new (form). Uses `nuqs` for search/filter/pagination in URL search params. Employs TanStack Query for server prefetch + client cache.

**Relevance**: Demonstrates how existing products like `nuqs` can be adapted for tab state. `nuqs` provides first-class `useQueryState()` hooks that eliminate manual `URLSearchParams` construction.

**Empty state**: TanStack Table with zero rows — handled by the table component rendering a "No results" row.

**Complexity**: Medium — multi-resource, server-data-driven, TanStack Query prefetch pattern.

---

### #3: `@wayvo-ai/core` Multi-Tab Detail Pattern (Next.js App Router, documented pattern)

**Pattern**: Formalized architecture for detail/edit pages with URL-synced tabs and centralized store.

**Component hierarchy** ([source](https://www.wayvo.dev/docs/patterns/multi-tab-detail)):
```
page.tsx                    ← Creates main store, queries on route param, handles loading/error gates
page-content.tsx            ← Receives store + row, manages URL-synced tab state, renders tabs
tabs/overview.tsx           ← Receives store + row, lazy-queries own related data
tabs/details.tsx            ← Same pattern
```

**Key principles**:
1. **Centralized store** — Main entity store passed to all tabs
2. **URL state** — Tab in `?tab=overview`, persisted on refresh
3. **Loading gates at page level** — Tabs never manage loading/error states
4. **Lazy tab data** — Each tab queries its own related data independently
5. **Shared mutations** — All tabs use the same store for updates

---

## 2. URL Design: Search Params vs. Nested Routes vs. Parallel Routes

### Recommendation: **Search Params (`?tab=brokers`)** — the dominant pattern

| Strategy | Example | Good For | Tradeoffs |
|----------|---------|----------|-----------|
| **Search params** | `/projects/123?tab=brokers` | Tab switching within a detail page | + Bookmarkable, shareable, refresh-safe. Simple. Tabs don't need their own data-fetch routes. Tab state lost on deep-link copy if not encoded. |
| **Nested routes** | `/projects/123/brokers` | When each tab is a distinct "page" | + Clean URL hierarchy. Each tab can be a different route. — Tab nav requires page layout re-render. Harder to share parent context. Overkill for simple tab switching. |
| **Parallel routes** | `@brokers` + `@devices` slots | When tabs render simultaneously | + Independent loading/error states. — **Major bugs**: search params don't update slots on soft nav ([#62451](https://github.com/vercel/next.js/issues/62451)). Slots don't get search params by default. Parallel routes for tabs only makes sense when tabs render simultaneously (overview dashboards), not for exclusive tab navigation ([DEV article](https://dev.to/whoffagents/nextjs-15-parallel-routes-real-patterns-for-dashboard-layouts-183l)). |

### Evidence from the field:

- **gray-ui-crm** uses `?tab=` search params — simplest, works with shadcn/ui `<Tabs>` out of the box.
- **wayvo-ai** docs explicitly recommend `searchParams.get('tab')` with `router.push('?tab=' + value)`.
- **shadcn/ui issue [#414](https://github.com/shadcn-ui/ui/issues/414)** — community consensus: use `useSearchParams` for tab state; some use `useSelectedLayoutSegment()` with `asChild` links for route-based tabs.
- **Next.js learn course** uses `searchParams` for pagination and search — same pattern extends to tabs.
- **Parallel routes official docs** — tab navigation pattern is listed but comes with the `default.js` footgun and soft-nav search params bug.

### Verdict:

For **exclusive** tab switching (one child list at a time), use **search params**. Cheap to implement, works with `<Tabs>`, bookmarkable. Reach for **nested routes** only when each tab is equally addressable independent page. Skip **parallel routes** for exclusive tabs — they solve a different problem (simultaneous independent slots).

---

## 3. Empty-State UX Patterns for Child Tabs

### Common Composition

Every reference applies the same three-element structure:

```
┌─────────────────────────────────────┐
│  [Icon / Illustration]              │  ← Optional, decorative
│  "No brokers configured"            │  ← Explanation (why empty)
│  "Add a broker to get started..."   │  ← Suggestion (what to do)
│  [+ Add Broker]  [Learn More]      │  ← Primary + secondary CTA
└─────────────────────────────────────┘
```

### Evidence from the codebases

**gray-ui-crm** `EmptyWorkspaceState` ([source](https://github.com/Jason-uxui/gray-ui-crm/blob/main/components/companies/company-detail-workspace-panels.tsx#L102-L128)):
```tsx
<Card className="border-dashed">
  <CardContent className="flex flex-col items-start gap-3 py-6">
    <Badge variant="outline">Empty</Badge>
    <div>
      <div className="text-sm font-medium">{title}</div>     {/* "No files attached" */}
      <div className="text-muted-foreground text-sm">{description}</div>  {/* "Attach proposals..." */}
    </div>
    <div className="flex flex-wrap items-center gap-2">
      <Button>{primaryAction}</Button>                {/* "Upload file" */}
      <Button variant="outline">{secondaryAction}</Button>  {/* "Create folder" */}
    </div>
  </CardContent>
</Card>
```

Key: uses `border-dashed` to visually distinguish empty state from real data cards — a subtle but important cue this is a "placeholder" area.

**shadcn/ui Empty component** ([source](https://ui.shadcn.com/docs/components/base/empty)):
Official composition: `Empty > EmptyHeader > EmptyMedia + EmptyTitle + EmptyDescription + EmptyContent`. Provides icon, title, description, and action buttons. Works for both page-level and tab-level empty states.

**shadcn/blocks Tables Empty** ([source](https://www.shadcn.io/blocks/tables-empty)):
Differentiates between two scenarios:
- **No data at all** (new user): "No projects yet. Create your first project." → Primary CTA
- **No filter matches**: Shows active filter badges + "No results match your filters" → Secondary CTA to reset filters

### Recommended Approach for Child Tabs

```
┌─────────────────────────────────────────────┐
│  Tab: [Brokers] [Devices] [Gateways]        │
├─────────────────────────────────────────────┤
│                                             │
│   ┌─ border-dashed card ─────────────────┐  │
│   │                                       │  │
│   │   🔌 (icon)                           │  │
│   │   "No brokers yet"                    │  │  ← Contextual: tab-specific name
│   │   "Add your first broker to route     │  │
│   │    messages between devices."         │  │  ← Why it matters
│   │                                       │  │
│   │   [+ Add Broker]  [Documentation]     │  │  ← Primary = create dialog, Secondary = learn
│   │                                       │  │
│   └───────────────────────────────────────┘  │
│                                             │
└─────────────────────────────────────────────┘
```

**When to differentiate**:
- **Tab has never had data** → onboarding-oriented message + primary "Add/create" CTA
- **Tab had data but user filtered** → "No results match your filters" + "Clear filters" CTA
- **Tab data failed to load** → error card with "Retry" (separate from empty state)

---

## Recommendations for This Project

1. **Use `?tab=` search params** for tab state — simplest, works with `<Tabs>`, survives refresh. Shadcn/ui `<Tabs>` works naturally with this pattern.

2. **Lift empty-state to a reusable `<EmptyTabState>` component** that accepts props: `icon`, `title`, `description`, `primaryAction`, `secondaryAction`. Gray-ui-crm's pattern is a solid starting point.

3. **Render all `<TabsContent>` children but show only the active one** — keeps tab data lazy but tab definitions declarative.

4. **Compute tab badges (counts) per child resource** — e.g., `tabCounts.brokers = brokers.length`. Gray-ui-crm passes this via `getWorkspaceTabCounts()`.

5. **When the create dialog opens, use `<Dialog>` (shadcn/ui) within the tab content** — no need to change routes. For complex creation flows, a URL-driven modal (parallel route + intercepting route) is overkill unless deep-linking to the create state is required.

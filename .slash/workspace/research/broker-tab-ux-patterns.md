# Research: Broker Tab UX Patterns for Site Detail Page

**Date**: 2026-05-30
**Scope**: Dedicated "Brokers" tab on the Site (현장) detail page, Next.js App Router multi-tab dashboards

---

## 1. Multi-Broker (1-to-N) UX: Recommended Pattern

### Recommendation: In-page Sub-list Tab

For a parent entity (Site) with an unbounded 1-to-N child list (Brokers), **a dedicated tab with a table/list view inside it** is the strongest pattern. Real-world precedent:

- **Vercel Project Settings** — sections like "Environment Variables", "Domains", "Cron Jobs" each live as tabs under a project. There is no side-panel or flyout for multi-item lists; each tab contains a full-width table with create/edit/delete actions. This is canonical for the App Router pattern since each tab maps to a route segment (`/project/[id]/settings/environment-variables`).

- **Supabase Dashboard** — a project's "Auth > Users", "Database > Tables", "Storage > Buckets" are all list-in-tab. Their [`NavMenu` UI pattern](https://supabase.com/design-system/docs/ui-patterns/navigation) uses horizontal top-level tabs; child lists render inline in the tab body. A side panel (sheet/drawer) is used for *detail/edit* of a single item, not for the master list itself.

- **PlanetScale** — database dashboard uses a branch dropdown + tab navigation (`Dashboard | Schema | Branches | Insights | Settings`). The "Branches" tab contains a table of child branches. Editing happens in a detail view (drilldown page), not an overlay.

### Why Tabs > Side Panel > Sub-list Column

| Pattern | Best For | Trade-off |
|---------|----------|-----------|
| **Tabs (recommended)** | Unbounded 1-to-N child lists | Requires dedicated URL segment; slightly more boilerplate |
| **Side panel (drawer)** | Editing a single child record | Poor for scanning multiple items; `<BrokerList>` inside a sheet feels cramped |
| **Sub-list inline** | 1-to-3 fixed child items | Doesn't scale with N items; pushes other content below fold |

### Current codebase alignment

The existing layout in `apps/web/app/.../site-groups/[siteGroupId]/layout.tsx` already sets up the tab navigation pattern. Adding a `/brokers` suffix to the `TABS` array fits cleanly into this architecture with zero layout changes:

```ts
// layout.tsx — extend the existing TABS array
const TABS = [
  { label: 'Canvas', suffix: '' },
  { label: 'Sites', suffix: '/sites' },
  { label: 'Devices', suffix: '/devices' },
  { label: 'Dashboard', suffix: '/dashboard' },
  { label: 'Gateways', suffix: '/gateways' },
  { label: 'Brokers', suffix: '/brokers' },          // <--- ADD
] as const;
```

Each tab is already a separate page route (`/brokers/page.tsx`) under the shared layout — this is the idiomatic Next.js App Router pattern.

---

## 2. Empty State: "No Brokers Yet"

### Design

The empty state for the Brokers tab should use the **presentational empty state** pattern (per Supabase's design system guidelines — see their [`EmptyStatePresentational`](https://supabase.com/design-system/docs/fragments/empty-state-presentational) component). Key elements:

1. **Illustration/icon** — a subtle broker-related icon (e.g., router, server, or data-flow icon) at low opacity
2. **Headline** — "No brokers configured"
3. **Body copy** — "Brokers connect your site to message queues like MQTT or Kafka. Add one to start ingesting data."
4. **Primary CTA** — "Add Broker" button (visible to OWNER/ADMIN roles only)
5. **Secondary hint** — "Visible only to site owners and admins" if user is MEMBER role but sees the tab

### CTA behavior

- **OWNER/ADMIN sees**: prominent "Add Broker" button that opens a create dialog or navigates to a create form
- **MEMBER sees**: the empty state without the CTA (read-only), possibly a muted message like "Contact an admin to add brokers"

### Why this works

- Does **not** block navigation to other tabs — the tab bar remains fully accessible
- The CTA is placed **inside the tab content area**, not as a modal interrupt — respects "let me explore first"
- Follows the Supabase-approved pattern: "Remember to use active language in presentational empty states. For example: 'Create a vector bucket' instead of 'No vector buckets found'" ([source](https://supabase.com/design-system/docs/ui-patterns/empty-states))

---

## 3. Broker Creation Form Fields

### From existing schema (`packages/shared-types/src/validation.ts`, lines 98–106)

```ts
export const CreateBrokerSchema = z.object({
  orgId: z.string().cuid(),                        // implicit from session
  siteGroupId: z.string().cuid(),                   // implicit from URL param
  name: z.string().min(1).max(128),                 // REQUIRED — text input
  brokerKind: z.enum(['MOSQUITTO', 'EMQX']).optional(),  // select/dropdown
  ingestDirection: z.enum(['UNI', 'BI']).optional(),     // select
  throughputTier: z.enum(['LOW', 'MID', 'HIGH']).optional(),  // select
  retentionPeriod: z.enum(['1m', '1h', '1d', '7d', '30d']).optional(),  // select
});
```

### Form field mapping

| Field | Control Type | Notes |
|-------|-------------|-------|
| `name` | Text input (required) | Min 1, max 128 chars |
| `brokerKind` | Radio group or Select | Two options: **MOSQUITTO**, **EMQX** |
| `ingestDirection` | Segmented control | **UNI** (unidirectional), **BI** (bidirectional) |
| `throughputTier` | Select or Radio | **LOW**, **MID**, **HIGH** |
| `retentionPeriod` | Select | **1m**, **1h**, **1d**, **7d**, **30d** |

### Additional fields from Prisma schema (`packages/db/prisma/schema.prisma`, lines 230–256)

These are created post-creation by the Apply pipeline, but may be useful to **display** on the broker detail:

| Field | Source |
|-------|--------|
| `controlaiTenantId` | Populated by Apply (read-only display) |
| `controlaiSiteId` | Populated by Apply (read-only display) |
| `tlsServername` | Connection info (display) |
| `mqttCert` / `mqttKey` | Status indicator ("has cert" boolean) |
| `driverId` | Defaults to `"mqtt-driver"` |
| `driverConfig` | JSON — driver-specific config |
| `ingestModeJson` | JSON — per-Site ingest mode |
| `canvasNodeId` | Canvas binding (optional, nullable) |

### Enums reference (`packages/shared-types/src/enums.ts`)

```ts
export enum BrokerKind { MOSQUITTO = 'MOSQUITTO', EMQX = 'EMQX' }
export enum IngestDirection { UNI = 'UNI', BI = 'BI' }
export enum ThroughputTier { LOW = 'LOW', MID = 'MID', HIGH = 'HIGH' }
export enum RetentionPeriod { ONE_MINUTE = '1m', ONE_HOUR = '1h', ONE_DAY = '1d', SEVEN_DAYS = '7d', THIRTY_DAYS = '30d' }
```

---

## 4. Tab Grouping Order: Operator Workflow Analysis

### Current order

```
Canvas | Sites | Devices | Dashboard | Gateways
```

### Proposed order with Brokers

```
Canvas | Dashboard | Devices | Gateways | Brokers
```

### Reasoning

The tab order should follow the typical operator's mental model — **observe → configure → connect → integrate**:

1. **Canvas** (entry/overview) — the visual starting point, shows the site topology
2. **Dashboard** (status/health) — operator's first need: "is everything OK?" Shows metrics, alerts, health status. This is the most-frequently visited tab.
3. **Devices** (edge hardware) — after checking health, the operator inspects what physical/logical devices are deployed at the site
4. **Gateways** (connectivity) — the network layer connecting devices upstream. Operators check gateway status and provision new gateways
5. **Brokers** (message infrastructure) — the data-plane integration layer. Brokers are configured after the site topology is understood. This is the least-frequently configured tab, so it goes last.

This left-to-right **decreasing frequency of use** pattern matches Vercel's settings layout (General → Git → Domains → Environment Variables → ...) and Supabase's project layout (Table Editor → SQL Editor → Auth → Storage → ...)

### Alternative consideration

If Brokers are more central to the product story (the "core value prop"), they could move to position 3:
```
Canvas | Dashboard | Brokers | Devices | Gateways
```

But given that broker configuration is a one-time setup followed by infrequent edits, the last position (position 5) is recommended.

---

## Summary of Recommendations

| Concern | Recommendation |
|---------|---------------|
| **Multi-broker UX** | Dedicated tab with table list (not side panel) |
| **Broker row actions** | Row-level edit/delete + click-to-expand detail |
| **Empty state** | Presentational illustration + "Add Broker" CTA; non-blocking to other tabs |
| **Create form** | Model-driven from `CreateBrokerSchema`; use radio/select for enums |
| **Tab position** | Last position (after Gateways) — lowest interaction frequency |
| **Pattern precedent** | Vercel env var tab, Supabase Auth Users tab, PlanetScale Branches tab |

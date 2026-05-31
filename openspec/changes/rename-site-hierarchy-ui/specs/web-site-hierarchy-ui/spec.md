# web-site-hierarchy-ui Specification (Delta)

## ADDED Requirements

### Requirement: Web routes use `sites/[siteId]` canonical path structure

The web UI SHALL use the canonical URL path pattern `/orgs/[orgId]/projects/[projectId]/sites/[siteId]/` for accessing site (현장) detail pages. Legacy `/site-groups/[siteGroupId]/` URLs MUST be supported via HTTP 308 Permanent Redirect.

#### Scenario: Navigate to site detail via new URL
- **WHEN** a user navigates to `/orgs/org1/projects/proj1/sites/site1/canvas`
- **THEN** the page loads the canvas for site `site1`
- **AND** the URL remains `/orgs/org1/projects/proj1/sites/site1/canvas`

#### Scenario: Legacy URL redirect to new canonical path
- **WHEN** a user navigates to the old URL `/orgs/org1/projects/proj1/site-groups/sg1/devices`
- **THEN** the browser receives HTTP 308 Permanent Redirect
- **AND** the Location header points to `/orgs/org1/projects/proj1/sites/sg1/devices`
- **AND** the browser automatically follows the redirect to the new URL

#### Scenario: Nested routes preserve redirect semantics
- **WHEN** a user visits any sub-route under the old path, e.g., `/orgs/org1/projects/proj1/site-groups/sg1/gateways/gw1/register`
- **THEN** the redirect to `/orgs/org1/projects/proj1/sites/sg1/gateways/gw1/register` applies
- **AND** all sub-routes function identically under the new path

### Requirement: Site detail page exposes tabs in the order Canvas, Dashboard, Devices, Gateways, Brokers

The site detail layout SHALL render five navigation tabs at the top of the page in the following order:
1. Canvas (default view, no suffix)
2. Dashboard (suffix `/dashboard`)
3. Devices (suffix `/devices`)
4. Gateways (suffix `/gateways`)
5. Brokers (suffix `/brokers`)

The current tab MUST be highlighted visually (e.g., underline, bold text). Clicking a tab navigates to the corresponding sub-route.

#### Scenario: Tab navigation from Canvas to Brokers
- **GIVEN** a user is on the site canvas page `/sites/site1/`
- **WHEN** the user clicks the "Brokers" tab
- **THEN** the page navigates to `/sites/site1/brokers`
- **AND** the Brokers tab becomes the active/highlighted tab
- **AND** the Brokers list component renders with all brokers for `site1`

#### Scenario: Active tab persists on page reload
- **GIVEN** a user is viewing the Devices tab (`/sites/site1/devices`)
- **WHEN** the user reloads the page (browser refresh)
- **THEN** the Devices tab remains active/highlighted
- **AND** the Devices list reloads with the current data

#### Scenario: Tab order on site detail layout
- **WHEN** the site detail layout renders
- **THEN** the tab navigation shows in order: Canvas, Dashboard, Devices, Gateways, Brokers
- **AND** no other tabs appear
- **AND** the tab bar is visually distinct from page content

### Requirement: Brokers tab provides a list of broker instances with creation capability

The Brokers tab (`/sites/[siteId]/brokers`) SHALL display all broker (MQTT broker tenant) instances for the site. If no brokers exist, an empty state with a clear call-to-action SHALL be shown. The page MUST include a button to create a new broker (modal dialog).

#### Scenario: Brokers list with multiple brokers
- **GIVEN** a site with three broker instances (Mosquitto, EMQX, NanoMQ)
- **WHEN** the user opens the Brokers tab
- **THEN** a table displays all three brokers with columns: Name, Kind, Status (if applicable), Actions
- **AND** each row has a delete action menu

#### Scenario: Empty brokers list
- **GIVEN** a site with no brokers
- **WHEN** the user opens the Brokers tab
- **THEN** an empty state card displays with:
  - Heading: "아직 브로커가 없습니다"
  - Description: "이 현장에서 사용할 MQTT 브로커를 추가하세요"
  - Primary button: "새 브로커 추가"

#### Scenario: Create broker via modal dialog
- **GIVEN** the user is on the Brokers tab with an empty list
- **WHEN** the user clicks "새 브로커 추가" button
- **THEN** a modal dialog opens with a broker creation form
- **AND** the form includes fields: Name, Kind (dropdown: Mosquitto, EMQX, etc.), Ingest Direction, Throughput Tier, Retention Period
- **AND** the user fills the form and clicks "브로커 추가"
- **AND** the broker is created
- **AND** the modal closes and the list refreshes with the new broker

#### Scenario: Delete broker from list
- **GIVEN** the brokers list shows one or more brokers
- **WHEN** the user clicks the delete action (menu or button) on a broker row
- **THEN** a confirmation dialog appears
- **AND** on confirmation, the broker is deleted
- **AND** the list refreshes without the deleted broker

### Requirement: UI copy uses Korean-first labels (현장, 브로커)

User-facing copy on all web pages SHALL use Korean primary labels for domain-specific entities:
- 현장 (instead of "Site Group" or "Site Group")
- 브로커 (instead of "Site" or "Broker Instance")

Buttons, form labels, headings, empty states, and menu items MUST use Korean. Generic system labels (e.g., "Settings", "Delete") MAY remain in English or be localized per project i18n strategy.

#### Scenario: Project detail page site creation
- **GIVEN** a user is on the project detail page
- **WHEN** the page renders
- **THEN** the heading shows "현장" (not "Site Groups")
- **AND** the button text is "새 현장" (not "New Site Group")
- **AND** the dialog title is "새 현장 만들기"
- **AND** the form label says "현장 이름"
- **AND** the empty state says "아직 현장이 없습니다"

#### Scenario: Broker creation form labels
- **GIVEN** a broker creation form is displayed
- **WHEN** the form renders
- **THEN** field labels are:
  - "브로커 이름" (Name)
  - "종류" (Kind: Mosquitto, EMQX, etc.)
  - "수집 방향" (Ingest Direction: Uni/Bi)
  - "처리량 등급" (Throughput Tier)
  - "보존 기간" (Retention Period)
- **AND** buttons are "브로커 추가" (Create), "변경 사항 저장" (Update)

#### Scenario: Breadcrumb hierarchy in Korean
- **GIVEN** a user is on a site detail page (any tab)
- **WHEN** the breadcrumb renders
- **THEN** it shows the path: Projects > {Project Name} > {Site 현장 Name}
- **AND** the site name appears in the breadcrumb (from database, not a generic label)

#### Scenario: Org settings site terminology
- **GIVEN** a user is in organisation settings
- **WHEN** viewing the delete organisation confirmation
- **THEN** the warning message includes: "모든 프로젝트와 현장이 영구적으로 삭제됩니다" (All projects and sites will be permanently deleted)

### Requirement: tRPC client calls in apps/web use `trpc.site.*` and `trpc.broker.*` namespaces

The web app (apps/web) tRPC client code SHALL use:
- `trpc.site.*` for 현장 (site group) CRUD operations (list, create, update, delete)
- `trpc.broker.*` for broker CRUD operations (list, create, update, delete)

Input field names on mutations MUST preserve wire-level contract: `siteGroupId` remains in the tRPC schema for backward compatibility with daemon/MQTT/JWT. Inside the handler, the code aliases: `const siteId = input.siteGroupId`.

#### Scenario: Site list query in project detail
- **GIVEN** a user is on the project detail page
- **WHEN** the page loads
- **THEN** the site list is fetched via `trpc.site.list.useQuery({ projectId })`
- **AND** the query returns all sites (現場) for the project
- **AND** the list renders with site names, card layout, delete buttons

#### Scenario: Broker list query in brokers tab
- **GIVEN** a user is on the Brokers tab for a site
- **WHEN** the page loads
- **THEN** the broker list is fetched via `trpc.broker.list.useQuery({ siteId })`
- **AND** the query returns all brokers for the site
- **AND** the table renders with broker names, kinds, actions

#### Scenario: Broker create mutation preserves siteGroupId wire field
- **GIVEN** the user submits the broker creation form
- **WHEN** the `trpc.broker.create` mutation is called
- **THEN** the input includes the field `siteGroupId` (not `siteId`) at the wire boundary
- **AND** the mutation: `mutation.mutate({ siteGroupId: siteId, name, kind, ... })`
- **AND** internally, the handler alias ensures consistency: `const actualSiteId = input.siteGroupId`

### Requirement: Sidebar app menu includes "All Sites (현장)" placeholder link

The app shell sidebar navigation MUST include a menu item or link labeled "All Sites (현장)" that points to `/orgs/[orgId]/sites`. The destination page MAY be a placeholder or stub; the link itself MUST be functional and navigable.

#### Scenario: All Sites menu item in sidebar
- **GIVEN** a user is logged in and viewing the app
- **WHEN** the sidebar renders
- **THEN** a menu item "All Sites (현장)" appears
- **AND** clicking it navigates to `/orgs/{orgId}/sites`
- **AND** the link is styled consistently with other nav items

#### Scenario: All Sites placeholder page
- **GIVEN** a user has clicked the "All Sites (현장)" menu item
- **WHEN** the page `/orgs/{orgId}/sites` loads
- **THEN** a placeholder page renders with:
  - Heading: "All Sites (現場)"
  - Body text indicating the feature is coming soon or under development
  - A TODO comment in the code referencing the deferred implementation

### Requirement: Broker creation mutation input preserves wire field name `siteGroupId`

Zod validation schemas for broker create/update operations SHALL retain the input field name `siteGroupId` (not aliased to `siteId`). This preserves the wire contract for JWT, MQTT bridge authentication, and daemon coordination.

#### Scenario: Broker create input schema
- **GIVEN** a broker creation request
- **WHEN** the tRPC `broker.create` mutation receives input
- **THEN** the Zod schema validates: `z.object({ siteGroupId: z.string(), name: z.string(), brokerKind: z.enum([...]), ... })`
- **AND** the input field is literally named `siteGroupId` (no alias `siteId`)
- **AND** inside the handler: `const siteId = input.siteGroupId; await prisma.broker.create({ data: { siteId, ... } })`

#### Scenario: Broker update input schema
- **GIVEN** a broker update request
- **WHEN** the tRPC `broker.update` mutation receives input
- **THEN** the Zod schema includes: `z.object({ siteId: z.string(), ...updateFields })`
- **AND** where `siteId` is the broker's own ID, NOT the site FK
- **AND** the wire contract is preserved (no confusion with siteGroupId)

### Requirement: Component file names reflect their domain (brokers, not sites)

React component files managing broker list and creation MUST be named to reflect their purpose:
- `BrokersClient` component (was `SitesClient`)
- `BrokerForm` component (was `SiteForm`)
- `SiteTabClient` component (was `SiteGroupTabClient`)

File paths and export names MUST be updated consistently. Imports across the codebase MUST reference the new names.

#### Scenario: Brokers list component import
- **GIVEN** the brokers tab page imports the list component
- **WHEN** the import statement is written
- **THEN** it reads: `import { BrokersClient } from '@/components/brokers/brokers-client'`
- **AND** the component renders the broker table/list

#### Scenario: Broker form component usage
- **GIVEN** the broker creation modal uses the form component
- **WHEN** the modal renders
- **THEN** it imports: `import { BrokerForm } from '@/components/domain/broker-form'`
- **AND** the form is displayed inside the modal

#### Scenario: Site tab client component in layout
- **GIVEN** the site detail layout renders tabs
- **WHEN** tabs are rendered
- **THEN** each tab uses: `import { SiteTabClient } from './site-tab-client'`
- **AND** the SiteTabClient component handles active tab state and routing

### Requirement: Hook function names reflect updated terminology

The site inbound event hook MUST be renamed from `useSiteGroupInbound` to `useSiteInbound`. The back-compat alias (if present) MUST be removed. All callers in apps/web MUST be updated to use the new name.

#### Scenario: Site inbound hook usage
- **GIVEN** a component uses the site inbound event stream
- **WHEN** the hook is imported and called
- **THEN** it reads: `import { useSiteInbound } from '@/hooks/use-site-inbound'`
- **AND** the call is: `const { events } = useSiteInbound({ siteId })`
- **AND** the old `useSiteGroupInbound` name is not exported or used anywhere

#### Scenario: Site inbound hook functionality
- **WHEN** the `useSiteInbound` hook is called with a `siteId`
- **THEN** it establishes an EventSource connection to the inbound stream
- **AND** it receives and processes `SiteInboundEvent` (or the aliased `SiteGroupInboundEvent`) messages
- **AND** wire field names (e.g., `siteGroupId` in the JSON) are preserved unchanged


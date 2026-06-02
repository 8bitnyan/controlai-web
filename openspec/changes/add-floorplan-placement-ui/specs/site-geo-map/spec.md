## ADDED Requirements

### Requirement: Site Geo-Location Persistence

Each Site (Prisma model `Site`, mapped to table `SiteGroup`) SHALL be able to persist an optional geographic location consisting of `latitude` (Float, decimal degrees), `longitude` (Float, decimal degrees), and `address` (String, human-readable). All three fields MUST be nullable so that existing Sites are unaffected and no backfill is required. The tRPC `site.create` and `site.update` procedures (both `ownerAdminProcedure`) SHALL accept these optional fields, and `site.list` SHALL return them.

#### Scenario: Create a site with coordinates

- **WHEN** an org owner/admin calls `site.create` with `latitude=37.5665`, `longitude=126.9780`, `address="서울특별시 중구"`
- **THEN** the created Site row persists those values and they are returned in `site.list`

#### Scenario: Create a site without coordinates

- **WHEN** `site.create` is called with no location fields
- **THEN** the Site is created with `latitude=null`, `longitude=null`, `address=null` and no error is raised

#### Scenario: Update a site location

- **WHEN** an org owner/admin calls `site.update` with new `latitude`/`longitude`/`address`
- **THEN** the Site row is updated and the new values are returned

#### Scenario: Coordinate range validation

- **WHEN** `site.create`/`site.update` receives `latitude` outside `[-90, 90]` or `longitude` outside `[-180, 180]`
- **THEN** the procedure rejects with a `BAD_REQUEST` validation error and no row is written

#### Scenario: Non-member is rejected

- **WHEN** a user who is not an owner/admin of the org calls `site.update` with location fields
- **THEN** the procedure rejects with `FORBIDDEN`

### Requirement: Naver Maps SDK Loader Scoped to the Map Surface

The system SHALL provide a `NaverMapsProvider` that loads the Naver Maps JavaScript SDK via `next/script`, scoped to the project-map route and the location-picker surfaces only (NOT loaded globally on every page). The provider SHALL read the public client id from `NEXT_PUBLIC_NAVER_MAP_CLIENT_ID` and expose a ready/loading/error state to descendants. A reusable `naver-map.tsx` component SHALL render a map container and geo markers from the loaded SDK.

#### Scenario: SDK loads on the map route

- **WHEN** the project map route mounts inside `NaverMapsProvider`
- **THEN** the Naver Maps SDK script is injected once and child map components render after the ready state is reached

#### Scenario: Missing public client id

- **WHEN** `NEXT_PUBLIC_NAVER_MAP_CLIENT_ID` is unset
- **THEN** the provider surfaces an error/disabled state with a readable message instead of throwing or rendering a broken map

#### Scenario: SDK not loaded on unrelated pages

- **WHEN** a user navigates a page that is not the project map route or a location picker
- **THEN** the Naver Maps SDK script is NOT injected

### Requirement: Project-Level Naver Map of Sites

The system SHALL provide a project-level map view at route `app/(app)/orgs/[orgId]/projects/[projectId]/map/page.tsx` (reachable via a project nav entry) that renders every Site of the project as a marker at its `latitude`/`longitude`. Clicking a marker SHALL navigate to that Site's floor-plans index (`/orgs/[orgId]/projects/[projectId]/sites/[siteId]/floor-plans`). Sites without coordinates SHALL be listed in a side panel as "unplaced". Each marker SHALL display the site name, device count, and an aggregate online/offline status color (MVP: no SSE streaming on the project map).

#### Scenario: Sites with coordinates render as markers

- **WHEN** the project map loads and the project has sites with `latitude`/`longitude`
- **THEN** each such site renders as a marker at its coordinates with its name and device count

#### Scenario: Marker click navigates to the site floor plans

- **WHEN** the user clicks a site marker
- **THEN** the app navigates to that site's floor-plans index route

#### Scenario: Sites without coordinates appear in the unplaced panel

- **WHEN** the project has sites with null coordinates
- **THEN** those sites are listed in the "unplaced" side panel and are not rendered as markers

#### Scenario: Aggregate status color

- **WHEN** a site marker is rendered
- **THEN** its color reflects the aggregate online/offline state of the site's devices

### Requirement: Site Location Picker

The system SHALL provide a `site-location-picker.tsx` component embedding a Naver map where clicking the map drops or moves a single pin and writes the resulting `latitude`/`longitude` back to the site create/edit form. When the server geocoding secret is configured, clicking SHALL reverse-geocode the point and autofill the `address` field; when the secret is absent, the picker SHALL degrade gracefully (pin + coordinates still work, address autofill is skipped). The picker SHALL be wired into the site create dialog and a site edit affordance.

#### Scenario: Click to place a pin

- **WHEN** the user clicks a point on the picker map
- **THEN** a single pin is placed at that point and the form's `latitude`/`longitude` values update to the clicked coordinates

#### Scenario: Move an existing pin

- **WHEN** a pin already exists and the user clicks a new point
- **THEN** the pin moves to the new point and the form coordinates update accordingly

#### Scenario: Reverse geocoding autofills address

- **WHEN** `NAVER_MAP_CLIENT_SECRET` is configured and the user drops a pin
- **THEN** the address field is autofilled from the reverse-geocode result

#### Scenario: Reverse geocoding unavailable

- **WHEN** `NAVER_MAP_CLIENT_SECRET` is not configured and the user drops a pin
- **THEN** the pin and coordinates are still captured and the address field is left for manual entry without error

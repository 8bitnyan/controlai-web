## ADDED Requirements

### Requirement: Floor Plan Geo-Location Persistence

Each FloorPlan (Prisma model `FloorPlan`) SHALL be able to persist an optional geographic pin consisting of `latitude` (Float, decimal degrees) and `longitude` (Float, decimal degrees). Both fields MUST be nullable so existing floor plans are unaffected and no backfill is required. The tRPC `floorPlan.create` and `floorPlan.update` procedures SHALL accept these optional fields, and `floorPlan.list` SHALL return them. Coordinates MUST be range-validated: `latitude` within `[-90, 90]` and `longitude` within `[-180, 180]`.

#### Scenario: List returns coordinates

- **WHEN** a client calls `floorPlan.list` for a site whose floor plans have coordinates
- **THEN** each returned floor plan includes its `latitude` and `longitude` (or `null` when unset)

#### Scenario: Create a floor plan without coordinates

- **WHEN** `floorPlan.create` (or `confirmUpload`) is called with no coordinate fields
- **THEN** the floor plan is created with `latitude=null` and `longitude=null` and no error is raised

#### Scenario: Coordinate range validation on create/update

- **WHEN** `floorPlan.create` or `floorPlan.update` receives `latitude` outside `[-90, 90]` or `longitude` outside `[-180, 180]`
- **THEN** the procedure rejects with a `BAD_REQUEST` validation error and no row is written

### Requirement: Floor Plan Set-Location Mutation

The system SHALL provide a `floorPlan.setLocation` tRPC mutation (org-scoped) accepting `{ orgId, floorPlanId, latitude, longitude }` where `latitude`/`longitude` are either both numbers (range-validated) or both `null`. It SHALL persist the pin on the target floor plan, enforcing the same authorization chain as the other floor-plan procedures (the floor plan's `site.project.orgId` MUST equal the caller's org).

#### Scenario: Place a pin

- **WHEN** an org member calls `setLocation` with valid `latitude`/`longitude` for a floor plan in their org
- **THEN** the floor plan row is updated with those coordinates and the updated row is returned

#### Scenario: Clear a pin

- **WHEN** `setLocation` is called with `latitude=null` and `longitude=null`
- **THEN** the floor plan's coordinates are cleared to `null` and the floor plan is treated as unplaced

#### Scenario: Cross-org access is rejected

- **WHEN** a caller invokes `setLocation` for a floor plan whose site belongs to a different org
- **THEN** the mutation rejects with `FORBIDDEN` and no row is written

#### Scenario: Invalid coordinates rejected

- **WHEN** `setLocation` receives a `latitude`/`longitude` out of valid range, or only one of the two set
- **THEN** the mutation rejects with a `BAD_REQUEST` validation error

### Requirement: Floor-Plans Page Geo Map and Navigable Sidebar

The site floor-plans page (`app/(app)/orgs/[orgId]/projects/[projectId]/sites/[siteId]/floor-plans/page.tsx`) SHALL render, in addition to the existing floor-plan grid, (a) a **navigable sidebar** listing every floor plan of the site split into "placed" (has coordinates) and "unplaced" (no coordinates) sections, and (b) a **minimized map docked to the bottom-left corner** of the page. The map SHALL be wrapped in `NaverMapsProvider` and SHALL center on the **site's** `latitude`/`longitude`. This surface SHALL be scoped to a single site and its own floor plans; it MUST NOT render markers for other sites, and the project-level `/map` view MUST remain unchanged.

#### Scenario: Placed floor plans render as pins

- **WHEN** the floor-plans page loads and the site has floor plans with coordinates
- **THEN** each such floor plan renders as a pin on the minimap and appears in the sidebar "placed" section

#### Scenario: Unplaced floor plans listed separately

- **WHEN** a floor plan has null coordinates
- **THEN** it appears in the sidebar "unplaced" section and is not rendered as a pin

#### Scenario: Sidebar row focuses its pin

- **WHEN** the user clicks a placed floor plan's sidebar row
- **THEN** the minimap pans to / focuses that floor plan's pin

#### Scenario: Map centers on the site

- **WHEN** the site has a coordinate and the floor-plans page loads
- **THEN** the minimap is centered on the site's coordinate

#### Scenario: Site has no coordinate

- **WHEN** the site itself has no `latitude`/`longitude`
- **THEN** the minimap shows a readable hint to set the site location first (pins cannot be placed without a site center) and does not crash

### Requirement: Draggable Floor-Plan Pin Placement

The floor-plans minimap SHALL let the operator position a floor plan's pin by dragging. A new floor-plan pin SHALL **default to the site's coordinate** when first placed (via an "Place on map" affordance on an unplaced floor plan). Dragging a pin to a new point SHALL persist the new coordinate through `floorPlan.setLocation`, and the displayed list SHALL reflect the placed/unplaced state after the change. The reusable `NaverMap` marker API SHALL support a draggable marker that reports its final coordinate on drag end.

#### Scenario: Place an unplaced floor plan

- **WHEN** the operator triggers "Place on map" on an unplaced floor plan
- **THEN** a pin appears at the site's coordinate, `setLocation` persists it, and the floor plan moves to the "placed" section

#### Scenario: Drag a pin to reposition

- **WHEN** the operator drags a floor plan's pin to a new point on the minimap
- **THEN** the pin's final coordinate is persisted via `setLocation` and the sidebar reflects the updated location

#### Scenario: Remove a pin

- **WHEN** the operator clears a placed floor plan's location
- **THEN** `setLocation` is called with null coordinates and the floor plan returns to the "unplaced" section

### Requirement: Address-Aware Site Location Label

The site header location control (`site-location-button.tsx`) SHALL display the site's reverse-geocoded `address` together with its `latitude`/`longitude` coordinates when both are available: the address on one line and the coordinates (formatted to 4 decimals) on another. When the address is absent, it SHALL fall back to showing the coordinates only. When no location is set, it SHALL continue to show the existing "Set location" affordance.

#### Scenario: Address and coordinates both shown

- **WHEN** a site has a coordinate and a non-empty `address`
- **THEN** the label shows the address line and the `lat, lng` coordinate line together

#### Scenario: Coordinates only

- **WHEN** a site has a coordinate but no `address`
- **THEN** the label shows the `lat, lng` coordinates only, with no empty address line

#### Scenario: No location set

- **WHEN** a site has no `latitude`/`longitude`
- **THEN** the label shows the existing "Set location" affordance unchanged

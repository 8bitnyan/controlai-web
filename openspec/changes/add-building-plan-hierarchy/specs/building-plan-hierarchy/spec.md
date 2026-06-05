## ADDED Requirements

### Requirement: Building Entity Persistence

The system SHALL provide a `Building` entity (Prisma model `Building`) that belongs to a
`Site` and acts as a directory for floors. A Building SHALL persist `name` (string, required),
optional building-image fields (`imageUrl`, `imageWidth`, `imageHeight`), and an optional
geographic pin (`latitude Float?`, `longitude Float?`, both nullable). Buildings SHALL be
created, listed, fetched, updated, and deleted through an org-scoped `building` tRPC router
that enforces the same `orgId → site → project.orgId` authorization chain as the floor-plan
procedures. Deleting a Site SHALL cascade-delete its Buildings.

#### Scenario: Create a building under a site

- **WHEN** an org member calls `building.create` with `{ orgId, siteId, name }` for a site in their org
- **THEN** a Building row is created with that name, `imageUrl=null`, and `latitude=null`/`longitude=null`, and the created row is returned

#### Scenario: List buildings for a site

- **WHEN** a client calls `building.list` with `{ orgId, siteId }`
- **THEN** all buildings of that site are returned, each including its image fields and coordinates (or `null` when unset)

#### Scenario: Cross-org building access is rejected

- **WHEN** a caller invokes any `building` procedure for a building (or site) belonging to a different org
- **THEN** the procedure rejects with `FORBIDDEN` and no row is written

#### Scenario: Deleting a building orphans its floors

- **WHEN** `building.delete` removes a building that has floors (FloorPlans with that `buildingId`)
- **THEN** the building row is deleted and each of its floors has `buildingId` set to `null` (becoming a standalone plan), and no floor row is deleted

### Requirement: Building Geo-Pin Set-Location

The system SHALL provide a `building.setLocation` tRPC mutation (org-scoped) accepting
`{ orgId, buildingId, latitude, longitude }` where `latitude`/`longitude` are either both
numbers (range-validated: latitude `[-90, 90]`, longitude `[-180, 180]`) or both `null`. It
SHALL persist (or clear) the building's geo pin and enforce the building→site→org
authorization chain.

#### Scenario: Place a building pin

- **WHEN** an org member calls `building.setLocation` with valid coordinates for a building in their org
- **THEN** the building row is updated with those coordinates and the updated row is returned

#### Scenario: Clear a building pin

- **WHEN** `building.setLocation` is called with `latitude=null` and `longitude=null`
- **THEN** the building's coordinates are cleared and the building is treated as unplaced on the geo map

#### Scenario: Invalid building coordinates rejected

- **WHEN** `building.setLocation` receives coordinates out of valid range, or only one of the two set
- **THEN** the mutation rejects with a `BAD_REQUEST` validation error and no row is written

### Requirement: Building Image Upload

The system SHALL allow uploading and replacing a Building's image through `building.requestUpload`,
`building.confirmUpload`, and `building.replaceImage` mutations that mirror the floor-plan upload
protocol. Object keys SHALL use the prefix `uploads/staging/orgs/{orgId}/buildings/{buildingId}/`.
`requestUpload` SHALL validate content type (`image/png` or `image/jpeg`) and size (≤ 20 MB) and
return a presigned PUT URL. `confirmUpload`/`replaceImage` SHALL verify the object key prefix
matches the org+building, confirm the object exists, and persist the public URL plus image
dimensions on the Building.

#### Scenario: Request a building image upload URL

- **WHEN** an org member calls `building.requestUpload` with a valid content type and size for a building in their org
- **THEN** a presigned PUT URL and an object key under the building's prefix are returned

#### Scenario: Confirm a building image upload

- **WHEN** `building.confirmUpload` is called with an object key that exists and matches the org+building prefix
- **THEN** the building's `imageUrl`, `imageWidth`, and `imageHeight` are persisted from the upload

#### Scenario: Mismatched object key rejected

- **WHEN** `building.confirmUpload` or `building.replaceImage` receives an object key whose prefix does not match the org+building
- **THEN** the mutation rejects with a `BAD_REQUEST` error and the building is not updated

### Requirement: Floor-to-Building Linkage

A `FloorPlan` SHALL be able to optionally belong to a `Building` via a nullable `buildingId`
foreign key, with `onDelete: SetNull`. The `floorPlan.create` and `floorPlan.confirmUpload`
procedures SHALL accept an optional `buildingId` (and optional `level` ordinal). The
`floorPlan.list` procedure SHALL return `buildingId`, `pinX`, `pinY`, and `level`, and SHALL
support an optional `buildingId` filter. A FloorPlan with `buildingId == null` is a **standalone
plan**; a FloorPlan with `buildingId != null` is a **floor** of that building.

#### Scenario: Create a floor inside a building

- **WHEN** `floorPlan.create` (or `confirmUpload`) is called with a `buildingId` for a building in the caller's org
- **THEN** the floor plan is created with that `buildingId` and appears as a floor of the building

#### Scenario: Create a standalone plan

- **WHEN** `floorPlan.create` (or `confirmUpload`) is called with no `buildingId`
- **THEN** the floor plan is created with `buildingId=null` and is treated as a standalone plan

#### Scenario: List floors of a building

- **WHEN** `floorPlan.list` is called with a `buildingId` filter
- **THEN** only floor plans whose `buildingId` matches are returned, each including `pinX`, `pinY`, and `level`

#### Scenario: Building of a different org rejected on create

- **WHEN** `floorPlan.create` is called with a `buildingId` whose building belongs to a different org
- **THEN** the procedure rejects with `FORBIDDEN` and no row is written

### Requirement: Floor Image-Pin on Building Image

The system SHALL provide a `floorPlan.setBuildingPin` tRPC mutation (org-scoped) accepting
`{ orgId, floorPlanId, pinX, pinY }` where `pinX`/`pinY` are either both numbers in the range
`[0, 100]` (percent of the building image dimensions) or both `null`. It SHALL persist (or clear)
the floor's pin position on its building's image and enforce the floor→site→org authorization
chain. The pin coordinate space is independent of the floor's own geographic `latitude`/`longitude`.

#### Scenario: Pin a floor on the building image

- **WHEN** an org member calls `floorPlan.setBuildingPin` with valid `pinX`/`pinY` for a floor in their org
- **THEN** the floor row is updated with those pin coordinates and the updated row is returned

#### Scenario: Clear a floor's building pin

- **WHEN** `floorPlan.setBuildingPin` is called with `pinX=null` and `pinY=null`
- **THEN** the floor's pin is cleared and the floor is treated as unpinned on the building image

#### Scenario: Out-of-range pin rejected

- **WHEN** `floorPlan.setBuildingPin` receives `pinX` or `pinY` outside `[0, 100]`, or only one of the two set
- **THEN** the mutation rejects with a `BAD_REQUEST` validation error and no row is written

### Requirement: Plans Page Redesign

The site floor-plans page SHALL be relabeled **"Plans"** (tab label and page heading), while the
route path remains `/floor-plans`. The page SHALL present an **Add menu** offering at least
**Add Building** and **Add Plan**. It SHALL render a **Buildings** section listing building cards
and a **Plans** section listing standalone floor-plan cards. The docked geo minimap, placement
sidebar, and placement dialog SHALL display **both** building geo-pins and standalone-plan
geo-pins, visually distinguished. Clicking a building pin or building card SHALL navigate to that
building's detail page; floors (FloorPlans with a `buildingId`) SHALL NOT appear as standalone
cards or geo-pins on this page.

#### Scenario: Add menu offers building and plan

- **WHEN** the operator opens the "Add" control on the Plans page
- **THEN** at least "Add Building" and "Add Plan" options are presented

#### Scenario: Add a building

- **WHEN** the operator chooses "Add Building" and submits a name
- **THEN** a building is created via `building.create` and a building card appears in the Buildings section

#### Scenario: Add a standalone plan

- **WHEN** the operator chooses "Add Plan" and completes the upload flow
- **THEN** a standalone floor plan (`buildingId=null`) is created and appears in the Plans section

#### Scenario: Buildings and standalone plans on the geo map

- **WHEN** the Plans page loads with placed buildings and placed standalone plans
- **THEN** building pins and standalone-plan pins both render on the minimap, visually distinguished, and floors of buildings do not render as separate pins

#### Scenario: Clicking a building pin navigates to the building page

- **WHEN** the operator clicks a building pin (or its card)
- **THEN** the app navigates to `/orgs/{orgId}/projects/{projectId}/sites/{siteId}/floor-plans/buildings/{buildingId}`

### Requirement: Building Detail Page

The system SHALL provide a Building detail page at
`sites/[siteId]/floor-plans/buildings/[buildingId]` that displays the building's image as a
backdrop with its floors rendered as **draggable pins** positioned by `pinX`/`pinY` (percent,
via `pctToPx`/`pxToPct`). The page SHALL provide an **Add Floor** affordance that creates a floor
(FloorPlan with this `buildingId`) and uploads its plan image, a control to **upload/replace the
building image**, and a control to **set the building's geo location**. Dragging a floor pin SHALL
persist its position via `floorPlan.setBuildingPin`. Clicking a floor pin (or a floor list item)
SHALL open the existing floor-plan editor at `/floor-plans/{floorPlanId}`.

#### Scenario: Building page shows floors as pins on the building image

- **WHEN** the building has an image and floors with `pinX`/`pinY` set
- **THEN** each such floor renders as a pin at its position on the building image

#### Scenario: Add a floor to the building

- **WHEN** the operator uses "Add Floor" and completes the upload
- **THEN** a FloorPlan with this `buildingId` is created and appears in the building's floor list

#### Scenario: Drag a floor pin to reposition it

- **WHEN** the operator drags a floor pin on the building image and releases it
- **THEN** the floor's `pinX`/`pinY` are persisted via `floorPlan.setBuildingPin` and the pin stays at the new position

#### Scenario: Open a floor's editor

- **WHEN** the operator clicks a floor pin or floor list item
- **THEN** the app navigates to the floor's editor at `/orgs/{orgId}/projects/{projectId}/sites/{siteId}/floor-plans/{floorPlanId}`

#### Scenario: Building without an image

- **WHEN** the building has no image yet
- **THEN** the page shows an upload prompt instead of the pin backdrop, and floor pins cannot be placed until an image exists

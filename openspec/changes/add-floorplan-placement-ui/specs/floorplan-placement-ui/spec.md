# floorplan-placement-ui Specification (Delta)

## ADDED Requirements

### Requirement: Operators MUST be able to upload a PNG or JPG floor plan image for a Site via a presigned-URL flow

The system SHALL expose two tRPC procedures, `floorPlan.requestUpload` and `floorPlan.confirmUpload`, that together implement a two-step S3 presigned-PUT upload flow. The browser SHALL upload bytes directly to S3 using the presigned URL; the Next.js server MUST NOT proxy file bytes.

`requestUpload` MUST reject any request whose `contentType` is not `image/png` or `image/jpeg`, or whose `sizeBytes` exceeds 20 MB, or whose caller is not an authenticated org member with write access to the target Site. The presigned URL TTL MUST be 5 minutes.

`confirmUpload` MUST reject any `objectKey` that does not match the prefix `orgs/<orgId>/sites/<siteId>/floor-plans/`, MUST HEAD-check that the S3 object exists, and MUST create the `FloorPlan` row with `imageUrl` computed from the bucket's public base URL.

#### Scenario: Happy-path upload of a 5 MB PNG

- **GIVEN** an authenticated user with write access to Site `site-1`
- **WHEN** the browser calls `trpc.floorPlan.requestUpload({ siteId: 'site-1', contentType: 'image/png', sizeBytes: 5_000_000 })`
- **THEN** the response is `{ uploadUrl: '<presigned PUT URL>', objectKey: 'orgs/<orgId>/sites/site-1/floor-plans/<uuid>.png', expiresInSeconds: 300 }`
- **WHEN** the browser issues `PUT <uploadUrl>` with the PNG body and `Content-Type: image/png`
- **THEN** S3 returns `200 OK`
- **WHEN** the browser calls `trpc.floorPlan.confirmUpload({ siteId: 'site-1', name: '1F Plan', kind: 'PLAN', objectKey: '<same key>', imageWidth: 2048, imageHeight: 1536 })`
- **THEN** a new `FloorPlan` row is created with `imageUrl` pointing to the public URL of `<objectKey>`
- **AND** the response contains the full row including `id`, `imageWidth`, `imageHeight`

#### Scenario: Wrong content type rejected

- **WHEN** the browser calls `trpc.floorPlan.requestUpload({ siteId: 'site-1', contentType: 'application/pdf', sizeBytes: 1_000_000 })`
- **THEN** the request is rejected with a tRPC `BAD_REQUEST` error containing the message `"unsupported content type"`
- **AND** no S3 presigned URL is issued

#### Scenario: Oversize file rejected

- **WHEN** the browser calls `trpc.floorPlan.requestUpload({ siteId: 'site-1', contentType: 'image/jpeg', sizeBytes: 25_000_000 })`
- **THEN** the request is rejected with a tRPC `BAD_REQUEST` error containing the message `"file too large"`

#### Scenario: Cross-site objectKey rejected at confirm

- **GIVEN** the browser obtained a presigned URL for Site `site-1`
- **WHEN** the browser calls `trpc.floorPlan.confirmUpload({ siteId: 'site-2', name: 'X', kind: 'PLAN', objectKey: 'orgs/<orgId>/sites/site-1/floor-plans/<uuid>.png', imageWidth: 2048, imageHeight: 1536 })`
- **THEN** the request is rejected with a tRPC `BAD_REQUEST` error containing the message `"object key site mismatch"`
- **AND** no `FloorPlan` row is created

#### Scenario: Missing S3 object rejected at confirm

- **WHEN** `confirmUpload` is called with an `objectKey` that does not exist in S3
- **THEN** the request is rejected with a tRPC `NOT_FOUND` error containing the message `"upload not found"`

### Requirement: DevicePlacement x/y coordinates MUST represent percentage of the floor plan image dimensions

All UI write paths to `DevicePlacement.x` and `DevicePlacement.y` SHALL store values in the closed range `[0, 100]` where `0` is the left/top edge of the image and `100` is the right/bottom edge. All UI read paths SHALL interpret stored x/y as percentages and convert to pixel positions using the current `FloorPlan.imageWidth` and `FloorPlan.imageHeight`.

`trpc.devicePlacement.upsert` SHALL accept any float (data-layer compatibility) but the UI MUST never write values outside `[0, 100]`.

#### Scenario: Drag-stop converts pixel position to percentage on save

- **GIVEN** a FloorPlan with `imageWidth=2000`, `imageHeight=1000`
- **AND** an operator drags a device node to pixel position `(500, 250)` within the rendered image
- **WHEN** the drag completes
- **THEN** the editor calls `trpc.devicePlacement.upsert({ floorPlanId, deviceKey, x: 25.0, y: 25.0 })`
- **AND** the stored row has `x=25.0, y=25.0`

#### Scenario: Initial render converts percentage to pixel position

- **GIVEN** a DevicePlacement with `x=50.0, y=75.0` and FloorPlan `imageWidth=2000, imageHeight=1000`
- **WHEN** the editor page first renders
- **THEN** the corresponding xyflow node is positioned at pixel `(1000, 750)` inside the image's rendered viewport

### Requirement: Operators MUST be able to view and edit device placements on a floor plan via an xyflow-based editor

The system SHALL provide a route `/orgs/[orgId]/projects/[projectId]/sites/[siteId]/floor-plans/[floorPlanId]` rendering a `<ReactFlow>`-based editor with the floor plan image as a background and each `DevicePlacement` row as a positioned node. The editor MUST support: drag-to-move, click-to-select, Delete key to remove placement, and a sidebar listing Site devices not yet placed on this floor plan (drag source).

#### Scenario: Drag from sidebar creates a new placement

- **GIVEN** Device `dev-1` is in Site `site-1`'s roster and has no DevicePlacement for FloorPlan `fp-1`
- **AND** the operator opens the editor for `fp-1`
- **WHEN** the operator drags `dev-1` from the sidebar onto the canvas at percent position `(40, 60)`
- **THEN** `trpc.devicePlacement.upsert({ floorPlanId: 'fp-1', deviceKey: 'dev-1', x: 40, y: 60 })` is called
- **AND** the device disappears from the sidebar
- **AND** a new node for `dev-1` appears on the canvas at the drop location

#### Scenario: Delete key removes placement

- **GIVEN** an existing DevicePlacement for `dev-1` on `fp-1`
- **WHEN** the operator clicks the node and presses Delete
- **THEN** `trpc.devicePlacement.delete({ floorPlanId: 'fp-1', deviceKey: 'dev-1' })` is called
- **AND** the node is removed from the canvas
- **AND** `dev-1` returns to the unplaced-devices sidebar

#### Scenario: All four DeviceRegistrationState values are placeable

- **GIVEN** Site `site-1` has four devices, one in each state: `UNREGISTERED`, `REGISTERING`, `REGISTERED`, `ORPHANED`
- **WHEN** the operator opens the floor plan editor for a FloorPlan in `site-1`
- **THEN** all four devices appear in the unplaced-devices sidebar and are draggable onto the canvas

### Requirement: The editor MUST support a global "Edit mode" toggle that makes the canvas read-only when off

When Edit mode is off, the editor MUST set `nodesDraggable={false}`, MUST hide the unplaced-devices sidebar, and MUST disable the Delete-key handler and drop handler. No write calls (`devicePlacement.upsert`, `devicePlacement.delete`) MAY fire while Edit mode is off. Edit mode state is NOT persisted to the database; it defaults to off on page load.

#### Scenario: Edit mode off blocks drag

- **GIVEN** an existing DevicePlacement for `dev-1` on `fp-1`
- **AND** the editor is open with Edit mode off
- **WHEN** the operator attempts to drag the node
- **THEN** the node does not move
- **AND** no `devicePlacement.upsert` call is made

#### Scenario: Edit mode off hides sidebar

- **GIVEN** the editor is open with Edit mode off
- **THEN** the unplaced-devices sidebar is not rendered

### Requirement: Each device node MUST render in one of two visualization modes: Simple or Detailed

The editor SHALL expose a per-user mode toggle persisted to `localStorage` under key `floorplan-view-mode:<floorPlanId>` with allowed values `"simple"` and `"detailed"`. The default for a previously-unseen floor plan MUST be `"simple"`. The mode MUST NOT be persisted to the database.

In **Simple** mode, each node MUST render a compact pill whose fill color encodes on/off state and whose outline style encodes registration state:
- Fill color `green` when the device has emitted at least one telemetry reading within the last 30 seconds, otherwise `gray`.
- Outline style `solid 2px` when `device.registrationState` is `REGISTERED` or `REGISTERING`, otherwise `dashed 2px`.

In **Detailed** mode, each node MUST render an enlarged card containing: the Simple pill, the device label, the latest numeric reading (if any), and a live sparkline rendered by the existing `NodeSparkline` component.

#### Scenario: Default mode is simple

- **GIVEN** a fresh browser session with empty `localStorage`
- **WHEN** the operator opens a floor plan editor for the first time
- **THEN** the mode toggle reads "Simple"
- **AND** each device node renders as the compact pill (no sparkline visible)

#### Scenario: Toggling to Detailed shows sparklines without resubscribing SSE

- **GIVEN** the editor is open in Simple mode and `useSiteInbound` has an active EventSource
- **WHEN** the operator toggles the mode to "Detailed"
- **THEN** each device node re-renders as the enlarged card with a `NodeSparkline` element visible
- **AND** the EventSource connection count remains 1 (no reconnect occurs)
- **AND** `localStorage['floorplan-view-mode:<floorPlanId>']` equals `"detailed"`

#### Scenario: On/off color reflects latest telemetry

- **GIVEN** a placement for `dev-1` and the most recent telemetry for `dev-1` has `ts = now - 5s`
- **THEN** the Simple pill for `dev-1` is filled green
- **WHEN** 35 seconds pass with no new telemetry
- **THEN** the Simple pill for `dev-1` transitions to filled gray

#### Scenario: Outline style reflects registration state

- **GIVEN** Devices `dev-r` (REGISTERED), `dev-i` (REGISTERING), `dev-u` (UNREGISTERED), `dev-o` (ORPHANED) each placed on `fp-1`
- **THEN** `dev-r` and `dev-i` render with a solid 2 px outline
- **AND** `dev-u` and `dev-o` render with a dashed 2 px outline

### Requirement: Live telemetry MUST auto-stream while the editor page is open, regardless of view mode

The editor MUST subscribe to the Site's SSE inbound stream via `useSiteInbound(siteId)` immediately on mount and MUST close the subscription only on unmount. Toggling between Simple and Detailed mode MUST NOT open or close the SSE connection. Telemetry events MUST be routed to the existing `canvas-store.updateNodeTelemetry` reducer so that the Simple-mode on/off color and the Detailed-mode sparkline read from the same buffer.

#### Scenario: SSE remains connected across mode toggles

- **GIVEN** the editor is open with SSE connected
- **WHEN** the operator toggles mode Simple → Detailed → Simple → Detailed five times in succession
- **THEN** the EventSource is opened exactly once and closed zero times during the page session

### Requirement: A site-scoped index page MUST list all floor plans as a thumbnail grid

The system SHALL provide a route `/orgs/[orgId]/projects/[projectId]/sites/[siteId]/floor-plans` that lists all FloorPlans for the Site as a grid of cards. Each card MUST display the floor plan image thumbnail, `name`, `kind`, the number of placements, and the last-updated timestamp, and MUST link to the editor for that floor plan. The page MUST expose an action to upload a new floor plan via the `floorPlan.requestUpload` / `confirmUpload` flow.

#### Scenario: Empty state with no floor plans

- **GIVEN** Site `site-1` has zero FloorPlans
- **WHEN** the operator navigates to the floor-plans index for `site-1`
- **THEN** an empty-state card is rendered with a primary CTA "Upload your first floor plan"
- **AND** no grid is rendered

#### Scenario: Multiple floor plans listed and ordered

- **GIVEN** Site `site-1` has three FloorPlans `fp-1`, `fp-2`, `fp-3` with distinct names
- **WHEN** the operator navigates to the floor-plans index
- **THEN** three cards are rendered, one per floor plan
- **AND** each card links to `/orgs/<orgId>/projects/<projectId>/sites/site-1/floor-plans/<fp-id>`

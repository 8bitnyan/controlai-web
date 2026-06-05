# Design: Buildings + Plans Hierarchy

## Context

The site "Floor Plans" tab is a flat list. Investigation confirmed the whole stack needed
to add a parent **Building** layer already exists as internal prior-art:

- **Image upload pipeline** (`s3.ts` `buildFloorPlanObjectKey`/`presignPutObject`/`headObject`/
  `publicUrlFor`; `floorPlan` router `requestUpload`/`confirmUpload`/`replaceImage`;
  `floor-plan-uploader.tsx` 3-step flow with `readImageDimensions`). Object-key convention is
  `uploads/staging/orgs/{orgId}/{entityType}/{entityId}/{uuid}.{ext}` — directly extensible.
- **Geo-pin map** (`floor-plan-geo-map.tsx`, `floor-plan-placement-dialog.tsx`,
  `floor-plan-sidebar.tsx`, reusable `naver-map.tsx` `MapMarker` with `onClick`/`onDragEnd`;
  `project-map-view.tsx` shows the click-pin-to-navigate pattern).
- **Image-coordinate pin placement** (`lib/floor-plan/coords.ts` `pctToPx`/`pxToPct`;
  `floor-plan-editor.tsx` stores placements as percent and converts to px for rendering).

So this change is overwhelmingly *composition of existing patterns*, not new mechanics.

## Goals / Non-Goals

- **Goals**: model Building→Floor; building geo-pin on the site map; building image with
  floor pins; keep standalone plans working; relabel tab to "Plans"; extensible Add menu.
- **Non-Goals**: renaming the route path; >2 levels; building-image georeferencing; device
  telemetry on the building image; auto-migrating existing plans into buildings.

## Key Decisions

### Decision 1: New `Building` entity vs reuse Site hierarchy

**Chosen: new `Building` Prisma model.** A building needs its own *image* (for floor pins)
and a geo-pin, but it is **not** a Site (no brokers/gateways/devices/dashboard). Overloading
`Site.parentSiteId` would entangle building concepts with the full site machinery and the
`restructure-site-hierarchy` work. A dedicated, lean `Building` table keeps concerns separate.

```prisma
model Building {
  id          String   @id @default(cuid())
  siteId      String
  name        String
  imageUrl    String?
  imageWidth  Int?
  imageHeight Int?
  latitude    Float?   // geo-pin on the SITE map
  longitude   Float?
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt
  site        Site        @relation(fields: [siteId], references: [id], onDelete: Cascade)
  floorPlans  FloorPlan[]
  @@index([siteId])
}
```

### Decision 2: Floor = existing `FloorPlan` + nullable parent + image-pin

**Chosen: extend `FloorPlan`, do not create a separate `Floor` model.** Per the user, floors
are *full* floor plans (image + device editor). Reusing `FloorPlan` means the entire existing
editor, device-placement, and detail route work unchanged for floors.

```prisma
// added to model FloorPlan
buildingId String?
pinX       Float?   // percent 0–100 on the BUILDING image (null = unpinned)
pinY       Float?
level      Int?     // optional ordinal for floor ordering within a building
building   Building? @relation(fields: [buildingId], references: [id], onDelete: SetNull)
@@index([buildingId])
```

- `buildingId == null` → **standalone plan**: uses `latitude`/`longitude` for the geo map
  (today's behavior, untouched).
- `buildingId != null` → **floor**: uses `pinX`/`pinY` on the building image. Its
  `latitude`/`longitude` are ignored on the geo map (the *building's* pin represents it there).
- `onDelete: SetNull` — deleting a building **orphans** its floors into standalone plans
  rather than deleting them (safer; avoids accidental data loss of device placements).

### Decision 3: Coordinate semantics — geo vs image-pin

Two independent coordinate spaces, never mixed:

```mermaid
flowchart TD
  Site["Site map (Naver, lat/lng)"]
  Site -->|building pin lat/lng| Building
  Site -->|standalone plan pin lat/lng| StandalonePlan["Standalone FloorPlan"]
  Building -->|"building image (pctToPx)"| FloorPin["Floor pin pinX/pinY %"]
  FloorPin --> Floor["FloorPlan (buildingId set)"]
  Floor -->|unchanged| Editor["Device editor (DevicePlacement x/y %)"]
```

- Building/standalone-plan **geo** pins: Naver `lat/lng`, persisted by `setLocation`.
- Floor pins on the building image: percent `pinX/pinY`, persisted by `setBuildingPin`,
  rendered with `pctToPx` exactly like device placements.

### Decision 4: Route path stays `/floor-plans`, label becomes "Plans"

**Chosen: relabel only.** Renaming the folder to `/plans` would require touching every
`/floor-plans` link (`project-map-view.tsx` lines 117/170/187, `site-location-button`,
existing tests) and would break bookmarks. The user asked for the **name** to change
("no longer floor plans, but just plans") — that is the visible label. We change the tab label
and page heading to "Plans" and keep the stable URL segment. The Building detail page nests as
`/floor-plans/buildings/[buildingId]` — `buildings` is a static segment so it takes priority
over the sibling `[floorPlanId]` dynamic segment (no Next.js routing conflict).

### Decision 5: Building-image floor placement — plain overlay, not React Flow

**Chosen: a lightweight absolutely-positioned draggable-pin overlay** (`building-floor-map.tsx`)
over the building `<img>`, reusing `pctToPx`/`pxToPct`. Floors per building are few (tens, not
hundreds); the React Flow editor (used for many device pins with pan/zoom) is heavier than
needed. Pins are HTML buttons positioned by percent; drag updates `pinX/pinY` via
`setBuildingPin`; click navigates to the floor editor. This keeps the building page simple and
avoids pulling React Flow into a new surface.

### Decision 6: Add menu extensibility

The header "Add" control is a dropdown (`Add Building`, `Add Plan`). Building → opens a
name-only create dialog (image uploaded afterward on the building page). Plan → opens the
**existing** `FloorPlanUploader` (standalone, `buildingId` unset). New entity types can be
added as menu items later without changing the page shell.

## Risks / Trade-offs

- **Dual meaning of `FloorPlan.latitude/longitude`** (used for standalone, ignored for floors):
  mitigated by always deriving geo pins from `buildingId == null` in queries/UI and documenting
  it in the spec. Cheaper than a polymorphic split.
- **`onDelete: SetNull` orphaning**: deleting a building silently turns floors into standalone
  plans (they reappear in the Plans section, unpinned). Acceptable and reversible; the delete
  dialog will warn the operator.
- **Relabel-not-rename** leaves a `/floor-plans` URL that says "Plans" — minor cosmetic
  mismatch, justified by link stability. Revisit if a full rename is later requested.

## Migration Plan

1. `add_building` — create `Building` table (+ `Site.buildings` relation back-reference).
2. `add_floorplan_building_link` — add nullable `buildingId`/`pinX`/`pinY`/`level` + index +
   FK (`SetNull`) to `FloorPlan`.

Both additive and nullable; no backfill. Existing floor plans remain standalone (`buildingId`
null) and behave exactly as before. Fully reversible (drop columns/table) with no data loss for
existing rows.

## Open Questions

None blocking — the four architectural decisions were confirmed with the user
(Building+standalone, new Building entity, floors are full plans, geo map shows both).

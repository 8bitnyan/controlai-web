---
slash_convergence_launched_at: 2026-06-05T02:10:45.343Z
---
# Change: Buildings + Plans Hierarchy (Floor Plans → Plans)

## Why

Today the site "Floor Plans" tab is a flat list of blueprint images, each optionally
dropped as a single geo-pin on the site map. Real sites are not flat: a site contains
**buildings**, and each building contains **floors**. Operators have no way to express
"Building A, Floors 1–5" — every floor plan is a sibling with no parent, and there is no
visual model of *which floor sits inside which building* or *where each floor is within the
building's footprint*.

This change reframes the tab from **"Floor Plans"** to **"Plans"** and introduces a
two-level hierarchy:

- A **Building** is a directory for floors. It has a geo-pin on the **site map** and its
  own **building image** (e.g. an exterior elevation, a stacked-floor diagram, or a site
  block plan) onto which floors are pinned.
- A **Floor** is a full floor plan (image + device-placement editor — unchanged) that
  optionally belongs to a building. When it belongs to a building it also carries a
  **pin position on the building image** (image x/y, not geo coordinates).
- A **standalone Plan** (a floor plan with no building) is still supported and still
  appears as a geo-pin on the site map, preserving today's flat workflow.

The "Add" affordance becomes a menu with multiple options — **Add Building** and
**Add Plan** — so the hierarchy is extensible without breaking the existing single-plan flow.

## What Changes

- **New `Building` entity (schema)**: new Prisma model `Building` with `siteId`, `name`,
  building-image fields (`imageUrl`, `imageWidth`, `imageHeight`), and a geo-pin
  (`latitude Float?`, `longitude Float?`). New migration `add_building`.
- **`FloorPlan` gains a parent + image-pin (schema)**: add nullable `buildingId String?`
  (FK to `Building`, `onDelete: SetNull` so deleting a building does not destroy its floors —
  they become standalone), nullable `pinX Float?` / `pinY Float?` (percent 0–100 position on
  the **building image**), and a nullable `level Int?` ordinal for floor ordering. Existing
  `latitude`/`longitude` are retained and used only for **standalone** plans on the geo map.
  New migration `add_floorplan_building_link`.
- **New `building` tRPC router**: `list`, `get`, `create`, `update`, `delete`,
  `setLocation` (geo-pin), and the image upload trio `requestUpload` / `confirmUpload` /
  `replaceImage` — mirroring the existing `floorPlan` upload protocol and the same
  `orgId → site → project.orgId` authorization chain.
- **`floorPlan` router extensions**: `create` / `confirmUpload` accept an optional
  `buildingId` and `level`; a new `setBuildingPin` mutation persists (or clears) a floor's
  `pinX`/`pinY` on the building image; `list` returns `buildingId`, `pinX`, `pinY`, `level`;
  optional `buildingId` filter on `list`.
- **Plans page redesign** (`sites/[siteId]/floor-plans/page.tsx`): relabel header + tab to
  **"Plans"**; replace the single "Add Floor Plan" button with an **Add menu**
  (Add Building / Add Plan); render a **Buildings** section (building cards) above a
  **Plans** section (standalone floor-plan cards). The docked minimap + placement sidebar +
  placement dialog show **both** building pins **and** standalone-plan pins, visually
  distinguished. Clicking a **building pin** (or building card) navigates into the building
  detail page.
- **New Building detail page** (`sites/[siteId]/floor-plans/buildings/[buildingId]/page.tsx`):
  shows the **building image** as a backdrop with **draggable floor pins** placed on it
  (image x/y via the existing `pctToPx`/`pxToPct` helpers). An **Add Floor** affordance
  creates a floor (FloorPlan with `buildingId`) and uploads its plan image. Includes building
  image upload/replace and a "set building location" control. Clicking a floor pin or floor
  card opens the existing floor-plan editor at `/floor-plans/[floorPlanId]`.
- **Tests**: unit coverage for the `building` router (CRUD, `setLocation`, upload prefix +
  ownership, FORBIDDEN), `floorPlan.setBuildingPin` (persist/clear/range/FORBIDDEN) and
  `buildingId` pass-through, the building-floor-map component (pin placement + drag), the
  Plans-page add-menu + building/plan sectioning, and the geo map rendering both pin types.
  Naver SDK and S3 fully mocked — no network.

### Non-goals (out of scope)

- **Renaming the route path** `/floor-plans` → `/plans`. Only the **label** changes to
  "Plans"; the URL segment stays `/floor-plans` to avoid breaking existing links
  (`project-map-view.tsx`, bookmarks, tests). See `design.md`.
- More than two hierarchy levels (no building → wing → floor; no sub-floors).
- Georeferencing the building image itself (rotation/scale on the geo map) — building geo
  position is a single point pin, like floor plans today.
- Drawing device telemetry on the building image (devices stay on the per-floor editor).
- Migrating existing standalone floor plans into buildings (operators do that manually).
- Changing `DevicePlacement` (per-floor image x/y placement is untouched).

## Impact

- **Affected specs**:
  - **NEW** capability `building-plan-hierarchy` (this change): Building entity +
    persistence, building geo-pin, building image upload, floor↔building linkage, floor
    image-pin on the building image, Plans-page redesign (add-menu + sections + dual-pin map),
    and the Building detail page.
  - No modification to the pending `floorplan-geo-placement` / `floorplan-placement-ui`
    changes — this layers additively on top.
- **Affected code** (target paths):
  - `packages/db/prisma/schema.prisma` — new `Building` model; add `buildingId`/`pinX`/`pinY`/
    `level` to `FloorPlan`; two additive migrations.
  - `packages/shared-types/src/building.ts` — **NEW** Building DTO + upload protocol schemas;
    re-export from `index.ts`.
  - `packages/shared-types/src/floor-plan.ts` — extend confirm-upload/create inputs with
    optional `buildingId`/`level`.
  - `packages/api/src/lib/storage/s3.ts` — add `buildBuildingObjectKey` (prefix
    `uploads/staging/orgs/{orgId}/buildings/{buildingId}/`).
  - `packages/api/src/routers/building.ts` — **NEW** router; register in
    `packages/api/src/root.ts`.
  - `packages/api/src/routers/floorPlan.ts` — accept `buildingId`/`level`; add
    `setBuildingPin`; surface fields in `list`.
  - `apps/web/app/(app)/orgs/[orgId]/projects/[projectId]/sites/[siteId]/layout.tsx` —
    relabel tab to "Plans".
  - `.../sites/[siteId]/floor-plans/page.tsx` — Plans redesign (add-menu, sections, dual-pin map).
  - `.../sites/[siteId]/floor-plans/buildings/[buildingId]/page.tsx` — **NEW** Building detail page.
  - `apps/web/components/buildings/*` — **NEW** building card, building-floor-map (image-pin),
    building uploader/replace, add-plan-menu (design docs in `.slash/design/` drive the visuals).
  - `apps/web/components/floor-plans/floor-plan-geo-map.tsx`, `floor-plan-sidebar.tsx`,
    `floor-plan-placement-dialog.tsx` — extend to carry building pins + navigate-on-click.
  - Test files alongside the above.
- **Environment**: reuses existing Naver keys and S3 config. No new env vars.
- **Dependencies**: no new runtime dependencies (reuses `NaverMap`, React, `pctToPx`/`pxToPct`).
- **Migration**: two additive migrations — one new table (`Building`), one set of nullable
  columns on `FloorPlan`. No backfill, no breaking change.
- **Design**: this change introduces **new UI surfaces** (Plans redesign + Building detail page +
  building-image floor-pin placement). Interface-Designer MUST produce/extend
  `.slash/design/DESIGN.md` before Coders implement the UI.
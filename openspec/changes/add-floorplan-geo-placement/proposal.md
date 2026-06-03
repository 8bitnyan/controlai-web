# Change: Floor-Plan Geo Placement + Address-Aware Site Label

## Why

Sites can now be pinned on a real-world Naver map, but a site's **floor plans** have no geographic position — they are image-only blueprints. Operators with a multi-building site cannot express *where on the ground* each building (floor plan) sits. This change gives each floor plan an optional real-world coordinate, surfaces a minimized map + navigable sidebar on the site's floor-plans page, and lets the operator drag a pin per floor plan to place it around the site. It also upgrades the site header location label to show the human-readable **address** alongside the raw coordinates.

## What Changes

- **Per-floor-plan coordinates (schema)**: add nullable `latitude Float?` / `longitude Float?` to the `FloorPlan` Prisma model. Nullable so existing floor plans are unaffected and no backfill is required. New migration `add_floorplan_geo_location`.
- **tRPC**: `floorPlan.create` + `floorPlan.update` accept optional, range-validated `latitude`/`longitude`; a new `floorPlan.setLocation` mutation persists a pin (or clears it) for one floor plan; `floorPlan.list` returns the coordinates. All keep the existing `orgId → site → project.orgId` authorization check.
- **Floor-plans page UI** (`sites/[siteId]/floor-plans`): a **navigable sidebar** listing every floor plan (placed / unplaced sections), plus a **minimized map docked to the bottom-left corner** of the page. The map centers on the **site's** coordinate. Each placed floor plan renders as a **draggable pin**; dragging persists the new coordinate via `setLocation`. Unplaced floor plans show a "Place on map" affordance that drops a pin at the site center for the operator to drag into position. Clicking a sidebar row pans/focuses its pin. New floor-plan pins **default to the site coordinate**.
- **Scope guard**: the minimap + pin placement live **only** on the site floor-plans page, scoped to one site and its own floor plans. The existing project-level `/map` view (`project-map-view.tsx`, sites-as-markers) is **NOT** modified to carry floor-plan pins.
- **Address-aware site label**: the site header location control (`site-location-button.tsx`) shows the reverse-geocoded `address` **and** the `lat, lng` coordinates together (address line + coordinate line), instead of coordinates only.
- **Tests**: unit coverage for `floorPlan.setLocation` (persist, clear, range validation, FORBIDDEN), create/update coordinate persistence, the floor-plan geo-map marker/sidebar mapping (placed vs unplaced split), and the address+coordinate label rendering. Naver SDK fully mocked — no network.

### Non-goals (out of scope)

- Floor-plan **rotation / orientation / scale-on-map** (georeferencing the image itself). A pin is a single point only.
- Drawing device telemetry on the geo map (devices stay on the image-based floor-plan editor).
- Adding floor-plan pins to the **project** `/map` view.
- Forward geocoding / address search box on the floor-plans page.
- Showing **other** sites' markers on the floor-plans minimap (single-site scope only).
- Any change to `DevicePlacement` (image x/y placement is untouched).

## Impact

- **Affected specs**:
  - **NEW** capability `floorplan-geo-placement` (this change): floor-plan coordinate persistence, `setLocation` tRPC, floor-plans geo-map + draggable pins + sidebar, address-aware site label.
  - No modification to `site-geo-map` (still pending in `add-floorplan-placement-ui`) or `site-management` — this layers cleanly on top of the existing site geo work.
- **Affected code** (target paths):
  - `packages/db/prisma/schema.prisma` — add `latitude Float?`, `longitude Float?` to model `FloorPlan`; new migration under `packages/db/prisma/migrations/`.
  - `packages/api/src/routers/floorPlan.ts` — extend `create`/`update` inputs; add `setLocation` mutation; ensure `list` returns coordinates.
  - `packages/shared-types/src/floor-plan.ts` (if a shared FloorPlan DTO exists) — add `latitude`/`longitude` to the floor-plan shape.
  - `apps/web/app/(app)/orgs/[orgId]/projects/[projectId]/sites/[siteId]/floor-plans/page.tsx` — restructure into sidebar + grid + docked minimap; wrap in `NaverMapsProvider`.
  - `apps/web/components/floor-plans/floor-plan-geo-map.tsx` — **NEW** minimap + draggable-pin component (reuses `NaverMap`).
  - `apps/web/components/floor-plans/floor-plan-sidebar.tsx` — **NEW** navigable placed/unplaced floor-plan list.
  - `apps/web/app/(app)/orgs/[orgId]/projects/[projectId]/sites/[siteId]/site-location-button.tsx` — show address + coordinates together.
  - Test files alongside the above (`packages/api/src/__tests__/floor-plan-set-location.test.ts`, component tests under `apps/web`).
- **Environment**: reuses the already-configured Naver keys (`NEXT_PUBLIC_NAVER_MAP_CLIENT_ID`, `NAVER_MAP_CLIENT_ID`, `NAVER_MAP_CLIENT_SECRET`). No new env vars.
- **Dependencies**: no new runtime dependencies. Naver SDK already loaded via `NaverMapsProvider`.
- **Migration**: one additive, nullable-column migration; no data backfill, no breaking change.

# Tasks: Floor-Plan Geo Placement + Address-Aware Site Label

## 1. Schema & migration

- [x] 1.1 Add `latitude Float?` and `longitude Float?` to the `FloorPlan` model in `packages/db/prisma/schema.prisma`.
- [x] 1.2 Create migration `add_floorplan_geo_location` (`pnpm --filter @controlai-web/db prisma migrate dev --name add_floorplan_geo_location`); confirm generated SQL only adds two nullable columns.
- [x] 1.3 Regenerate Prisma client and rebuild `packages/db` so dependents resolve the new fields.

## 2. tRPC router (`packages/api/src/routers/floorPlan.ts`)

- [x] 2.1 Extend `floorPlanCreateInput` and `floorPlanUpdateInput` with `latitude` (`z.number().min(-90).max(90).nullable().optional()`) and `longitude` (`z.number().min(-180).max(180).nullable().optional()`).
- [x] 2.2 Pass `latitude`/`longitude` through in `create` (and ensure `update`'s `...data` spread carries them).
- [x] 2.3 Add `setLocation` mutation: input `{ orgId, floorPlanId, latitude, longitude }` with a `superRefine` enforcing "both numbers or both null"; reuse the `findUnique({ include: { site: { include: { project: true } } } })` → `orgId` FORBIDDEN guard; persist via `floorPlan.update`.
- [x] 2.4 Confirm `list` returns the new coordinate fields (Prisma returns full rows; no change needed beyond the migration).

## 3. Shared types

- [x] 3.1 If a shared FloorPlan DTO/type exists in `packages/shared-types`, add `latitude`/`longitude` to it and rebuild; otherwise no-op.

## 4. Reusable map: draggable markers (`apps/web/components/maps/naver-map.tsx`)

- [x] 4.1 Extend `MapMarker` with optional `draggable?: boolean` and `onDragEnd?: (lat: number, lng: number) => void`.
- [x] 4.2 In the marker-create branch, set `draggable` and bind a `dragend` listener that reports `marker.getPosition().lat()/lng()`; clean it up alongside the existing click listener. Keep existing call sites unaffected (defaults off).

## 5. Floor-plan geo-map component (`apps/web/components/floor-plans/floor-plan-geo-map.tsx` — NEW)

- [x] 5.1 Build a docked minimap (bottom-left, ~`w-72 h-52`, rounded + shadow, `z-10`) using `NaverMap`, centered on the site coordinate.
- [x] 5.2 Render placed floor plans as draggable pins; on `onDragEnd` call `floorPlan.setLocation` then invalidate `floorPlan.list`.
- [x] 5.3 Expose a way to focus/pan to a given floor plan pin (controlled selection from the sidebar).
- [x] 5.4 When the site has no coordinate, render a readable hint instead of a map.

## 6. Floor-plan sidebar (`apps/web/components/floor-plans/floor-plan-sidebar.tsx` — NEW)

- [x] 6.1 List floor plans split into "placed" / "unplaced" sections (mirror `project-map-view.tsx` aside styling).
- [x] 6.2 Clicking a placed row focuses its pin; "unplaced" rows expose a "Place on map" action that calls `setLocation` with the site coordinate (default), then invalidates the list.
- [x] 6.3 Provide a "remove from map" affordance on placed rows that calls `setLocation` with null coordinates.

## 7. Floor-plans page wiring (`.../sites/[siteId]/floor-plans/page.tsx`)

- [x] 7.1 Fetch the site's `latitude`/`longitude` via an existing site query (do not add a new endpoint if one suffices).
- [x] 7.2 Wrap the map surface in `NaverMapsProvider`; compose grid + sidebar + docked minimap; keep the existing upload dialog/grid behavior.
- [x] 7.3 Wire selection state between sidebar and minimap (focus pin on row click).
- [x] 7.4 Ensure this surface stays single-site scoped and does NOT touch the project `/map` view.

## 8. Address-aware site label (`.../sites/[siteId]/site-location-button.tsx`)

- [x] 8.1 Render the `address` line plus the `lat, lng` (4-decimal) coordinate line together when both available; fall back to coordinates only when no address; keep "Set location" when unset.

## 9. Tests

- [x] 9.1 Unit: `floorPlan.setLocation` — persist, clear (null), range validation, both-or-neither rule, FORBIDDEN cross-org.
- [x] 9.2 Unit: `floorPlan.create`/`update` coordinate persistence + range validation.
- [x] 9.3 Component: floor-plan geo-map / sidebar placed-vs-unplaced mapping with Naver SDK mocked.
- [x] 9.4 Component: address+coordinate label rendering (all three states).

## 10. Verification

- [x] 10.1 `tsc --noEmit` clean on changed packages (web + api + db).
- [x] 10.2 Run the affected unit/component tests; all green.
- [ ] 10.3 Manual smoke on the running dev server: open a site's floor-plans page → see minimap centered on the site → place an unplaced floor plan → drag its pin → reload and confirm it persisted → confirm site header shows address + coordinates.

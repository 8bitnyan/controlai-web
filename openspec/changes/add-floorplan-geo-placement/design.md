## Context

The repo already ships a working Naver Maps stack on `main`:
- `components/providers/navermaps-provider.tsx` — `NaverMapsProvider` + `useNaverMaps()` exposing `status: 'loading' | 'ready' | 'error'`. SDK loaded via `next/script` with `ncpKeyId` (new NCP auth).
- `components/maps/naver-map.tsx` — `NaverMap` (props: `center`, `zoom`, `interactive`, `onMapClick`, `markers: MapMarker[]`, `className`). `MapMarker = { id, lat, lng, content?, title?, onClick? }`. Marker lifecycle is managed imperatively in a `markerRefs` Map.
- `components/sites/project-map-view.tsx` — site markers + right sidebar (placed/unplaced split). This is the **pattern to mirror** for the floor-plan sidebar, but it stays untouched.
- `components/sites/site-location-picker.tsx` — click-to-place picker with reverse geocoding via `/api/geo/reverse`.

`FloorPlan` (Prisma) today: `id, siteId, name, kind, imageUrl, imageWidth, imageHeight, realWorldUnit, realWorldScale, createdAt, updatedAt`, relations `site`, `placements`. **No geo columns.** `floorPlan.list` returns rows for a site; `floorPlan.update` spreads `...data` (so new input fields flow through after the Zod schema is extended).

The site's own `latitude`/`longitude`/`address` already exist on `Site` (table `SiteGroup`) and are surfaced to the site layout server-side (`layout.tsx` passes them to `SiteLocationButton`).

## Goals / Non-Goals

- **Goals**: per-floor-plan pin (single point), drag-to-place on a docked minimap, navigable floor-plan sidebar, address+coordinate site label. Single-site scope.
- **Non-Goals**: image georeferencing (rotation/scale/orientation), telemetry on the geo map, project-map floor-plan pins, forward geocoding, multi-site markers on this surface.

## Decisions

- **Schema**: add `latitude Float?` + `longitude Float?` to `FloorPlan` only (mirror the `Site` geo columns; reuse the same nullable, range-validated convention). Migration name `add_floorplan_geo_location`. Apply with `prisma migrate dev` locally; the deploy path uses `prisma migrate deploy` against the shared Neon DB.
- **tRPC**: add the two coordinate fields to `floorPlanCreateInput` / `floorPlanUpdateInput` as `z.number().min(-90).max(90)` (lat) and `z.number().min(-180).max(180)` (lng), `.nullable().optional()`. Add a dedicated `setLocation` mutation rather than overloading `update`, so the placement UX has a small, optimistic-friendly surface. `setLocation` reuses the existing `floorPlan.findUnique({ include: { site: { include: { project: true } } } })` → `orgId` guard pattern. Enforce "both or neither" with a Zod `superRefine`.
- **Site coordinate on the client page**: `floor-plans/page.tsx` is a client component. It already has `orgId`/`siteId`. Fetch the site's coordinate via the existing site query the rest of the app uses (e.g. `site.list` filtered by id, or add a minimal read) — pick whatever is already available rather than adding a new endpoint if one suffices. The site center is required to place/center pins.
- **NaverMap draggable markers**: extend `MapMarker` with optional `draggable?: boolean` and `onDragEnd?: (lat: number, lng: number) => void`. In the marker-create branch, set `draggable` and, when handlers exist, `marker.addListener('dragend', () => onDragEnd(marker.getPosition().lat(), marker.getPosition().lng()))`. Remove the listener in the same cleanup path as the existing click listener. This is additive and does not change existing call sites.
- **Layout**: keep the existing thumbnail grid as the main content. Add the floor-plan sidebar (mirroring `project-map-view`'s aside) and a **docked minimap** as an `absolute` panel in the bottom-left corner of the page content area (e.g. `absolute bottom-4 left-4 w-72 h-52 rounded-lg shadow-lg overflow-hidden z-10`). The minimap is collapsible is a nice-to-have, not required.
- **Optimism**: on drag end / place / clear, call `setLocation` then `utils.floorPlan.list.invalidate({ orgId, siteId })`. Optionally optimistic-update the cache for snappy pin motion; invalidation is the correctness backstop.
- **UI design pass**: this introduces a new visual surface (docked minimap + sidebar on the floor-plans page). At apply time, if `.slash/design/DESIGN.md` is absent, run an Interface-Designer pass (or follow the existing `project-map-view` visual language) before/with the Coder implementation so the minimap, pin bubbles, and sidebar rows match the app's established style.

## Risks / Trade-offs

- **Drag precision on a small minimap** → keep a reasonable default zoom (e.g. 15–16) centered on the site so buildings are distinguishable; allow zoom controls.
- **Site without coordinate** → pins have no sensible default center; show a hint ("Set the site location first") instead of a broken map. Covered by a scenario.
- **Marker API extension regressions** → `draggable`/`onDragEnd` are optional and default off; existing `ProjectMapView` and `SiteLocationPicker` call sites are unaffected. Verify with their existing tests.
- **Two unarchived changes touch `floorPlan.ts` / floor-plans page** (`add-floorplan-placement-ui` + this) → this change is additive (new columns, new mutation, new components, restructured page). Coordinate at apply time; do not regress the device-placement editor.

## Migration Plan

1. Edit `schema.prisma` (add two nullable columns to `FloorPlan`).
2. `pnpm --filter @controlai-web/db prisma migrate dev --name add_floorplan_geo_location` (generates SQL + regenerates client).
3. Rebuild `packages/db` + `packages/shared-types` so the web app sees the new client/types.
4. Extend router + add `setLocation`; extend shared types if a FloorPlan DTO exists.
5. Build the geo-map + sidebar components and restructure the page.
6. Update `site-location-button.tsx` label.
7. Tests; typecheck; manual smoke on the running dev server.

Rollback: the migration is additive and nullable — reverting the code leaves harmless unused columns; a down migration can drop them if desired.

## Open Questions

- None blocking. Default zoom level and exact minimap dimensions are implementation-tunable within the design pass.

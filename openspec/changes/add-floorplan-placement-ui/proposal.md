# Change: Add Floor Plan + Device Placement UI with Live Telemetry Modes

## Why

The data layer for floor plans is being built by `restructure-site-hierarchy` (FloorPlan + DevicePlacement Prisma models, tRPC routers, dual-FK Device, M:N placement join) — but there is **no UI surface** to actually use it. Operators cannot upload a floor plan, cannot drag devices onto it, and cannot see live sensor signals overlaid on the physical layout. This change builds that UI surface and the supporting image-upload pipeline.

Concept migrated from the sister project `sdi_oc`: per-site map / floor plan / blueprint with device-as-node placement, plus a Simple/Detailed visualization toggle (Simple = registration + on/off state at a glance; Detailed = same plus live signal sparkline streaming via the existing SSE pipeline).

## What Changes

- **New UI route** `/orgs/[orgId]/projects/[projectId]/sites/[siteId]/floor-plans` (index with thumbnail grid) and `/.../floor-plans/[floorPlanId]` (editor/viewer).
- **Image upload pipeline**: AWS S3 presigned-URL flow (tRPC `floorPlan.requestUpload` + browser PUT + `floorPlan.confirmUpload`). PNG + JPG only in MVP, 20 MB cap. PDF deferred.
- **FloorPlan editor page** built on `@xyflow/react`: the uploaded image becomes a non-interactive background pane; device placements are positioned as xyflow nodes on top. Reuses existing `DeviceNode`, `NodeSparkline`, `StatusDot`, `canvas-store`, `useSiteInbound` infrastructure.
- **Coordinate semantics**: x/y are stored as percentages of image dimensions (0–100) so layouts survive image resize and varying viewport scale. The Prisma `Float` columns are reused with this new semantic.
- **Placement editing**: sidebar list of Site devices not yet placed on this floor plan → drag onto canvas. Click to select, Delete key to remove. Global "Edit mode" toggle per floor plan (UI-only, not persisted) — when off, no node is draggable.
- **Simple mode (default)**: compact device pill — fill color = on/off, outline = registration state (solid for REGISTERED/REGISTERING, dashed for UNREGISTERED/ORPHANED). All four `DeviceRegistrationState` values are placeable.
- **Detailed mode (toggle)**: enlarged card per device — Simple pill plus the live `NodeSparkline` and latest numeric value. Mode is a per-user UI toggle persisted in `localStorage`; not stored server-side.
- **Live telemetry auto-streams** whenever the page is open (reuses `useSiteInbound`); the mode toggle only changes visibility of the sparkline overlay — it does **not** open/close the SSE subscription, keeping the wire load constant.
- **Tests**: unit coverage for the new tRPC procedures (`floorPlan.requestUpload`, `floorPlan.confirmUpload`) and the new components (placement canvas, node visuals, mode toggle). One Playwright E2E happy-path: sign in → create floor plan → upload PNG → drag two devices → flip Detailed mode → assert sparkline visible.

### Extension: Site Geo-Location + Project Naver Map

The floor plan gives each site an **image-based** interior layout. This extension adds the complementary **geographic** surface so a site can also be pinned on a real-world map:

- **Site geo-location (per-site)**: add nullable `latitude`, `longitude`, `address` columns to `Site` (table `SiteGroup`). A click-to-place **location picker** (Naver map) in the site create/edit dialog writes the coordinates back to the form; reverse geocoding autofills the address when the server secret is configured (degrades gracefully otherwise).
- **Project Naver map (project-level)**: a new route `/orgs/[orgId]/projects/[projectId]/map` renders every site of the project as a marker at its real lat/lng. Clicking a marker navigates to that site's floor-plans index. Sites without coordinates are listed in an "unplaced" side panel. Markers show site name + device count + aggregate online/offline color (MVP: no SSE streaming on the project map).
- **Naver SDK loader**: loaded via `next/script` in a `NaverMapsProvider` scoped to the map route + picker surfaces only (not global). Public id via `NEXT_PUBLIC_NAVER_MAP_CLIENT_ID`; server geocoding via `NAVER_MAP_CLIENT_ID` + `NAVER_MAP_CLIENT_SECRET`.
- **tRPC**: extend `site.create` + `site.update` (`ownerAdminProcedure`) to accept optional `latitude`/`longitude`/`address` (range-validated); `site.list` returns them. Extend `CreateSiteGroupSchema`/`UpdateSiteGroupSchema` in `packages/shared-types`.
- **Tests**: unit for `site.create`/`site.update` location persistence + range validation, project-map marker mapping + unplaced panel, location-picker coordinate emit. Naver SDK fully mocked (no network). E2E: skipped-by-default guard (needs API key + seed) + one happy-path stub.

The floor plan stays exactly as built; the two surfaces are complementary, not alternatives. Concept and component shapes are migrated from the sister project `sdi_oc` (`navermaps-provider.tsx`, `naver-map.tsx`, `project-map-view.tsx`, `naver-map-preview.tsx`).

Non-goals (out of scope for this change):
- PDF or SVG image support.
- Distance-ruler / real-world-scale calibration UI (floor-plan schema fields stay nullable).
- ProjectDashboard UI (separate change).
- Per-placement persistent lock or `isLocked` schema field.
- Public/guest viewing without auth.
- SSE / live streaming on the **project map** (live streaming stays on the floor-plan editor only).
- Forward geocoding / address search box (only reverse geocoding from a dropped pin).

## Impact

- **Affected specs**:
  - **NEW** capability `floorplan-placement-ui` (this change).
  - **NEW** capability `site-geo-map` (geo-location extension — site location persistence, Naver SDK loader, project map, location picker).
  - No modifications to `device-lifecycle` or `site-hierarchy` — this change layers cleanly on top of `restructure-site-hierarchy`'s data layer.
- **Affected code** (target paths):
  - `apps/web/app/(app)/orgs/[orgId]/projects/[projectId]/sites/[siteId]/floor-plans/page.tsx` — index page (thumbnail grid).
  - `apps/web/app/(app)/orgs/[orgId]/projects/[projectId]/sites/[siteId]/floor-plans/[floorPlanId]/page.tsx` — editor/viewer page.
  - `apps/web/components/floor-plans/floor-plan-editor.tsx` — main editor component (image background + xyflow overlay).
  - `apps/web/components/floor-plans/floor-plan-device-node.tsx` — Simple/Detailed dual-mode node.
  - `apps/web/components/floor-plans/floor-plan-uploader.tsx` — image upload widget (presigned-URL flow).
  - `apps/web/components/floor-plans/floor-plan-thumbnail.tsx` — grid card.
  - `apps/web/components/floor-plans/unplaced-devices-sidebar.tsx` — drag source.
  - `apps/web/hooks/use-floor-plan-mode.ts` — localStorage-backed Simple/Detailed toggle.
  - `packages/api/src/routers/floorPlan.ts` — add `requestUpload`, `confirmUpload` procedures.
  - `packages/api/src/lib/storage/s3.ts` — new S3 client + presigned-URL helper.
  - `packages/shared-types/src/floor-plan.ts` — new shared types (`FloorPlanViewMode`, upload request/response shapes).
  - `apps/web/__e2e__/floor-plan-placement.spec.ts` — Playwright E2E.
  - **Geo extension** (target paths):
    - `packages/db/prisma/schema.prisma` — add nullable `latitude Float?`, `longitude Float?`, `address String?` to model `Site`; new migration.
    - `packages/shared-types/src/validation.ts` — extend `CreateSiteGroupSchema` / `UpdateSiteGroupSchema` with optional range-validated location fields.
    - `packages/api/src/routers/site.ts` — persist location in `create` + `update`; ensure `list` returns it.
    - `apps/web/components/providers/navermaps-provider.tsx` — Naver SDK loader (`next/script`).
    - `apps/web/components/maps/naver-map.tsx` — reusable map + marker container.
    - `apps/web/components/sites/project-map-view.tsx` — project markers + unplaced panel.
    - `apps/web/components/sites/site-location-picker.tsx` — click-to-place picker + reverse geocode.
    - `apps/web/app/(app)/orgs/[orgId]/projects/[projectId]/map/page.tsx` — project map route.
- **Environment**: floor-plan storage requires `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_PUBLIC_BASE_URL`. Geo extension requires `NEXT_PUBLIC_NAVER_MAP_CLIENT_ID` (public, SDK), `NAVER_MAP_CLIENT_ID` + `NAVER_MAP_CLIENT_SECRET` (server, reverse geocoding). All documented in `apps/web/.env.example`.
- **Dependencies**: no new runtime deps beyond `@aws-sdk/s3-request-presigner` (sibling of `@aws-sdk/client-s3` already installed). Naver SDK is loaded via script tag (no npm dep); TypeScript types via a local `navermaps.d.ts` or `@types/navermaps`.
- **Dependency on other change**: assumes `restructure-site-hierarchy` has landed (FloorPlan, DevicePlacement models + routers present). This change does **not** duplicate that schema work.

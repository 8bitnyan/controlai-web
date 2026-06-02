# Tasks — Add Floor Plan + Device Placement UI with Live Telemetry Modes

> Source of truth: `proposal.md` § "What Changes" + Impact + `design.md` Decisions 1-8 + delta spec `specs/floorplan-placement-ui/spec.md`. Data layer (FloorPlan, DevicePlacement, dual-FK Device, `floorPlan` + `devicePlacement` tRPC routers) is **already landed** via `restructure-site-hierarchy`. This change adds ONLY the UI + image-upload surface.

## 0. Preflight verification

- [x] 0.1 Re-verify FloorPlan / FloorPlanKind / DevicePlacement models present in `packages/db/prisma/schema.prisma` and that `Device` has both `siteId` (현장 FK) and `brokerId` FK fields. Block start if missing.
- [x] 0.2 Re-verify `floorPlanRouter` and `devicePlacementRouter` are registered on `appRouter` in `packages/api/src/root.ts`. Block start if missing.
- [x] 0.3 Confirm `apps/web/hooks/use-site-inbound.ts`, `apps/web/stores/canvas-store.ts` (with `updateNodeTelemetry`), `apps/web/components/canvas/nodes/node-sparkline.tsx`, and `status-dot.tsx` exist. These are reused, not modified.
- [x] 0.4 Confirm `.slash/design/DESIGN.md` is present. Floor-plan-specific visual subdoc is NOT required (proposal `design.md` Decisions 6-8 fully specify Simple/Detailed visuals); proceed using existing palette/typography tokens.

## 1. Environment + dependencies

- [x] 1.1 Add `@aws-sdk/s3-request-presigner` (`^3`) and `@aws-sdk/client-s3` (`^3`) to `packages/api/package.json` dependencies. Run `pnpm install`.
- [x] 1.2 In `apps/web/.env.example`, append:
  ```
  # === Floor-plan image storage (S3) ===
  S3_BUCKET=
  S3_REGION=
  S3_ACCESS_KEY_ID=
  S3_SECRET_ACCESS_KEY=
  S3_PUBLIC_BASE_URL=
  ```
- [x] 1.3 Create / update `docs/storage.md` with the new env vars + S3 lifecycle rule recommendation (delete `uploads/staging/` keys older than 24 h).

## 2. Shared-types

- [x] 2.1 Create `packages/shared-types/src/floor-plan.ts` exporting `FloorPlanViewMode`, `FLOOR_PLAN_VIEW_MODES`, `FLOOR_PLAN_VIEW_MODE_DEFAULT`, Zod `FloorPlanRequestUploadInput / Response`, `FloorPlanConfirmUploadInput`, and the inferred types.
- [x] 2.2 Re-export from `packages/shared-types/src/index.ts`.

## 3. S3 storage abstraction

- [x] 3.1 Create `packages/api/src/lib/storage/s3.ts` (`getS3Client`, `presignPutObject({ objectKey, contentType, contentLength, expiresIn })`, `headObject(objectKey)`, `publicUrlFor(objectKey)`, `buildFloorPlanObjectKey({ orgId, siteId, extension })`).
- [x] 3.2 Create `packages/api/src/lib/storage/__tests__/s3.test.ts` (object-key shape, content-type allowlist, TTL clamp, env-missing error path).

## 4. tRPC `floorPlan.requestUpload` + `floorPlan.confirmUpload`

- [x] 4.1 Add 7 unit tests FIRST in `packages/api/src/routers/__tests__/floorPlan.test.ts`:
  - 4.1.1 `requestUpload` happy-path: 5 MB PNG → returns `{ uploadUrl, objectKey, expiresInSeconds: 300 }`.
  - 4.1.2 `requestUpload` rejects `contentType='application/pdf'` → `BAD_REQUEST` `"unsupported content type"`.
  - 4.1.3 `requestUpload` rejects `sizeBytes=25_000_000` → `BAD_REQUEST` `"file too large"`.
  - 4.1.4 `requestUpload` rejects non-org-member → `FORBIDDEN`.
  - 4.1.5 `confirmUpload` happy-path creates FloorPlan row.
  - 4.1.6 `confirmUpload` rejects cross-site `objectKey` → `BAD_REQUEST` `"object key site mismatch"`.
  - 4.1.7 `confirmUpload` rejects when S3 HEAD 404 → `NOT_FOUND` `"upload not found"`.
- [x] 4.2 Append `requestUpload` to `packages/api/src/routers/floorPlan.ts` (gate on `orgProcedure`, Site-scope check, validate content-type + size, call `buildFloorPlanObjectKey` + `presignPutObject`).
- [x] 4.3 Append `confirmUpload` to `packages/api/src/routers/floorPlan.ts` (gate, regex-validate `objectKey` prefix, `headObject`, create FloorPlan row with `imageUrl = publicUrlFor(objectKey)`).
- [x] 4.4 Mock S3 helper module via `vi.mock(...)` in the test file. Confirm all 7 cases green.

## 5. Mode hook + coord utils

- [x] 5.1 Add component test FIRST: `apps/web/hooks/__tests__/use-floor-plan-mode.test.ts` (default `"simple"`, persists, SSR-safe).
- [x] 5.2 Implement `apps/web/hooks/use-floor-plan-mode.ts` (`'use client'`, useEffect-guarded `window.localStorage`, key `floorplan-view-mode:<floorPlanId>`).
- [x] 5.3 Create `apps/web/lib/floor-plan/coords.ts` (`pctToPx`, `pxToPct` clamped to `[0,100]`) + `apps/web/lib/floor-plan/__tests__/coords.test.ts`.

## 6. Floor-plan uploader component

- [x] 6.1 Add component test FIRST: `apps/web/components/floor-plans/__tests__/floor-plan-uploader.test.tsx` (mock `requestUpload`, `confirmUpload`, `fetch`; assert order + error toasts).
- [x] 6.2 Implement `apps/web/components/floor-plans/floor-plan-uploader.tsx` (PNG/JPG only, 20 MB cap, dimension extraction via `URL.createObjectURL`, two-mutation flow with `fetch` PUT between, `onSuccess(floorPlan)` callback).

## 7. Unplaced-devices sidebar

- [x] 7.1 Add component test FIRST: `apps/web/components/floor-plans/__tests__/unplaced-devices-sidebar.test.tsx` (set-difference, all four registration states, dataTransfer payload `application/floor-plan-device-key`).
- [x] 7.2 Implement `apps/web/components/floor-plans/unplaced-devices-sidebar.tsx` (native HTML5 DnD).

## 8. Floor-plan device node

- [x] 8.1 Add component test FIRST: `apps/web/components/floor-plans/__tests__/floor-plan-device-node.test.tsx` (Simple: green+solid for fresh REGISTERED; gray+dashed for stale ORPHANED; Detailed: `NodeSparkline` present).
- [x] 8.2 Implement `apps/web/components/floor-plans/floor-plan-device-node.tsx` (xyflow node, `React.memo`, reads from `canvas-store`).

## 9. Floor-plan thumbnail card

- [x] 9.1 Add component test FIRST: `apps/web/components/floor-plans/__tests__/floor-plan-thumbnail.test.tsx` (name, kind, placement count, last-updated, link).
- [x] 9.2 Implement `apps/web/components/floor-plans/floor-plan-thumbnail.tsx` using `Card` primitives + `DESIGN.md` tokens.

## 10. Floor-plan editor canvas

- [x] 10.1 Add component test FIRST: `apps/web/components/floor-plans/__tests__/floor-plan-editor.test.tsx`:
  - 10.1.1 Initial render: placement `x=50, y=75` + image `2000×1000` → node at pixel `(1000, 750)`.
  - 10.1.2 Drag stop → `devicePlacement.upsert` with percent coords.
  - 10.1.3 Drop from sidebar → `upsert` new placement.
  - 10.1.4 Delete key → `devicePlacement.delete`.
  - 10.1.5 Edit-mode off → no drag, no sidebar, no writes.
  - 10.1.6 5 mode toggles → `EventSource` opened exactly once.
- [x] 10.2 Implement `apps/web/components/floor-plans/floor-plan-editor.tsx` (`<ReactFlow edges={[]} nodesConnectable={false}>`, image as `<img>` background inside ReactFlow with `pointer-events:none`, `useSiteInbound` mount-once, `nodeTypes` swap on mode change).

## 11. Pages (index + editor)

- [x] 11.1 `apps/web/app/(app)/orgs/[orgId]/projects/[projectId]/sites/[siteId]/floor-plans/page.tsx` (Next 15 async params, thumbnail grid, empty-state CTA, uploader dialog).
- [x] 11.2 `apps/web/app/(app)/orgs/[orgId]/projects/[projectId]/sites/[siteId]/floor-plans/[floorPlanId]/page.tsx` (async params, renders `<FloorPlanEditor>` inside `<Suspense>`).
- [x] 11.3 Add a sidebar/nav entry to the existing site page linking to the floor-plans index. Confirm no breakage of existing site page.

## 12. End-to-end test

- [x] 12.1 Create `apps/web/__e2e__/floor-plan-placement.spec.ts` (sign in via `org-member-invite.spec.ts` pattern → upload PNG → drag 2 devices → flip Detailed → assert sparkline SVG visible).
- [x] 12.2 Add `apps/web/__e2e__/fixtures/floor-plan-fixture.png` (~50 KB).
- [x] 12.3 Stub S3 PUT via Playwright `route.fulfill` interception OR dev-only `S3_PUBLIC_BASE_URL` pointing at local Next public dir.

## 13. Documentation

- [x] 13.1 Update `openspec/project.md` (only if it lists capabilities) to mention `floorplan-placement-ui`.
- [x] 13.2 Add `apps/web/components/floor-plans/README.md` (percentage-coord invariant + Simple/Detailed encoding + `useSiteInbound` reuse).

## 14. Validation gates

- [x] 14.1 `pnpm --filter @controlai-web/api test` clean.
- [x] 14.2 `pnpm --filter @controlai-web/web test` clean.
- [ ] 14.3 `pnpm --filter @controlai-web/web playwright test floor-plan-placement` clean locally.
- [x] 14.4 `openspec validate add-floorplan-placement-ui --strict` clean.
- [x] 14.5 Manual smoke: upload 5 MB PNG, place 3 devices, flip Detailed mode, verify sparkline streams without SSE reconnect (DevTools Network panel).

---

> **Geo-location extension** (delta spec `specs/site-geo-map/spec.md` + `design.md` Decisions 9-13). Adds per-site geo coords + a project-level Naver map, complementing the image floor plan above. Phases G1→G6 then verify.

## 15. G1 — Schema migration (sequential; everything depends on it)

- [x] 15.1 Add `latitude Float?`, `longitude Float?`, `address String?` to model `Site` in `packages/db/prisma/schema.prisma` (keep the `@@map("SiteGroup")`).
- [ ] 15.2 Create the Prisma migration (e.g. `add-site-geo-location`) and run `prisma generate`.
- [ ] 15.3 Confirm `pnpm --filter @controlai-web/db build`/typecheck passes and the generated client exposes the new fields.

## 16. G2 — Shared-types + site tRPC + tests

- [ ] 16.1 Add unit tests FIRST in `packages/api/src/routers/__tests__/site.test.ts` (or extend existing): `create` persists location; `update` persists location; `latitude=100` → `BAD_REQUEST`; `longitude=200` → `BAD_REQUEST`; non-owner/admin → `FORBIDDEN`; `list` returns the new fields.
- [x] 16.2 Extend `CreateSiteGroupSchema` + `UpdateSiteGroupSchema` in `packages/shared-types/src/validation.ts` with optional `latitude: z.number().min(-90).max(90).nullable().optional()`, `longitude: z.number().min(-180).max(180).nullable().optional()`, `address: z.string().max(512).nullable().optional()`.
- [x] 16.3 Persist the fields in `site.create` and `site.update` (`packages/api/src/routers/site.ts`); ensure `site.list` select includes them. Confirm tests from 16.1 green.

## 17. G3 — Naver foundation (provider + reusable map + env + types)

- [x] 17.1 Append to `apps/web/.env.example`:
  ```
  # === Site geo / Naver Maps ===
  NEXT_PUBLIC_NAVER_MAP_CLIENT_ID=
  NAVER_MAP_CLIENT_ID=
  NAVER_MAP_CLIENT_SECRET=
  ```
- [x] 17.2 Add Naver SDK TypeScript types: install `@types/navermaps` (dev) OR create `apps/web/types/navermaps.d.ts`.
- [x] 17.3 Implement `apps/web/components/providers/navermaps-provider.tsx` (`'use client'`, `next/script` `afterInteractive`, context exposing `status: 'loading'|'ready'|'error'`, error/disabled when `NEXT_PUBLIC_NAVER_MAP_CLIENT_ID` unset). Port from sdi_oc `navermaps-provider.tsx`.
- [x] 17.4 Implement `apps/web/components/maps/naver-map.tsx` (reusable map container + marker rendering, ready-gated). Port from sdi_oc `naver-map.tsx`.
- [x] 17.5 Update `docs/storage.md` (or a new `docs/maps.md`) documenting the three env vars + that reverse geocoding needs the server secret.

## 18. G4 — Location picker (after G2 + G3)

- [x] 18.1 Add component test FIRST: `apps/web/components/sites/__tests__/site-location-picker.test.tsx` — mock `window.naver`; click emits `{ latitude, longitude }`; second click moves the pin; reverse-geocode autofills `address` when mocked geocoder present; no error when geocoder absent.
- [x] 18.2 Implement `apps/web/components/sites/site-location-picker.tsx` (controlled: click drops/moves single pin, `onChange({latitude,longitude,address?})`, best-effort reverse geocode via server route/secret).
- [ ] 18.3 Wire the picker into the site create dialog and add a site edit affordance so coords flow through `site.create` / `site.update`.

## 19. G5 — Project map view + route + nav (after G2 + G3)

- [x] 19.1 Add component test FIRST: `apps/web/components/sites/__tests__/project-map-view.test.tsx` — sites with coords → markers at lat/lng; marker click → navigation to `/sites/<id>/floor-plans`; sites with null coords → listed in unplaced panel; marker color reflects aggregate online/offline.
- [x] 19.2 Implement `apps/web/components/sites/project-map-view.tsx` (markers + unplaced side panel + aggregate status color). Port from sdi_oc `project-map-view.tsx`.
- [x] 19.3 Implement `apps/web/app/(app)/orgs/[orgId]/projects/[projectId]/map/page.tsx` (Next 15 async params, wraps view in `NaverMapsProvider`).
- [x] 19.4 Add a project nav entry linking to the `/map` route (do NOT replace the existing project landing redirect). Confirm no breakage of existing project/site pages.

## 20. G6 — E2E + docs + validation gates (geo)

- [ ] 20.1 Create `apps/web/__e2e__/site-geo-map.spec.ts` — skipped-by-default guard (requires `NEXT_PUBLIC_NAVER_MAP_CLIENT_ID` + seed); one happy-path stub: open project map → assert markers + unplaced panel.
- [ ] 20.2 Update `apps/web/components/sites/README.md` (or floor-plans README) noting the geo surface + Naver provider seam.
- [ ] 20.3 `pnpm --filter @controlai-web/api test` clean (site location tests).
- [ ] 20.4 `pnpm --filter @controlai-web/web test` clean (picker + project-map tests).
- [ ] 20.5 `openspec validate add-floorplan-placement-ui --strict` clean.
- [x] 20.6 Manual smoke: create a site with a picked location, open the project map, click the marker → lands on that site's floor-plans.

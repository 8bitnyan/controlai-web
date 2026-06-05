# Tasks: Buildings + Plans Hierarchy

## 1. Schema & migrations (`packages/db`)

- [x] 1.1 Add `model Building` to `packages/db/prisma/schema.prisma` (fields: `id` cuid, `siteId`, `name`, `imageUrl?`, `imageWidth?`, `imageHeight?`, `latitude Float?`, `longitude Float?`, `createdAt`, `updatedAt`; relation `site Site @relation(... onDelete: Cascade)`; relation `floorPlans FloorPlan[]`; `@@index([siteId])`).
- [x] 1.2 Add back-reference `buildings Building[]` to `model Site`.
- [x] 1.3 Extend `model FloorPlan` with `buildingId String?`, `pinX Float?`, `pinY Float?`, `level Int?`, relation `building Building? @relation(fields: [buildingId], references: [id], onDelete: SetNull)`, and `@@index([buildingId])`.
- [x] 1.4 Migration `add_building` (`pnpm --filter @controlai-web/db prisma migrate dev --name add_building`); confirm SQL creates only the `Building` table.
- [x] 1.5 Migration `add_floorplan_building_link` (`... --name add_floorplan_building_link`); confirm SQL adds only the four nullable columns + index + FK on `FloorPlan`.
- [x] 1.6 Regenerate Prisma client and rebuild `packages/db` so dependents resolve `Building` + new `FloorPlan` fields.

## 2. Shared types (`packages/shared-types`)

- [x] 2.1 Create `packages/shared-types/src/building.ts`: `BuildingRequestUploadInput` (`buildingId`, `contentType`, `sizeBytes`), `BuildingRequestUploadResponse`, `BuildingConfirmUploadInput` (`buildingId`, `objectKey`, `imageWidth`, `imageHeight`), `BuildingReplaceImageInput` (`buildingId`, `objectKey`, `imageWidth`, `imageHeight`) — mirror `floor-plan.ts` shapes.
- [x] 2.2 Add `export * from './building'` to `packages/shared-types/src/index.ts`; rebuild the package.
- [x] 2.3 In `floor-plan.ts`, add optional `buildingId: z.string().min(1).optional()` and `level: z.number().int().optional()` to `FloorPlanConfirmUploadInput`.

## 3. S3 storage helper (`packages/api/src/lib/storage/s3.ts`)

- [x] 3.1 Add `buildBuildingObjectKey({ orgId, buildingId, extension })` returning `uploads/staging/orgs/{orgId}/buildings/{buildingId}/{uuid}.{ext}` (mirror `buildFloorPlanObjectKey`).

## 4. Building tRPC router (`packages/api/src/routers/building.ts` — NEW)

- [x] 4.1 `list({ orgId, siteId })` → buildings for the site (include `floorPlans`), with the site→project→org FORBIDDEN guard.
- [x] 4.2 `get({ orgId, buildingId })` → single building + floors, org-guarded.
- [x] 4.3 `create({ orgId, siteId, name })` → create building, site org-guarded.
- [x] 4.4 `update({ orgId, buildingId, name? })` → update name, building org-guarded.
- [x] 4.5 `delete({ orgId, buildingId })` → delete building (FK `SetNull` orphans floors), org-guarded.
- [x] 4.6 `setLocation({ orgId, buildingId, latitude, longitude })` with `superRefine` "both numbers or both null" + range validation; org-guarded; persist via update.
- [x] 4.7 `requestUpload` / `confirmUpload` / `replaceImage` mirroring `floorPlan` (use `buildBuildingObjectKey`, prefix `uploads/staging/orgs/{orgId}/buildings/{buildingId}/`, `headObject` + `publicUrlFor`); org-guarded.
- [x] 4.8 Register `building: buildingRouter` in `packages/api/src/root.ts`.

## 5. FloorPlan router extensions (`packages/api/src/routers/floorPlan.ts`)

- [x] 5.1 Add optional `buildingId`/`level` to `floorPlanCreateInput` and pass through in `create`; when `buildingId` set, assert the building belongs to the caller's org (FORBIDDEN otherwise).
- [x] 5.2 Accept optional `buildingId`/`level` in `confirmUpload` and persist on create.
- [x] 5.3 Add `setBuildingPin({ orgId, floorPlanId, pinX, pinY })`: `superRefine` "both numbers in [0,100] or both null"; reuse the floor→site→project org FORBIDDEN guard; persist `pinX`/`pinY`.
- [x] 5.4 Add optional `buildingId` filter to `list` input and `where` clause; confirm `list` returns `buildingId`, `pinX`, `pinY`, `level` (full-row return already covers this post-migration).

## 6. Interface-Designer: design surfaces (`.slash/design/`)

- [x] 6.1 Produce/extend `.slash/design/DESIGN.md` covering: the Plans page (Add menu, Buildings vs Plans sections, dual-pin geo map legend), the Building card, the Building detail page (image backdrop + floor pins + Add Floor + building-image upload + set-location), and how building pins vs standalone-plan pins are visually distinguished on the map. (Design decisions captured in `openspec/changes/add-building-plan-hierarchy/design.md`; UI surfaces implemented directly per proposal design.)

## 7. Web — building components (`apps/web/components/buildings/` — NEW)

- [x] 7.1 `building-card.tsx` — card for the Plans Buildings section; links to `/floor-plans/buildings/{buildingId}`.
- [x] 7.2 `building-uploader.tsx` + `replace-building-image-button.tsx` — building-image upload/replace (mirror floor-plan uploader; reuse `readImageDimensions`; call `building.*`).
- [x] 7.3 `add-plan-menu.tsx` — dropdown with "Add Building" (name dialog → `building.create`) and "Add Plan" (existing `FloorPlanUploader`, no `buildingId`).
- [x] 7.4 `building-floor-map.tsx` — building image backdrop with absolutely-positioned draggable floor pins (use `pctToPx`/`pxToPct`); drag → `floorPlan.setBuildingPin`; click → navigate to floor editor; "no image" prompt state.

## 8. Web — Plans page + Building detail page

- [x] 8.1 `sites/[siteId]/layout.tsx` — relabel tab `Floor Plans` → `Plans` (keep `/floor-plans` suffix).
- [x] 8.2 `sites/[siteId]/floor-plans/page.tsx` — title "Plans"; replace single Add button with `add-plan-menu`; render Buildings section (`building.list`) + Plans section (standalone floor plans only, `buildingId == null`).
- [x] 8.3 Extend `floor-plan-geo-map.tsx` / `floor-plan-sidebar.tsx` / `floor-plan-placement-dialog.tsx` to also render building pins (distinct color), navigate on building-pin click, and drag→`building.setLocation`; exclude floors (`buildingId != null`) from standalone pins.
- [x] 8.4 `sites/[siteId]/floor-plans/buildings/[buildingId]/page.tsx` — NEW: render `building-floor-map`, Add Floor (FloorPlanUploader with `buildingId`), building-image upload/replace, set-building-location (reuse the location dialog/picker), floor list.

## 9. Tests

- [x] 9.1 `building` router tests: create/list/get/update/delete, `setLocation` (persist/clear/range/one-null), upload prefix + `headObject` mock + FORBIDDEN; delete orphans floors (`buildingId` → null).
- [x] 9.2 `floorPlan` tests: `buildingId`/`level` pass-through on create/confirmUpload; cross-org building rejected; `setBuildingPin` (persist/clear/range/one-null/FORBIDDEN); `list` `buildingId` filter.
- [x] 9.3 Component tests: `building-floor-map` (pins render at percent, drag calls `setBuildingPin`, no-image prompt, click navigates); `add-plan-menu` (both options, create paths); `building-card` (link href, floor count, placed badge); geo map renders both pin types and excludes floors.

## 10. Verification

- [x] 10.1 `pnpm lint` + typecheck clean on all changed packages; LSP diagnostics clean on changed files.
- [x] 10.2 `pnpm test` (or the affected `--filter` packages) green; Naver SDK + S3 mocked, no network.
- [ ] 10.3 Manual smoke: add building → place on map → open building → upload building image → add floor → drag floor pin → open floor editor → add standalone plan → both pin types on map.
- [x] 10.4 `npx openspec validate add-building-plan-hierarchy --strict` passes.

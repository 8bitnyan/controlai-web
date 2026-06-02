---
name: "Add Floor Plan + Device Placement UI with Live Telemetry Modes"
overview: "Build the UI surface that consumes the FloorPlan + DevicePlacement data layer landed by restructure-site-hierarchy. Adds two tRPC procedures (floorPlan.requestUpload + floorPlan.confirmUpload) for an S3 presigned-PUT image upload pipeline, a floor-plan thumbnail index page, a @xyflow/react-based editor that overlays device nodes on the uploaded image using percentage coordinates, an unplaced-devices drag-source sidebar, and a Simple/Detailed per-user view-mode toggle (localStorage) that reuses the existing useSiteInbound SSE pipeline + canvas-store + NodeSparkline for live telemetry. Greenfield UI — no schema changes."
created: "2026-06-02T00:00:00Z"
last_updated: "2026-06-02T15:45:00Z"
isProject: false
type: "spec"
change_id: "add-floorplan-placement-ui"
plan_status: "in_progress"
trigger: "slash apply openspec/changes/add-floorplan-placement-ui/"
todos:
  - id: preflight-data-layer
    content: "Re-verify FloorPlan + DevicePlacement + Device dual-FK Prisma models and floorPlan/devicePlacement routers are present"
    status: done
  - id: preflight-runtime-deps
    content: "Re-verify useSiteInbound, canvas-store.updateNodeTelemetry, NodeSparkline, StatusDot, and DESIGN.md exist"
    status: done
  - id: env-and-deps
    content: "Add @aws-sdk/s3-request-presigner + @aws-sdk/client-s3 to packages/api and append S3_* env block to apps/web/.env.example + docs/storage.md"
    status: done
  - id: shared-types-floor-plan
    content: "Create packages/shared-types/src/floor-plan.ts with FloorPlanViewMode + upload Zod schemas; re-export from index"
    status: done
  - id: s3-storage-helper
    content: "Create packages/api/src/lib/storage/s3.ts (presignPutObject, headObject, publicUrlFor, buildFloorPlanObjectKey) with unit tests"
    status: done
  - id: trpc-upload-procedures-tests
    content: "Write requestUpload + confirmUpload unit tests in packages/api/src/routers/__tests__/floorPlan.test.ts (7 scenarios from delta spec)"
    status: done
  - id: trpc-upload-procedures-impl
    content: "Implement requestUpload + confirmUpload in packages/api/src/routers/floorPlan.ts mirroring existing create authorization"
    status: done
  - id: mode-hook
    content: "Create apps/web/hooks/use-floor-plan-mode.ts + test (localStorage-backed, SSR-safe)"
    status: done
  - id: coord-utils
    content: "Create apps/web/lib/floor-plan/coords.ts (pctToPx / pxToPct clamped to [0,100]) with tests"
    status: done
  - id: uploader-component
    content: "Create apps/web/components/floor-plans/floor-plan-uploader.tsx + test (file picker → requestUpload → fetch PUT → confirmUpload)"
    status: done
  - id: thumbnail-component
    content: "Create apps/web/components/floor-plans/floor-plan-thumbnail.tsx + test (card with name/kind/placement-count/link)"
    status: done
  - id: sidebar-component
    content: "Create apps/web/components/floor-plans/unplaced-devices-sidebar.tsx + test (set-difference between Site devices and current placements, draggable rows)"
    status: done
  - id: device-node-component
    content: "Create apps/web/components/floor-plans/floor-plan-device-node.tsx + test (Simple/Detailed modes; fill=on/off, outline=registration; reuse NodeSparkline in Detailed)"
    status: done
  - id: editor-canvas-component
    content: "Create apps/web/components/floor-plans/floor-plan-editor.tsx + test (ReactFlow image background, drag/drop/delete, edit-mode gating, useSiteInbound mount-once)"
    status: done
  - id: index-page
    content: "Create apps/web/app/(app)/orgs/[orgId]/projects/[projectId]/sites/[siteId]/floor-plans/page.tsx (thumbnail grid + uploader)"
    status: done
  - id: editor-page
    content: "Create apps/web/app/(app)/orgs/[orgId]/projects/[projectId]/sites/[siteId]/floor-plans/[floorPlanId]/page.tsx (loads FloorPlanEditor)"
    status: done
  - id: e2e-happy-path
    content: "Create apps/web/__e2e__/floor-plan-placement.spec.ts happy-path: sign in → upload PNG → drag 2 devices → flip Detailed → assert sparkline"
    status: done
  - id: docs-and-readme
    content: "Update docs/storage.md, add apps/web/components/floor-plans/README.md, optionally update openspec/project.md glossary"
    status: done
  - id: validation-gates
    content: "Run all test suites + openspec validate --strict + manual smoke; mark archive-ready"
    status: done
---

# Plan: Add Floor Plan + Device Placement UI with Live Telemetry Modes

## Background & Research

### Source of truth
- **Proposal**: `openspec/changes/add-floorplan-placement-ui/proposal.md` (48 lines). Authoritative file-path list lives in § "Impact" (L33-47).
- **Design**: `openspec/changes/add-floorplan-placement-ui/design.md` (135 lines). Decisions 1-8 fully resolve all visual + protocol questions; **no open questions**.
- **Delta spec**: `openspec/changes/add-floorplan-placement-ui/specs/floorplan-placement-ui/spec.md` (175 lines). Contains 7 requirements with 17 scenarios.

### Data-layer dependency (`restructure-site-hierarchy`) — VERIFIED PRESENT
Confirmed via explorer pass on commit `HEAD`:

- `packages/db/prisma/schema.prisma` L509-525:
  ```prisma
  model FloorPlan {
    id             String            @id @default(cuid())
    siteId         String
    name           String
    kind           FloorPlanKind     @default(PLAN)
    imageUrl       String?
    imageWidth     Int?
    imageHeight    Int?
    realWorldUnit  String            @default("PX")
    realWorldScale Float?
    createdAt      DateTime          @default(now())
    updatedAt      DateTime          @updatedAt
    site           Site              @relation(fields: [siteId], references: [id], onDelete: Cascade)
    placements     DevicePlacement[]
    @@index([siteId])
  }
  ```
- `packages/db/prisma/schema.prisma` L527-532: `enum FloorPlanKind { PLAN, SECTION, ELEVATION, OTHER }` — matches delta spec.
- `packages/db/prisma/schema.prisma` L534-550: `model DevicePlacement` with `@@unique([floorPlanId, deviceKey])` — matches spec.
- `packages/db/prisma/schema.prisma` L413-445: `Device` has both `siteId @map("siteGroupId")` (현장 FK) AND `brokerId @map("siteId")` (broker FK) — dual-FK in place.
- Migration `packages/db/prisma/migrations/20260530120000_restructure_site_hierarchy/migration.sql` creates all three tables.

### tRPC layer — VERIFIED PRESENT
- `packages/api/src/routers/floorPlan.ts` (119 lines) exports `floorPlanRouter` with `list`, `create`, `update`, `delete`. **MISSING**: `requestUpload`, `confirmUpload` (this change adds them).
- `packages/api/src/routers/devicePlacement.ts` (98 lines) exports `devicePlacementRouter` with `listByFloorPlan`, `listByDevice`, `upsert`, `delete` — reused as-is by the editor.
- Both registered on `appRouter` in `packages/api/src/root.ts` L16-17, L28-29.

### Existing `create` procedure (authorization pattern to mirror in upload procedures)
`packages/api/src/routers/floorPlan.ts` L53-80:
```ts
create: orgProcedure
  .input(floorPlanCreateInput)
  .mutation(async ({ ctx, input }) => {
    const siteRepo = ((ctx.prisma as unknown as { site?: ...; siteGroup?: ... }).site
      ?? (ctx.prisma as unknown as { siteGroup?: ... }).siteGroup);
    const floorPlanRepo = (ctx.prisma as unknown as { floorPlan: { create: Function } }).floorPlan;
    const site = await siteRepo?.findUnique({
      where: { id: input.siteId },
      include: { project: true },
    });
    if (!site || site.project.orgId !== ctx.orgId!) {
      throw new TRPCError({ code: 'FORBIDDEN' });
    }
    return floorPlanRepo.create({ data: { ...mapped } });
  }),
```
**Pattern**: `orgProcedure` validates org membership; then load Site, assert `site.project.orgId === ctx.orgId!`. Throw `FORBIDDEN` otherwise. Both `requestUpload` and `confirmUpload` must reuse this.

### `orgProcedure` middleware
`packages/api/src/trpc.ts` L47-88: reads `orgId` from input, looks up `organizationMember`, throws `FORBIDDEN` if not a member, sets `ctx.orgId`, `ctx.orgRole`, `ctx.userId`.

### Real-time infrastructure (REUSE — do NOT modify)
- `apps/web/hooks/use-site-inbound.ts` L27-62 — exposes `useSiteInbound({ orgId, siteGroupId, enabled, onMessage, onStatusChange })`. Calls `trpc.stream.siteGroupToken.useMutation()` then opens an `EventSource(${streamUrl}?token=...)`. Exponential backoff on error. Editor must mount this once on mount and pass events to `canvas-store.updateNodeTelemetry`.
- `apps/web/stores/canvas-store.ts` L93 + L386-409 — `updateNodeTelemetry(nodeId, status, msgPerSec, value?)`. Filters telemetry to a 30 s window and caps at 60 entries. Editor + node component both read from `state.nodeDevices.get(deviceKey)?.telemetry`.
- `apps/web/components/canvas/nodes/node-sparkline.tsx` L10: `export function NodeSparkline({ canvasNodeId }: { canvasNodeId: string })` — pure read from canvas-store.
- `apps/web/components/canvas/nodes/status-dot.tsx` L4-8: `<StatusDot status={NodeStatus} msgPerSec?={number} className?={string} />`.

### @xyflow/react integration reference
`apps/web/components/canvas/canvas.tsx` L4-16 shows the working import pattern:
```ts
import {
  ReactFlow, Background, Controls, MiniMap, useReactFlow,
  type Node, type Edge, type NodeTypes, type Connection, type IsValidConnection,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
```
Floor-plan editor follows Decision 3 (image as an absolutely-positioned `<img>` inside `<ReactFlow>` root with `pointer-events:none`, NOT a node).

### Test conventions (REUSE)
- **tRPC**: vitest, `node` env. Harness `makePrisma()` + `makeCaller(prisma, userId)` → `floorPlanRouter.createCaller(ctx)`. Existing fixtures in `packages/api/src/routers/__tests__/floorPlan.test.ts` L1-36. Config: `packages/api/vitest.config.ts`.
- **Components**: vitest + `@testing-library/react` + `jsdom`. Example: `apps/web/components/brokers/__tests__/brokers-client.test.tsx` L1-50. Config: `apps/web/vitest.config.ts` + `apps/web/vitest.setup.ts`.
- **E2E**: Playwright. Sign-in helper pattern from `apps/web/e2e/org-member-invite.spec.ts` L1-41 (`page.goto('/sign-in')` → fill creds → `page.waitForURL(/\/(orgs|setup)/)`). Config: `apps/web/playwright.config.ts`.

### Drag-and-drop convention
Native HTML5 DnD is the established pattern (see `apps/web/components/canvas/node-palette.tsx` L63-71: `event.dataTransfer.setData('application/reactflow-devicetypeid', deviceTypeId)`). `@dnd-kit/*` is installed but not used for canvas DnD. **Floor-plan sidebar will use native HTML5** with payload key `application/floor-plan-device-key`.

### localStorage convention
`apps/web/hooks/use-last-visited-site.ts` L1-10 — `'use client'` + `useEffect` + `window.localStorage`. No shared `useLocalStorage` hook exists; `use-floor-plan-mode.ts` follows the same shape.

### Card/grid convention
`apps/web/components/ui/card.tsx` provides `Card / CardHeader / CardTitle / CardContent`. Devices grid example: `apps/web/components/devices/devices-client.tsx` uses `<div className="grid gap-2 md:grid-cols-3">…`. Floor-plan index reuses this directly.

### Image upload — first feature in repo
No existing presigned-upload / multipart code anywhere in `packages/api/src/` or `apps/web/`. This change establishes the pattern. `@aws-sdk/client-s3` is **NOT** currently in deps (`packages/api/package.json` has `client-ec2`, `client-ecs`, `client-secrets-manager`, `client-servicediscovery`); both `@aws-sdk/client-s3` and `@aws-sdk/s3-request-presigner` need to be added.

### Design handoff
`.slash/design/DESIGN.md` exists (28 lines, palette + typography + spacing tokens) but is focused on canvas/broker pages. A floor-plan-page subdoc is **NOT** required for this change because `openspec/changes/add-floorplan-placement-ui/design.md` Decisions 6-8 fully specify the visual encoding (fill color = on/off, outline style = registration, Detailed mode = 160×80 card with sparkline). **Interface-Designer is NOT a blocker** — proceed using the existing `DESIGN.md` palette tokens.

### Coordinate semantics (Decision 1)
x/y stored as floats in `[0, 100]` representing percent of image width/height.
- Render: `nodePixelX = (placement.x / 100) * imageRenderedWidth`.
- Save: `placement.x = (nodePixelX / imageRenderedWidth) * 100`.
- Application-level invariant; schema already accepts `Float`.

### Visual encoding (Decision 6)
- Simple mode pill ≈ 48×48 px circular:
  - Fill green = on (telemetry in last 30 s), gray = off.
  - Outline solid 2 px = `REGISTERED` or `REGISTERING`, dashed 2 px = `UNREGISTERED` or `ORPHANED`.
  - `<StatusDot>` in corner for hover-detail.
- Detailed mode card ≈ 160×80 px: pill + label + latest numeric value + `<NodeSparkline canvasNodeId={deviceKey} />`.
- Mode swap via `nodeTypes` re-map — xyflow re-renders only affected nodes.

### Upload protocol (Decision 4, delta spec § Requirement 1)
1. `trpc.floorPlan.requestUpload({ siteId, contentType ∈ {image/png, image/jpeg}, sizeBytes ≤ 20 MB })` → `{ uploadUrl, objectKey: 'orgs/<orgId>/sites/<siteId>/floor-plans/<uuid>.<ext>', expiresInSeconds: 300 }`.
2. Browser `PUT uploadUrl` with file bytes + `Content-Type` header.
3. `trpc.floorPlan.confirmUpload({ siteId, name, kind, objectKey, imageWidth, imageHeight })` → server HEAD-checks S3 then creates FloorPlan row with `imageUrl = publicUrlFor(objectKey)`.

## Testing Plan

Tests-first within each component slice. Run before flipping its sibling implementation todo to `done`.

- [ ] `s3-storage-helper`: `packages/api/src/lib/storage/__tests__/s3.test.ts` — object-key shape, allowlisted content types, TTL clamp, missing-env error path (AWS SDK client mocked).
- [ ] `trpc-upload-procedures-tests`: `packages/api/src/routers/__tests__/floorPlan.test.ts` — 7 scenarios:
  1. `requestUpload` happy-path 5 MB PNG returns `{ uploadUrl, objectKey, expiresInSeconds: 300 }`.
  2. `requestUpload` rejects `contentType='application/pdf'` → `BAD_REQUEST` "unsupported content type".
  3. `requestUpload` rejects `sizeBytes=25_000_000` → `BAD_REQUEST` "file too large".
  4. `requestUpload` rejects non-org-member → `FORBIDDEN`.
  5. `confirmUpload` happy-path creates FloorPlan row.
  6. `confirmUpload` rejects cross-site `objectKey` → `BAD_REQUEST` "object key site mismatch".
  7. `confirmUpload` rejects when S3 HEAD 404 → `NOT_FOUND` "upload not found".
- [ ] `mode-hook`: `apps/web/hooks/__tests__/use-floor-plan-mode.test.ts` — default `"simple"`, persists, SSR-safe.
- [ ] `coord-utils`: `apps/web/lib/floor-plan/__tests__/coords.test.ts` — round-trip pct↔px, clamps to `[0,100]`.
- [ ] `uploader-component`: `apps/web/components/floor-plans/__tests__/floor-plan-uploader.test.tsx` — mock both mutations + `fetch`, assert order + error toasts.
- [ ] `thumbnail-component`: `apps/web/components/floor-plans/__tests__/floor-plan-thumbnail.test.tsx` — name / kind / placement-count / link.
- [ ] `sidebar-component`: `apps/web/components/floor-plans/__tests__/unplaced-devices-sidebar.test.tsx` — set-difference correctness, all four `DeviceRegistrationState` values rendered, dataTransfer payload format.
- [ ] `device-node-component`: `apps/web/components/floor-plans/__tests__/floor-plan-device-node.test.tsx` — Simple modes (fresh telem → green/solid; stale + ORPHANED → gray/dashed); Detailed mode → `NodeSparkline` present.
- [ ] `editor-canvas-component`: `apps/web/components/floor-plans/__tests__/floor-plan-editor.test.tsx` — initial pct→px placement, drag-stop upsert, drop-from-sidebar upsert, Delete-key delete, edit-mode-off blocks writes + hides sidebar, SSE opens exactly once across 5 mode toggles.
- [ ] `e2e-happy-path`: `apps/web/__e2e__/floor-plan-placement.spec.ts` — sign in → navigate → upload PNG → drag 2 devices → flip Detailed → assert sparkline SVG.

## Implementation Plan

### Phase 0 — Preflight
- [ ] `preflight-data-layer`: re-confirm FloorPlan/DevicePlacement/Device-dual-FK in `packages/db/prisma/schema.prisma`. Fail-fast block if missing.
- [ ] `preflight-runtime-deps`: re-confirm `use-site-inbound.ts`, `canvas-store.ts:updateNodeTelemetry`, `node-sparkline.tsx`, `status-dot.tsx`, `.slash/design/DESIGN.md`.

### Phase 1 — Foundations (parallelizable)
- [ ] `env-and-deps`: add `@aws-sdk/s3-request-presigner` + `@aws-sdk/client-s3` to `packages/api/package.json`. Append S3 block to `apps/web/.env.example`. Add `docs/storage.md` with lifecycle-rule note (24 h TTL on `uploads/staging/`).
- [ ] `shared-types-floor-plan`: create `packages/shared-types/src/floor-plan.ts` (FloorPlanViewMode + upload Zod schemas) + re-export from `packages/shared-types/src/index.ts`.

### Phase 2 — Backend (depends on Phase 1)
- [ ] `s3-storage-helper`: create `packages/api/src/lib/storage/s3.ts` (`getS3Client`, `presignPutObject`, `headObject`, `publicUrlFor`, `buildFloorPlanObjectKey`).
- [ ] `trpc-upload-procedures-tests`: author the 7 test cases (see Testing Plan) against the not-yet-existing procedures.
- [ ] `trpc-upload-procedures-impl`: add `requestUpload` + `confirmUpload` to `packages/api/src/routers/floorPlan.ts`, mirror existing `create` auth pattern, mock S3 module in tests, make all 7 tests green.

### Phase 3 — UI primitives (parallelizable, depends on Phase 1)
- [ ] `mode-hook`: `apps/web/hooks/use-floor-plan-mode.ts` (+ test).
- [ ] `coord-utils`: `apps/web/lib/floor-plan/coords.ts` (+ test).
- [ ] `uploader-component`: `apps/web/components/floor-plans/floor-plan-uploader.tsx` (+ test). Depends on Phase 2 (tRPC procedures must exist).
- [ ] `thumbnail-component`: `apps/web/components/floor-plans/floor-plan-thumbnail.tsx` (+ test).
- [ ] `sidebar-component`: `apps/web/components/floor-plans/unplaced-devices-sidebar.tsx` (+ test).
- [ ] `device-node-component`: `apps/web/components/floor-plans/floor-plan-device-node.tsx` (+ test).

### Phase 4 — Composition (depends on Phase 3)
- [ ] `editor-canvas-component`: `apps/web/components/floor-plans/floor-plan-editor.tsx` (+ test). Composes uploader, sidebar, device-node, mode-hook, coord-utils, `useSiteInbound`, `canvas-store`, `<ReactFlow>`.

### Phase 5 — Pages (depends on Phase 4)
- [ ] `index-page`: `apps/web/app/(app)/orgs/[orgId]/projects/[projectId]/sites/[siteId]/floor-plans/page.tsx`.
- [ ] `editor-page`: `apps/web/app/(app)/orgs/[orgId]/projects/[projectId]/sites/[siteId]/floor-plans/[floorPlanId]/page.tsx`.

### Phase 6 — E2E + docs (depends on Phase 5)
- [ ] `e2e-happy-path`: `apps/web/__e2e__/floor-plan-placement.spec.ts` + PNG fixture.
- [ ] `docs-and-readme`: `apps/web/components/floor-plans/README.md` + `docs/storage.md` revision.

### Phase 7 — Gates
- [ ] `validation-gates`: run all test suites + `openspec validate add-floorplan-placement-ui --strict` + manual smoke (5 MB PNG, 3 devices, mode flip → sparkline streaming without SSE reconnect).

## Delegation Notes

> File boundaries are EXCLUSIVE — no two batches touch the same file. Co-located tests live in `__tests__/` next to their implementation file.

### Batch 1 (parallel — Phase 0+1)
- **Coder A** (foundations): `packages/api/package.json`, `apps/web/.env.example`, `docs/storage.md`, `packages/shared-types/src/floor-plan.ts`, `packages/shared-types/src/index.ts`.

### Batch 2 (after Batch 1 — Phase 2, sequential because all touch packages/api/)
- **Coder B**: `packages/api/src/lib/storage/s3.ts` + `packages/api/src/lib/storage/__tests__/s3.test.ts` (S3 helper).
- **Coder C**: `packages/api/src/routers/floorPlan.ts` (append requestUpload+confirmUpload only — DO NOT touch list/create/update/delete) + `packages/api/src/routers/__tests__/floorPlan.test.ts` (append new test block; preserve existing tests).

### Batch 3 (parallel — Phase 3 primitives, after Batch 2)
- **Coder D**: `apps/web/hooks/use-floor-plan-mode.ts` + `apps/web/hooks/__tests__/use-floor-plan-mode.test.ts` + `apps/web/lib/floor-plan/coords.ts` + `apps/web/lib/floor-plan/__tests__/coords.test.ts`.
- **Coder E**: `apps/web/components/floor-plans/floor-plan-uploader.tsx` + `__tests__/floor-plan-uploader.test.tsx`.
- **Coder F**: `apps/web/components/floor-plans/floor-plan-thumbnail.tsx` + `__tests__/floor-plan-thumbnail.test.tsx`.
- **Coder G**: `apps/web/components/floor-plans/unplaced-devices-sidebar.tsx` + `__tests__/unplaced-devices-sidebar.test.tsx`.
- **Coder H**: `apps/web/components/floor-plans/floor-plan-device-node.tsx` + `__tests__/floor-plan-device-node.test.tsx`.

### Batch 4 (after Batch 3 — Phase 4)
- **Coder I**: `apps/web/components/floor-plans/floor-plan-editor.tsx` + `__tests__/floor-plan-editor.test.tsx`.

### Batch 5 (after Batch 4 — Phase 5)
- **Coder J**: `apps/web/app/(app)/orgs/[orgId]/projects/[projectId]/sites/[siteId]/floor-plans/page.tsx` + `.../[floorPlanId]/page.tsx`.

### Batch 6 (after Batch 5 — Phase 6)
- **Coder K**: `apps/web/__e2e__/floor-plan-placement.spec.ts` + `apps/web/__e2e__/fixtures/floor-plan-fixture.png` + `apps/web/components/floor-plans/README.md`.

### Dependencies (why this order)
- Shared-types must land before any consumer (uploader/editor/tRPC inputs).
- S3 helper must land before tRPC procedures (procedures import it).
- tRPC procedures must land before `uploader-component` test (mocked) AND before E2E (real call).
- Mode hook + coord utils are leaves — must land before editor (which imports them).
- Editor composes all primitives; pages compose editor.
- E2E is last; needs real pages + real tRPC procedures.

### Risk Areas
- **Concurrent edits to `floorPlan.ts`**: Batch 2 Coder C is the SOLE writer. If a future change wants to add more procedures, gate it sequentially after this batch.
- **Mocking S3 in tests**: use `vi.mock('../../lib/storage/s3', ...)` — do NOT hit real AWS in unit tests. E2E either stubs the S3 PUT via Playwright `route.fulfill` or points `S3_PUBLIC_BASE_URL` at the local Next public dir.
- **`useSiteInbound` SSE in tests**: spy on `EventSource` constructor; assert `new EventSource` called exactly once across all mode toggles (delta spec § Requirement 5 scenario).
- **Coordinate precision drift**: percentage round-trip must clamp to `[0,100]` — covered by `coord-utils` test.
- **Image dimensions read on client**: `URL.createObjectURL` + `new Image()` must release object URL after load (avoid memory leak).

## Done Criteria

- [ ] All `todos` in frontmatter are `status: done` and matching body checklists are `[x]`.
- [ ] All 7 tRPC unit tests pass (`pnpm --filter @controlai-web/api test`).
- [ ] All component + hook tests pass (`pnpm --filter @controlai-web/web test`).
- [ ] Playwright `floor-plan-placement.spec.ts` passes locally.
- [ ] `openspec validate add-floorplan-placement-ui --strict` returns clean.
- [ ] Manual smoke verified per `validation-gates` todo.
- [ ] OpenSpec `tasks.md` checklist (authored separately by mad-agent) fully `[x]`-marked.

## Appendix A — `tasks.md` content for mad-agent to write

**Note to caller (mad-agent):** The implementation planner is permission-gated out of writing under `openspec/`. The decomposition below is ready to be saved verbatim to `openspec/changes/add-floorplan-placement-ui/tasks.md`. After it is written, run `openspec validate add-floorplan-placement-ui --strict` to confirm the change validates cleanly.

```markdown
# Tasks — Add Floor Plan + Device Placement UI with Live Telemetry Modes

> Source of truth: `proposal.md` § "What Changes" + Impact + `design.md` Decisions 1-8 + delta spec `specs/floorplan-placement-ui/spec.md`. Data layer (FloorPlan, DevicePlacement, dual-FK Device, `floorPlan` + `devicePlacement` tRPC routers) is **already landed** via `restructure-site-hierarchy`. This change adds ONLY the UI + image-upload surface.

## 0. Preflight verification

- [ ] 0.1 Re-verify FloorPlan / FloorPlanKind / DevicePlacement models present in `packages/db/prisma/schema.prisma` and that `Device` has both `siteId` (현장 FK) and `brokerId` FK fields. Block start if missing.
- [ ] 0.2 Re-verify `floorPlanRouter` and `devicePlacementRouter` are registered on `appRouter` in `packages/api/src/root.ts`. Block start if missing.
- [ ] 0.3 Confirm `apps/web/hooks/use-site-inbound.ts`, `apps/web/stores/canvas-store.ts` (with `updateNodeTelemetry`), `apps/web/components/canvas/nodes/node-sparkline.tsx`, and `status-dot.tsx` exist. These are reused, not modified.
- [ ] 0.4 Confirm `.slash/design/DESIGN.md` is present. Floor-plan-specific visual subdoc is NOT required (proposal `design.md` Decisions 6-8 fully specify Simple/Detailed visuals); proceed using existing palette/typography tokens.

## 1. Environment + dependencies

- [ ] 1.1 Add `@aws-sdk/s3-request-presigner` (`^3`) and `@aws-sdk/client-s3` (`^3`) to `packages/api/package.json` dependencies. Run `pnpm install`.
- [ ] 1.2 In `apps/web/.env.example`, append:
  ```
  # === Floor-plan image storage (S3) ===
  S3_BUCKET=
  S3_REGION=
  S3_ACCESS_KEY_ID=
  S3_SECRET_ACCESS_KEY=
  S3_PUBLIC_BASE_URL=
  ```
- [ ] 1.3 Create / update `docs/storage.md` with the new env vars + S3 lifecycle rule recommendation (delete `uploads/staging/` keys older than 24 h).

## 2. Shared-types

- [ ] 2.1 Create `packages/shared-types/src/floor-plan.ts` exporting `FloorPlanViewMode`, `FLOOR_PLAN_VIEW_MODES`, `FLOOR_PLAN_VIEW_MODE_DEFAULT`, Zod `FloorPlanRequestUploadInput / Response`, `FloorPlanConfirmUploadInput`, and the inferred types.
- [ ] 2.2 Re-export from `packages/shared-types/src/index.ts`.

## 3. S3 storage abstraction

- [ ] 3.1 Create `packages/api/src/lib/storage/s3.ts` (`getS3Client`, `presignPutObject({ objectKey, contentType, contentLength, expiresIn })`, `headObject(objectKey)`, `publicUrlFor(objectKey)`, `buildFloorPlanObjectKey({ orgId, siteId, extension })`).
- [ ] 3.2 Create `packages/api/src/lib/storage/__tests__/s3.test.ts` (object-key shape, content-type allowlist, TTL clamp, env-missing error path).

## 4. tRPC `floorPlan.requestUpload` + `floorPlan.confirmUpload`

- [ ] 4.1 Add 7 unit tests FIRST in `packages/api/src/routers/__tests__/floorPlan.test.ts`:
  - 4.1.1 `requestUpload` happy-path: 5 MB PNG → returns `{ uploadUrl, objectKey, expiresInSeconds: 300 }`.
  - 4.1.2 `requestUpload` rejects `contentType='application/pdf'` → `BAD_REQUEST` `"unsupported content type"`.
  - 4.1.3 `requestUpload` rejects `sizeBytes=25_000_000` → `BAD_REQUEST` `"file too large"`.
  - 4.1.4 `requestUpload` rejects non-org-member → `FORBIDDEN`.
  - 4.1.5 `confirmUpload` happy-path creates FloorPlan row.
  - 4.1.6 `confirmUpload` rejects cross-site `objectKey` → `BAD_REQUEST` `"object key site mismatch"`.
  - 4.1.7 `confirmUpload` rejects when S3 HEAD 404 → `NOT_FOUND` `"upload not found"`.
- [ ] 4.2 Append `requestUpload` to `packages/api/src/routers/floorPlan.ts` (gate on `orgProcedure`, Site-scope check, validate content-type + size, call `buildFloorPlanObjectKey` + `presignPutObject`).
- [ ] 4.3 Append `confirmUpload` to `packages/api/src/routers/floorPlan.ts` (gate, regex-validate `objectKey` prefix, `headObject`, create FloorPlan row with `imageUrl = publicUrlFor(objectKey)`).
- [ ] 4.4 Mock S3 helper module via `vi.mock(...)` in the test file. Confirm all 7 cases green.

## 5. Mode hook + coord utils

- [ ] 5.1 Add component test FIRST: `apps/web/hooks/__tests__/use-floor-plan-mode.test.ts` (default `"simple"`, persists, SSR-safe).
- [ ] 5.2 Implement `apps/web/hooks/use-floor-plan-mode.ts` (`'use client'`, useEffect-guarded `window.localStorage`, key `floorplan-view-mode:<floorPlanId>`).
- [ ] 5.3 Create `apps/web/lib/floor-plan/coords.ts` (`pctToPx`, `pxToPct` clamped to `[0,100]`) + `apps/web/lib/floor-plan/__tests__/coords.test.ts`.

## 6. Floor-plan uploader component

- [ ] 6.1 Add component test FIRST: `apps/web/components/floor-plans/__tests__/floor-plan-uploader.test.tsx` (mock `requestUpload`, `confirmUpload`, `fetch`; assert order + error toasts).
- [ ] 6.2 Implement `apps/web/components/floor-plans/floor-plan-uploader.tsx` (PNG/JPG only, 20 MB cap, dimension extraction via `URL.createObjectURL`, two-mutation flow with `fetch` PUT between, `onSuccess(floorPlan)` callback).

## 7. Unplaced-devices sidebar

- [ ] 7.1 Add component test FIRST: `apps/web/components/floor-plans/__tests__/unplaced-devices-sidebar.test.tsx` (set-difference, all four registration states, dataTransfer payload `application/floor-plan-device-key`).
- [ ] 7.2 Implement `apps/web/components/floor-plans/unplaced-devices-sidebar.tsx` (native HTML5 DnD).

## 8. Floor-plan device node

- [ ] 8.1 Add component test FIRST: `apps/web/components/floor-plans/__tests__/floor-plan-device-node.test.tsx` (Simple: green+solid for fresh REGISTERED; gray+dashed for stale ORPHANED; Detailed: `NodeSparkline` present).
- [ ] 8.2 Implement `apps/web/components/floor-plans/floor-plan-device-node.tsx` (xyflow node, `React.memo`, reads from `canvas-store`).

## 9. Floor-plan thumbnail card

- [ ] 9.1 Add component test FIRST: `apps/web/components/floor-plans/__tests__/floor-plan-thumbnail.test.tsx` (name, kind, placement count, last-updated, link).
- [ ] 9.2 Implement `apps/web/components/floor-plans/floor-plan-thumbnail.tsx` using `Card` primitives + `DESIGN.md` tokens.

## 10. Floor-plan editor canvas

- [ ] 10.1 Add component test FIRST: `apps/web/components/floor-plans/__tests__/floor-plan-editor.test.tsx`:
  - 10.1.1 Initial render: placement `x=50, y=75` + image `2000×1000` → node at pixel `(1000, 750)`.
  - 10.1.2 Drag stop → `devicePlacement.upsert` with percent coords.
  - 10.1.3 Drop from sidebar → `upsert` new placement.
  - 10.1.4 Delete key → `devicePlacement.delete`.
  - 10.1.5 Edit-mode off → no drag, no sidebar, no writes.
  - 10.1.6 5 mode toggles → `EventSource` opened exactly once.
- [ ] 10.2 Implement `apps/web/components/floor-plans/floor-plan-editor.tsx` (`<ReactFlow edges={[]} nodesConnectable={false}>`, image as `<img>` background inside ReactFlow with `pointer-events:none`, `useSiteInbound` mount-once, `nodeTypes` swap on mode change).

## 11. Pages (index + editor)

- [ ] 11.1 `apps/web/app/(app)/orgs/[orgId]/projects/[projectId]/sites/[siteId]/floor-plans/page.tsx` (Next 15 async params, thumbnail grid, empty-state CTA, uploader dialog).
- [ ] 11.2 `apps/web/app/(app)/orgs/[orgId]/projects/[projectId]/sites/[siteId]/floor-plans/[floorPlanId]/page.tsx` (async params, renders `<FloorPlanEditor>` inside `<Suspense>`).
- [ ] 11.3 Add a sidebar/nav entry to the existing site page linking to the floor-plans index. Confirm no breakage of existing site page.

## 12. End-to-end test

- [ ] 12.1 Create `apps/web/__e2e__/floor-plan-placement.spec.ts` (sign in via `org-member-invite.spec.ts` pattern → upload PNG → drag 2 devices → flip Detailed → assert sparkline SVG visible).
- [ ] 12.2 Add `apps/web/__e2e__/fixtures/floor-plan-fixture.png` (~50 KB).
- [ ] 12.3 Stub S3 PUT via Playwright `route.fulfill` interception OR dev-only `S3_PUBLIC_BASE_URL` pointing at local Next public dir.

## 13. Documentation

- [ ] 13.1 Update `openspec/project.md` (only if it lists capabilities) to mention `floorplan-placement-ui`.
- [ ] 13.2 Add `apps/web/components/floor-plans/README.md` (percentage-coord invariant + Simple/Detailed encoding + `useSiteInbound` reuse).

## 14. Validation gates

- [ ] 14.1 `pnpm --filter @controlai-web/api test` clean.
- [ ] 14.2 `pnpm --filter @controlai-web/web test` clean.
- [ ] 14.3 `pnpm --filter @controlai-web/web playwright test floor-plan-placement` clean locally.
- [ ] 14.4 `openspec validate add-floorplan-placement-ui --strict` clean.
- [ ] 14.5 Manual smoke: upload 5 MB PNG, place 3 devices, flip Detailed mode, verify sparkline streams without SSE reconnect (DevTools Network panel).
```

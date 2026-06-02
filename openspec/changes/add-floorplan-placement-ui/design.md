# Design: Floor Plan + Device Placement UI

## Context

- **Data layer**: complete after `restructure-site-hierarchy` lands — `FloorPlan` (`siteId, name, kind, imageUrl, imageWidth, imageHeight, realWorldUnit, realWorldScale`), `DevicePlacement` (`floorPlanId, deviceKey, x, y, rotation, layer, notes`, unique on `(floorPlanId, deviceKey)`), and tRPC routers `floorPlan` + `devicePlacement` (`packages/api/src/routers/floorPlan.ts`, `packages/api/src/routers/devicePlacement.ts`) are implemented.
- **Real-time telemetry**: complete — `useSiteInbound` hook (`apps/web/hooks/use-site-inbound.ts`) opens an EventSource against `/sitegroups/:id/inbound`, parses `SiteGroupInboundEvent`, and feeds the Zustand `canvas-store` via `updateNodeTelemetry`. `NodeSparkline` (`apps/web/components/canvas/nodes/node-sparkline.tsx`) renders the resulting `SignalValue[]` as a small SVG line.
- **Source inspiration**: `/Users/8bitnyan/Documents/ThinkTank/sdi_oc/apps/web/src/components/sites/site-map-view.tsx` + `device-placement.tsx` (pixel-coord drag-drop) — we deliberately upgrade to percentage coordinates and reuse `@xyflow/react` for pan/zoom rather than hand-rolling CSS-absolute positioning.
- **Research outputs** under `.slash/workspace/research/`:
  - `floorplan-image-storage-options.md` — recommends Cloudflare R2; user chose AWS S3 (same S3 API).
  - `inline-live-sparkline-libraries.md` — confirms existing `NodeSparkline` is sufficient; flags throttle + memoization as P0.
  - `floorplan-device-placement-ux-patterns.md` — recommends percentage coords, @xyflow reuse, zoom-dependent detail, layer-based overlap, intentional overlapping.
- **Stakeholders**: operators (run sites, place devices, monitor live signals), project managers (own multi-site projects), admins (org-wide config). Guests/unauth: not in scope.

## Goals / Non-Goals

- **Goals**
  - Operators can upload a PNG/JPG floor plan, place all kinds of devices on it (registered or not), and watch live signals stream into the layout.
  - The page reuses 100 % of existing telemetry plumbing (SSE → store → sparkline) so wire/CPU load doesn't increase from this feature.
  - Layouts must survive image dimension changes (responsive viewport, future re-upload of same plan at different resolution).
  - One device can appear on multiple floor plans (plan + section/elevation) — handled at data layer; UI just respects the unique-per-(plan,device) constraint.
- **Non-Goals**
  - PDF, SVG, or multi-page image formats.
  - Real-world-distance ruler / scale calibration UI.
  - Persistent per-placement lock state.
  - Anonymous/guest viewing.
  - Project-level (cross-site) dashboard UI.
  - Auto-arrange / auto-snap / collision avoidance.

## Decisions

### Decision 1: Percentage-based coordinates (0–100), not pixels

x/y are stored as floats in `[0, 100]` representing percent of image width/height. On render: `nodePixelX = (placement.x / 100) * imageRenderedWidth`. On save (drag end): `placement.x = (nodePixelX / imageRenderedWidth) * 100`.

**Why**: image-absolute pixels couple layouts to one resolution; if the operator re-uploads the same plan at higher res, or the viewport scales, pixel layouts drift. Percentages survive both. sdi_oc used pixels and inherited this constraint.

**Schema impact**: none. Existing `Float` columns accept any range. Application-level invariant; we add a `floorplan-placement-ui` requirement that x/y MUST be in `[0, 100]`.

**Alternatives considered**:
- Pixel coords (sdi_oc approach): simpler math, but worse for responsive/multi-resolution. Rejected.
- Normalized `[0, 1]`: equivalent to percentage but slightly less human-readable in DB inspection. Rejected for tooling ergonomics.

### Decision 2: Reuse `@xyflow/react` rather than hand-roll a placement canvas

The floor-plan editor renders an `<img>` (or `next/image`) as a fixed-position background inside the xyflow viewport. Device placements become xyflow nodes positioned via `position: { x: pxFromPct, y: pyFromPct }`. We disable edges entirely (`edges={[]}` and `nodesConnectable={false}`).

**Why**: `@xyflow/react` already handles pan, zoom, multi-select, delete-key, drag-drop, and node memoization. The existing `canvas-store` and `device-node` patterns transfer almost 1:1. Hand-rolling CSS absolute positioning would re-implement all of this poorly.

**Alternatives considered**:
- Konva or Fabric canvas: more powerful raster manipulation, but introduces a second canvas paradigm; team already invested in xyflow.
- Plain CSS absolute positioning (sdi_oc): no pan/zoom story, harder selection/multi-select. Rejected.

### Decision 3: Image background via plain `next/image` inside xyflow's `<ReactFlow>` root

Wrap the image in a `position: absolute; inset: 0; pointer-events: none; z-index: 0` div placed inside `<ReactFlow>` as a sibling of the nodes layer (xyflow's `Background` slot). Nodes render at `z-index >= 1`. Image is NOT a xyflow node — keeps node count small and avoids treating the background as draggable.

**Why**: simpler than custom background components; uses Next's image optimization; pan/zoom transforms apply to the parent container so image and nodes scale in lockstep.

**Alternatives considered**:
- Custom xyflow Background pattern with image: works but more code.
- HTML `<img>` outside ReactFlow + manual transform sync: fragile, breaks pan/zoom. Rejected.

### Decision 4: AWS S3 presigned-URL upload flow

Two-step client flow:
1. Browser → `trpc.floorPlan.requestUpload({ siteId, contentType, sizeBytes })` → returns `{ uploadUrl, objectKey, expiresInSeconds }` (presigned PUT URL, 5 min TTL).
2. Browser issues `fetch(uploadUrl, { method: 'PUT', body: file, headers: { 'Content-Type': contentType } })`.
3. Browser → `trpc.floorPlan.confirmUpload({ siteId, name, kind, objectKey, imageWidth, imageHeight })` → server validates that the object exists in S3 (HEAD), computes `imageUrl` (public URL or signed read URL depending on bucket ACL), and creates the `FloorPlan` row.

**Validation gates**:
- `contentType` must be `image/png` or `image/jpeg`.
- `sizeBytes` ≤ 20 MB.
- `objectKey` must be inside the per-org prefix `orgs/<orgId>/sites/<siteId>/floor-plans/<uuid>.<ext>`; server-side regex check on confirmUpload.
- ConfirmUpload requires authenticated org member with write access to the Site (reuses existing `orgProcedure` + Site-scope check used by `floorPlan.create`).

**Why**: presigned URLs keep large file bytes off the Next.js server; S3 already in dep tree via `@aws-sdk/client-s3`; we only add `@aws-sdk/s3-request-presigner`.

**Alternatives considered**:
- Vercel Blob: tighter Next DX but vendor lock-in and unproven multi-region story.
- Cloudflare R2: research-recommended (free egress), but user chose S3 — same code, different env.
- Direct multipart through Next.js route: easier for tiny files, blows up at 20 MB scale and on serverless time limits. Rejected.

### Decision 5: Mode toggle is per-user `localStorage`, not DB-persisted

Key: `floorplan-view-mode:<floorPlanId>` → `"simple" | "detailed"`. Default = `"simple"`. Each operator picks the mode that suits their workflow without affecting others.

**Why**: small UI state, no value in syncing across users or devices; avoids a Prisma migration; avoids server round-trip on toggle.

**Alternatives considered**:
- DB-persisted on `FloorPlan` (shared across all viewers): forces one mode for everyone — wrong for a viewing preference. Rejected.
- Per-placement mode: meaningless UX. Rejected.

### Decision 6: Simple-mode visual encoding — fill color + outline style

- **Fill color** (on/off — latest telemetry inside last 30 s):
  - Green = online (telemetry seen in window).
  - Gray = offline (no telemetry).
- **Outline style** (registration):
  - Solid 2 px = `REGISTERED` or `REGISTERING`.
  - Dashed 2 px = `UNREGISTERED` or `ORPHANED`.
- **Status dot** in the corner (existing `StatusDot` component) for fine-grained registration state when hovered.

**Why**: encodes two orthogonal axes (live vs static) in two orthogonal channels (color vs stroke). One-glance readable. Mirrors industrial-SCADA convention from the UX research.

### Decision 7: Detailed-mode node is a structurally larger card

Simple node ≈ 48×48 px circular pill. Detailed node ≈ 160×80 px rounded rectangle with: icon, label, status dot, current numeric value (latest reading), and `<NodeSparkline>` (existing component, ~24 px tall trace). Mode toggle swaps the node component class via `nodeTypes` map; xyflow re-renders affected nodes.

**Why**: sparkline needs horizontal space; mixing it into a 48 px circle is unreadable. Discrete size class is a clearer mental model than gradual scaling.

**Performance**: at most ~50 devices on a typical floor plan; xyflow's node memoization plus `React.memo` on the node component handles re-render cost. SSE updates batched via a 100 ms throttle on the store side (P0 fix from sparkline research).

### Decision 8: Live telemetry auto-streams regardless of mode

`useSiteInbound` opens on page mount, closes on unmount. Mode toggle only flips a visibility flag inside each node. SSE traffic is constant per page-open; mode is purely a render-time decision.

**Why**: re-subscribing on each mode flip would cause an SSE reconnect (slow, churns server resources) for zero benefit — the readings are already needed for the on/off color computation in Simple mode.

### Decision 9: Geo columns are nullable on `Site` (table `SiteGroup`)

Add `latitude Float?`, `longitude Float?`, `address String?` to the Prisma `Site` model (mapped to `SiteGroup`). A new migration adds the columns; `prisma generate` refreshes the client.

**Why**: nullable → no backfill, existing sites unaffected, and the geo surface is genuinely optional (a site may have a floor plan but no real-world pin yet). Floats in decimal degrees match the Naver SDK's `LatLng` and the geocoder output.

**Validation**: application-level range invariant — `latitude ∈ [-90, 90]`, `longitude ∈ [-180, 180]` — enforced in the Zod schemas, not the DB.

**Alternatives considered**:
- Single `location Json` blob (sdi_oc's `Site.location`): less queryable, no column-level typing. Rejected in favor of explicit columns.
- Required columns with backfill: forces fake coordinates onto existing sites. Rejected.

### Decision 10: Naver SDK loaded via `next/script` in a scoped provider

`NaverMapsProvider` injects the SDK with `next/script` (`strategy="afterInteractive"`) using `NEXT_PUBLIC_NAVER_MAP_CLIENT_ID`, and exposes `{ status: 'loading' | 'ready' | 'error' }` via context. It wraps **only** the project-map route and the location-picker surfaces — not the root layout.

**Why**: the Naver SDK is a heavy third-party script; loading it globally would tax every page for a feature used on two surfaces. Scoping keeps the rest of the app lean. A ready-state gate prevents children from touching `window.naver` before it exists.

**Alternatives considered**:
- Global `<Script>` in root layout (sdi_oc): simplest but loads on every navigation. Rejected.
- Dynamic `import()` of an npm wrapper: Naver has no first-party npm SDK; the official path is the script tag. Rejected.

### Decision 11: Project map is its own route, not the project landing redirect

New route `app/(app)/orgs/[orgId]/projects/[projectId]/map/page.tsx` + a project nav entry. The existing project page auto-redirects to a site, so the map needs a dedicated route rather than replacing that redirect.

**Why**: preserves current navigation muscle memory (project → first site) while adding the map as an explicit, linkable destination. Markers navigate to `/sites/<id>/floor-plans`; unplaced sites (null coords) render in a side panel.

**Marker status**: each marker shows site name + device count + aggregate online/offline color computed from the already-loaded site/device data — **no SSE on the project map** (matches sdi_oc; streaming stays on the floor-plan editor to keep the map cheap and avoid N parallel EventSources).

**Alternatives considered**:
- Replace the project landing redirect with the map: changes existing UX and hides the fast path to a site. Rejected (Open Question A default).
- Live SSE per marker: N reconnects, high churn, negligible value at the project zoom level. Rejected.

### Decision 12: Location picker writes coords to the form; reverse geocode is best-effort

`site-location-picker.tsx` renders a Naver map; a click drops/moves a single pin and calls `onChange({ latitude, longitude, address? })` into the create/edit form state. Reverse geocoding (point → address) uses the Naver geocoder submodule via the server secret; if `NAVER_MAP_CLIENT_SECRET` is unset, the address field is simply left for manual entry.

**Why**: coordinates are the source of truth and must work without any secret; address is a convenience that should never block placement. Keeping the picker a controlled component (writes to form, doesn't persist directly) means create and edit reuse the same component and the existing `site.create`/`site.update` mutations do the persistence.

**Alternatives considered**:
- Persist directly from the picker: splits the write path from the normal form submit, risks half-saved sites. Rejected.
- Require reverse geocoding: couples a core flow to an optional secret. Rejected (Open Question B default = include but degrade).

### Decision 13: Naver SDK fully mocked in unit tests; E2E skipped-by-default

Unit tests mock `window.naver` (and the geocoder) so no network or API key is needed: `site.update` location persistence + range validation, project-map marker mapping + unplaced partition, location-picker coordinate emit. The Playwright E2E that exercises a real map is guarded (needs API key + seed) and ships as one happy-path stub.

**Why**: keeps CI hermetic and key-free while still covering the mapping/persistence logic that actually carries product risk.

## Risks / Trade-offs

- **Risk: image dimension drift on re-upload** → mitigated by storing `imageWidth`/`imageHeight` from `confirmUpload` and using percentages so re-upload at different resolution preserves layout.
- **Risk: large floor plan with 100+ devices causes sparkline render storm** → mitigated by 100 ms throttle in `canvas-store.updateNodeTelemetry` plus `React.memo` on `FloorPlanDeviceNode`. Detailed mode capped at ~20 visible sparklines via xyflow's built-in node culling outside viewport.
- **Risk: S3 presigned URL leaked from browser** → mitigated by 5 min TTL + per-org-prefix key constraint + content-type binding in presigned URL signature.
- **Risk: orphaned S3 objects (upload but never confirm)** → mitigated by S3 lifecycle rule deleting `uploads/staging/` keys older than 24 h; documented in `docs/storage.md`.
- **Risk: depends on unmerged `restructure-site-hierarchy`** → mitigated by gating this change's implementation start on that change's archival; tasks.md call this out as task 0.

## Migration Plan

The floor-plan surface required no migration. The **geo extension** adds **one** Prisma migration: three nullable columns (`latitude`, `longitude`, `address`) on `Site` (table `SiteGroup`). Nullable → no backfill, instant on an empty/small table, fully reversible (drop columns). `prisma generate` regenerates the client after the migration.

If a future change adopts a different storage backend, the `packages/api/src/lib/storage/` module is the single seam to swap (S3 → R2 → GCS). If the map provider changes, `navermaps-provider.tsx` + `naver-map.tsx` are the single seam.

## Open Questions

Resolved at approval (defaults accepted):
- **A. Project map home** → dedicated `/map` route + nav tab (NOT replacing the project landing redirect). See Decision 11.
- **B. Reverse geocoding** → included, but degrades gracefully when `NAVER_MAP_CLIENT_SECRET` is absent. See Decision 12.
- **C. Marker live status color** → include aggregate online/offline color per site (no SSE). See Decision 11.

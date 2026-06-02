# Floor-Plan Components

This directory contains all client-side components for the Floor-Plan Placement feature.

---

## Component Overview

| File | Purpose |
|---|---|
| `floor-plan-thumbnail.tsx` | Grid card for the index page; links to the editor |
| `floor-plan-uploader.tsx` | Three-step upload dialog (requestUpload → S3 PUT → confirmUpload) |
| `floor-plan-editor.tsx` | ReactFlow canvas that composes all primitives below |
| `floor-plan-device-node.tsx` | ReactFlow custom node (Simple + Detailed views) |
| `unplaced-devices-sidebar.tsx` | Drag source sidebar listing devices not yet placed |

---

## Coordinate Invariant

All device positions are stored and transmitted as **percentages of the image dimensions**:

```
x ∈ [0, 100]   — fraction of imageWidth
y ∈ [0, 100]   — fraction of imageHeight
```

Conversion helpers live in `apps/web/lib/floor-plan/coords.ts`:

```ts
pctToPx(pct, dimensionPx)  // render: % → pixel  (for ReactFlow position)
pxToPct(px, dimensionPx)   // persist: pixel → %  (on drag-stop / drop)
```

This means the layout is **resolution-independent**: placing a device at `(50, 50)` always lands it at the visual centre of the floor-plan image regardless of the container size.

---

## Simple vs Detailed Visual Encoding

The editor supports two view modes controlled by `useFloorPlanMode(floorPlanId)`.

### Simple mode (default)

Each device is rendered as a **48 × 48 pill** (`rounded-full`):

| Condition | Fill colour |
|---|---|
| Latest telemetry within 30 s | `bg-green-500` (fresh) |
| No telemetry or older than 30 s | `bg-gray-400` (stale) |

Border style encodes registration state:

| Registration state | Border |
|---|---|
| `REGISTERED` / `REGISTERING` | solid `border-2` |
| `UNREGISTERED` / `ORPHANED` | `border-dashed border-2` |

### Detailed mode

Each device is rendered as a **160 × ≥80 card** (`rounded-lg`). It embeds:

- The Simple-mode pill (same colour/border rules)
- Device name label
- Latest numeric telemetry value (if present)
- `<NodeSparkline>` (the sliding-window sparkline from the canvas store)

---

## Mode Persistence

The selected view mode is stored in `localStorage` under the key:

```
floorplan-view-mode:<floorPlanId>
```

Valid values: `simple` | `detailed` (from `FLOOR_PLAN_VIEW_MODES`). Invalid or missing values fall back to `FLOOR_PLAN_VIEW_MODE_DEFAULT` (`'simple'`). All `localStorage` access is wrapped in `try/catch` to survive quota or private-browsing restrictions. The hook is SSR-safe: it initialises to the default during render and hydrates from `localStorage` after mount via `useEffect`.

---

## Live Telemetry Architecture

The editor connects to the **site SSE stream** via `useSiteInbound` exactly **once** per editor mount, regardless of mode changes:

```
FloorPlanEditor (mount)
  └── useSiteInbound(siteId)  ← single SSE connection, never torn down on mode toggle
```

Mode switching only changes the `data.viewMode` field on existing ReactFlow nodes via a `useEffect([mode])` loop — it does **not** remount, disconnect, or reconnect the SSE stream.

Telemetry data flows through `useCanvasStore` (the shared canvas Zustand store). `FloorPlanDeviceNodeData` reads from the store selector `s.nodeDevices.get(deviceKey)?.telemetry`. A device is considered **fresh** if its latest telemetry timestamp is within the last 30 000 ms, matching the `updateNodeTelemetry` sliding-window definition.

---

## Upload Flow

```
[FloorPlanUploader]
  1. trpc.floorPlan.requestUpload  →  { uploadUrl, objectKey, expiresInSeconds }
  2. fetch(uploadUrl, PUT, file)   →  S3 (presigned, stubbed in E2E)
  3. readImageDimensions(file)     →  { imageWidth, imageHeight } (via HTMLImageElement)
  4. trpc.floorPlan.confirmUpload  →  FloorPlan row (imageUrl = publicUrlFor(objectKey))
```

Client-side guards (before any network call):
- Only `image/png` and `image/jpeg` accepted (rejected with a destructive toast)
- Max file size: 20 MB (rejected with a destructive toast)

---

## E2E Testing

The Playwright spec at `apps/web/e2e/floor-plan-placement.spec.ts` covers the happy path end-to-end. It stubs the S3 presigned PUT via `page.route()` so no real AWS credentials are required. Set `E2E_FLOOR_PLAN_SITE_URL` to a seeded site URL to run against a live dev server, or let the spec auto-derive it from the post-login redirect.

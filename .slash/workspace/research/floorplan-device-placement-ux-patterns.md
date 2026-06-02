# Research: Floorplan / Blueprint Device Placement UX Patterns

**Date:** 2026-06-01
**Context:** controlai-web — manufacturing IoT platform with existing React Flow (xyflow) graph canvas. This research informs a new floorplan mode where devices are placed as draggable nodes *on top of* a user-uploaded floor plan / blueprint image.

---

## Executive Summary

The project already uses `@xyflow/react` (v12) for a pipeline/architecture diagram canvas with device nodes, handles, edges, status indicators (StatusDot), and inline sparkline telemetry (NodeSparkline). The goal of this research is to extend or create a parallel canvas mode — one where the background is an uploaded floor plan image and device nodes are positioned as absolute overlays on that image, without data-flow edges.

Six reference systems were investigated: Home Assistant Floorplan, openHAB Habpanel, Node-RED Dashboard 2.0, Grafana Geomap/Canvas, industrial SCADA HMIs (Ignition, AVEVA, VTScada), and generic React drag-drop-on-image patterns (react-konva, Fabric.js, Interact.js, xyflow itself).

**Key insight: xyflow can be reused for the floorplan mode** — its node positioning infrastructure, zoom/pan, selection, and custom node rendering address ~70 % of the requirements out of the box. The main gaps are: (1) background image support, (2) click-to-place vs drag-from-palette semantics, (3) overlap/stacking UX, (4) lock-to-floorplan mode, and (5) a "detailed view" transition for individual nodes.

---

## System-by-System Research

### 1. Home Assistant Floorplan (community custom card)

**Architecture:** SVG overlay on an HTML `<img>` element. Coordinates are stored as percentages (x%, y%) relative to the image dimensions, making them resolution-independent.

**Key patterns:**
- Devices are SVG `<circle>` / `<rect>` / custom `<g>` elements with CSS class-based state styling.
- Click handlers open device detail dialogs (more-info dialogs).
- State is reflected via CSS class switching (e.g., `state-on` vs `state-off`, color changes).
- The floorplan is a pure YAML-defined static SVG — no drag-to-reposition at runtime.
- No multi-select, no zoom/pan (relies on the HA dashboard's own scroll/pinch).

**Relevance:** Strong for the coordinate model (percent-based positioning). Weak for interactivity — it's read-only for end-users, edit-only via YAML.

### 2. openHAB Habpanel

**Architecture:** Angular-based dashboard with a `picture` widget element. Coordinates stored in widget configuration (x, y pixels or grid cells). The image is set as a CSS `background-image` on a positioned container.

**Key patterns:**
- Widgets are absolutely positioned `<div>` elements over the image background.
- Clicking a widget opens a popup or navigates to a control page.
- State badges overlay the widget icon (color-coded border or overlay circle).
- Edit mode: drag to reposition, resize handles.
- No multi-select. No overlap handling (widgets can overlap; last-drawn wins).

**Relevance:** Demonstrates the simplest viable approach — absolute positioning + CSS background image + state badges.

### 3. Node-RED Dashboard 2.0 (recent widget-based dashboards)

**Architecture:** Vue-based dashboard framework with a `ui-template` widget that can render arbitrary HTML/SVG. The newer Dashboard 2.0 uses a grid layout rather than freeform canvas.

**Key patterns:**
- Node positions are defined by `layout()` in grid row/col (not freeform).
- No native image background support — users create an SVG `<image>` element inside templates.
- Widget grouping via nested groups.
- State is pushed via websocket; widgets re-render on state change.

**Relevance:** Confirms that even in Node-RED's ecosystem, users resort to SVG templates for floorplan-like layouts. Grid-based layouts don't support freeform placement.

### 4. Grafana Geomap / Canvas Panel

**Architecture:** Panel plugins — Geomap uses MapLibre GL JS (geospatial), Canvas is a freeform SVG/HTML overlay.

**Key patterns (Geomap):**
- Layers: base map (street/satellite) + marker layer + heatmap layer + cluster layer.
- Markers are data-driven (one per time series query result).
- Click marker → tooltip with time series values.
- Zoom/pan via MapLibre (scroll zoom, drag pan) with min/max zoom bounds.

**Key patterns (Canvas):**
- Freeform placement of elements (text, shapes, gauges, graphs) on a visual canvas.
- Connections/edges between elements (arcs, lines).
- Elements can have thresholds (value → color mapping).
- Grid snapping, alignment guides in edit mode.
- Multi-select via shift+click or lasso.
- **Layer ordering** via z-index panel (move forward/backward).

**Relevance:** Strong for layer-based rendering (separate markers from background). Canvas panel's multi-select and grid snapping patterns are directly applicable. Connections (edges) between floorplan nodes may be useful for power/data flow visualization.

### 5. Industrial SCADA HMIs (Ignition, AVEVA System Platform, VTScada)

**Architecture:** True industrial SCADA platforms — Ignition uses Java Swing (Vision) or web (Perspective), AVEVA uses .NET/WPF-based ArchestrA graphics, VTScada is native Windows.

**Key patterns:**

**5a. Ignition Perspective:**
- Coordinate system: views use CSS-like layout (coord, column, row) with absolute positioning option.
- Components (tanks, pipes, gauges) are state-bound to OPC tag values.
- "Docking" mode: components snap to grid.
- **Overlapping:** supported and common — tanks overlapping pipes to show connections.
- **Status overlays:** color fills, animated fills (pulsing on alarm), numeric labels floating above shapes.
- **Detail view:** double-click a pump → popup window with full trend chart, alarm history, configuration.
- **Layers/ordering:** explicit z-order management.

**5b. AVEVA System Platform:**
- ArchestrA graphics are XAML-based vector shapes with animation scripting.
- **Symbols** are reusable composite objects (a pump symbol contains shape, state indicator, numeric display).
- **Embedded symbols:** detail trends are embedded *within* the same window at a larger scale (not a separate dialog).
- **Pan & zoom:** pinch-to-zoom, pan via middle-mouse. Zoom level also hides/shows detail levels (Overview → Detail → Maintenance).
- **Multi-select:** rubber-band/lasso selection is standard. Bulk property changes supported.

**5c. VTScada:**
- **Anti-overlap mode:** devices auto-arrange to avoid occlusion when placed (optionally).
- **"Hot links":** any element can be a navigation link to another page/screen.
- **Layered pages:** a single screen can have multiple invisible pages stacked — toggling layers reveals different device sets (e.g., electrical vs plumbing).
- **Progressive disclosure:** click a zone → zoom into that zone's detailed view.

**Relevance:** Highest relevance for the industrial IoT use case. Ignition and AVEVA show that overlapping nodes, z-order management, layered visibility (filter by device type/status), and embedded detail views are standard industrial SCADA patterns. The "overview → detail" zoom pattern from VTScada maps directly to the floorplan zoom requirement.

### 6. React drag-drop-on-image patterns

**Research areas:** react-konva, Fabric.js, Interact.js, react-moveable, xyflow image background, react-zoom-pan-pinch.

**6a. react-konva / Konva.js:**
- Canvas2D-based rendering (not DOM nodes) → excellent performance for many nodes (500+).
- Coordinates: `x, y` in pixels relative to the stage.
- Image background: `<Konva.Image>` as the bottom layer.
- Drag events: native `onDragEnd` + `onDragMove`.
- Hit detection: Konva's shape intersection (`intersects()`).
- Zoom/pan: stage `scaleX/scaleY` + `x/y` properties. Pinch-zoom requires manual handler.
- Selection: Konva `Transformer` node for multi-select handles.
- **Overlap/stacking:** Konva's `zIndex` per shape, `moveToTop()`, `moveToBottom()`.

**6b. Fabric.js (React wrapper via fabric-next):**
- Similar to Konva but with more built-in tools (freehand drawing, polygon, text).
- Objects have `evented: false` to make the image non-interactive while overlays remain interactive.
- **Group selection** with bounding box.
- **Controls:** scale handles, rotation handles per object.

**6c. Interact.js + raw DOM:**
- Pointer event normalization for drag, drop, resize, multi-touch.
- Works with both DOM elements and SVG.
- Coordinate mapping: `(clientX, clientY) → (imageX, imageY)` via transform matrix inversion.
- Lighter than Konva/Fabric but requires more manual wiring.

**6d. xyflow image background via custom background component:**
- xyflow supports custom `BackgroundVariant` — replacing the dot/grid background with an `<image>` element.
- Image is rendered as an SVG `<image>` with `preserveAspectRatio="xMidYMid meet"`.
- All xyflow features (zoom, pan, snap-to-grid, drag-to-reposition nodes) work unchanged.
- Nodes become "devices on the floorplan."
- The existing `nodeTypes` (DeviceNode) can be adapted: remove handles/edges, add status overlay, resize to smaller footprint.

**6e. react-zoom-pan-pinch:**
- Standalone zoom/pan container for any content.
- Good for wrapping a non-xyflow floorplan (pure DOM or Canvas).
- Provides `zoomIn`, `zoomOut`, `resetTransform`, `setTransform`.
- Does NOT handle node positioning — that's up to the consumer.

**6f. xypic / svg.js:**
- SVG-based, lighter than Konva. Good for under 200 nodes.

---

## Answer to Key Questions

### Q1. Coordinate Model (% vs px vs grid)

| System | Model | Best For |
|--------|-------|----------|
| HA Floorplan | % of image | Resolution-independent, responsive |
| SCADA (Ignition) | px (within view) | Fixed-size displays |
| SCADA (AVEVA) | px + snap-to-grid | Precise layout |
| xyflow default | px (absolute) | Easy to implement, good with zoom |
| Grafana Canvas | px + snap grid | Design precision |

**Recommendation:** Store coordinates as **percentage (0–100)** relative to the image for resolution independence. Convert to pixels at render time: `pxX = (pctX / 100) * imageDisplayWidth`. Use xyflow's internal px positions, converting bidirectionally at save/load. This matches the Home Assistant model and ensures the floorplan looks correct at any zoom/display size.

### Q2. Status Indicators on Nodes

All systems converge on a consistent pattern:
- **Color-coded border or dot** (green=healthy, yellow=degraded/warning, red=critical/alarm, gray=offline).
- The project already has a `StatusDot` component — it can be reused as-is.
- SCADA systems also add **animated effects** for alarms: pulsing, blinking, color cycling.
- **Hover tooltip** with exact values, last update time, error counts.
- AVEVA and Ignition also overlay **numeric badges** (e.g., "23.4 °C" on top of the device icon).

**Recommendation:** Reuse the existing `StatusDot` for the status corner. Add a smaller numeric overlay (temperature, pressure, etc.) at the bottom of the node. This is already partially present in `DeviceNode` via `msgPerSec` and `lastMessage` displays — adapt for sensor values.

### Q3. Zoom/Pan UX

| System | Zoom Method | Pan Method | Zoom Snapping |
|--------|-------------|------------|---------------|
| xyflow | Scroll + pinch | Drag canvas, middle-click drag | fitView, zoomTo |
| Grafana | Scroll + pinch | Drag canvas | Min/max zoom bounds |
| SCADA (AVEVA) | Scroll + pinch | Middle-click drag | Overview→Detail zoom levels |
| Konva | Manual (wheel handler) | Drag stage | fitToScreen |

**Recommendation:** xyflow's built-in zoom/pan handles this well. Add:
- **Zoom level indicator** in the toolbar (already have `Controls` component).
- **"Fit floorplan"** button (already have `fitView`).
- **Zoom-dependent detail** (≈ SCADA pattern): at zoom < 50 %, show only status dot + label; at zoom > 100 %, show full data (sparkline, values). This is straightforward to implement inside a custom node component reading `useReactFlow().getZoom()`.
- **Min zoom** (prevent zooming out beyond full image).
- **Max zoom** (prevent zooming into single pixel).

### Q4. Multi-Select / Bulk Operations

| System | Pattern |
|--------|---------|
| xyflow native | Shift+click, drag selection rectangle, cmd+a |
| Grafana Canvas | Shift+click, drag lasso |
| SCADA (AVEVA) | Rubber-band lasso, shift+click toggle |
| Konva | `Transformer` node + shift+click |

**Recommendation:** xyflow already supports multi-select via shift+click and rectangle drag selection (via `selectionOnDrag` prop). Add bulk operations:
- **Bulk move** (drag selected group) — works in xyflow.
- **Bulk properties** — select multiple nodes → right-click → "Set status threshold…" or similar.
- **Bulk delete / hide** — works via `deleteElements`.
- **Selection count** in toolbar (e.g., "3 nodes selected").

### Q5. Overlapping Nodes

| System | Overlap Policy | Z-Order |
|--------|---------------|---------|
| xyflow | Allowed (no special handling) | Render order (last added on top) |
| SCADA (AVEVA) | Allowed, intentional (pipes under tanks) | Layer panel + move-to-front/back |
| SCADA (VTScada) | Optional auto-anti-overlap mode | Manual z-index |
| Grafana Canvas | Allowed | z-index slider |
| Konva | Allowed | `moveToTop()`, `moveToBottom()` |

**Recommendation:** Allow overlapping — it is an intentional SCADAA pattern (e.g., a device icon overlapping a zone boundary). Add:
- **Z-order controls** in toolbar or context menu: "Bring to front," "Send to back," "Bring forward," "Send backward."
- **An optional snap-to-grid** mode that prevents overlap (toggle in settings).
- **Overlap detection** visual warning when activation zones overlap unintentionally (e.g., two occupancy sensors covering the same area).
- **Stacked display** — when zoomed far out and nodes overlap, show a consolidated count badge (e.g., "3 devices") that expands on click.

### Q6. "Detailed Mode" per Node

| System | Detail Pattern |
|---------|---------------|
| HA | Click → more-info dialog |
| Ignition | Double-click → popup window with trend chart |
| AVEVA | In-place expansion: symbol enlarges to show embedded trend |
| VTScada | Zoom-into-zone → zone fills view |
| Grafana | Click → tooltip with latest values, shift+click → explore |
| Project current | Double-click → `NodeConfigDialog` |

**Recommendation:** The project already has `NodeConfigDialog` on double-click. Extend this pattern:
- **Single-click** → compact tooltip (last value, status, timestamp).
- **Double-click** → detailed dialog/popup with: sparkline (reuse existing `NodeSparkline`), live value, alarm history, configuration.
- **AVEVA-style expansion** (optional stretch goal): on double-click, the node scales up in-place (CSS transform: scale) showing a mini-dashboard while connected nodes remain visible. This requires the node to render at different "detail levels" controlled by a state flag.
- **Right-click context menu** → "Show details," "Jump to device page," "Edit config."

---

## Existing Project Assets (controlai-web) That Can Be Reused

| Component | Purpose | Reuse for Floorplan |
|-----------|---------|---------------------|
| `@xyflow/react` | Graph canvas | Core floorplan canvas (zoom/pan/drag) |
| `DeviceNode` | Custom node renderer | Adapt — remove handles, add image-relative positioning |
| `StatusDot` | Status indicator | Reuse as-is for corner status dot |
| `NodeSparkline` | Mini inline chart | Reuse in detailed mode popup |
| `NodeConfigDialog` | Node configuration modal | Reuse for floorplan device config |
| `CanvasContext` | React context for org/site IDs | Reuse |
| `canvas-store` (Zustand) | State management for nodes | Reuse — extend with floorplan-specific fields (image URL, zoom bounds) |
| `NodePalette` | Drag-and-drop palette | Adapt — palette items become floorplan devices |
| `canvas-theme.css` | Styling | Extend with floorplan-specific theme |
| SSE telemetry (`useSiteInbound`) | Live device status updates | Reuse as-is |

---

## Recommended Architecture: Dual-Mode Canvas

### Option A (recommended): Floorplan as Mode Toggle within xyflow

```
┌─────────────────────────────────────┐
│  Pipeline Mode / Floorplan Mode  [toggle] │
├─────────────────────────────────────┤
│                                     │
│  ┌─────────────────────────────┐   │
│  │  xyflow Canvas               │   │
│  │  Background: grid | image   │   │
│  │  Nodes: arch | floorplan    │   │
│  │  Edges: enabled | hidden    │   │
│  └─────────────────────────────┘   │
│                                     │
└─────────────────────────────────────┘
```

**Why this works:**
- xyflow already supports node positioning, zoom, pan, selection, custom node types.
- Mode switch toggles: background (grid → image), edges (enabled → hidden), node types (arch nodes → floorplan nodes), and certain interactions.
- Floorplan nodes are a new `nodeTypes` entry (e.g., `floorplanDevice`) that renders compact status-only nodes without handles/edges.
- Background image: implement a custom `Background` component that renders an `<image>` inside the xyflow SVG viewport. Use `preserveAspectRatio="xMidYMid meet"` and sync to viewport bounds.

### Option B: Separate Canvas (if complexity warrants isolation)

A separate route `/floorplans/:siteGroupId` with a lighter-weight canvas. Use Konva.js or Fabric.js for better handling of image-aligned rendering and more natural floorplan interactions. Only recommended if xyflow becomes too limiting for floorplan-specific features (image manipulation, zone drawing, measurement tools).

### Coordinate Model Detail

**Storage format** (in node config DB):
```typescript
interface FloorplanNodeData {
  type: 'floorplanDevice';
  deviceTypeId: string;
  label: string;
  position: { xPct: number; yPct: number };  // 0–100 % of image
  zIndex: number;
  locked: boolean;
  visibleLayers: string[];  // e.g., ['electrical', 'plumbing']
}
```

**Render-time conversion** (in xyflow node `position`):
```typescript
const pxX = (xPct / 100) * imageDisplayWidth;
const pxY = (yPct / 100) * imageDisplayHeight;
```
Convert back on save — reverse the same formula using stored image dimensions.

### Image Upload / Management

- Upload via existing file upload infrastructure (the project already has MQTT cert upload etc.).
- Store image path/URL in site group settings or a new `floorplan_images` table.
- Support multiple images per site (e.g., Floor 1, Floor 2, Basement) — a selector in the toolbar.
- Image display: render as SVG `<image>` via a custom xyflow background component, with `preserveAspectRatio="xMidYMid meet"`.

---

## Prioritized Implementation Roadmap

### Phase 1 (Core Floorplan — 2–3 sprints)
1. **Image background component** — custom xyflow `Background` variant that renders an `<image>` with proper aspect ratio.
2. **Floorplan mode toggle** — switch in toolbar between Pipeline/Floorplan mode. Toggle hides edges, switches node palette.
3. **Floorplan device node** — new `nodeType` that renders a compact status indicator (reuse `StatusDot`) + device icon + label. No handles.
4. **Coordinate conversion** — percentage ↔ px conversion at save/load.
5. **Drag to place** — drag from palette onto the floorplan image, convert clientX/Y to image-relative pct coordinates.

### Phase 2 (Polish — 1–2 sprints)
6. **Zoom-dependent detail** — node renders differently at zoom < 50 % vs > 100 %.
7. **Z-order controls** — context menu: bring to front / send to back.
8. **Snap-to-grid toggle** — optional alignment grid.
9. **Multi-select + bulk operations** — leverages existing xyflow multi-select.

### Phase 3 (Advanced SCADA features — 2–3 sprints)
10. **Layered visibility** — filter floorplan by device type, status, or custom layer tags.
11. **Overlap detection** — visual warning when zones/nodes overlap unintentionally.
12. **"Detailed mode" expansion** — AVEVA-style in-place expansion or improved dialog (reuse `NodeConfigDialog` + `NodeSparkline`)
13. **Zone/area drawing** — draw rectangular or polygonal zones on the floorplan (e.g., "Zone A" occupancy boundary) using xyflow nodes or a secondary SVG overlay.
14. **Edge rendering on floorplan** — optionally show data-flow edges between floorplan devices (power lines, data bus, pneumatic lines) using xyflow edges.

---

## References / Links

- **Home Assistant Floorplan:** https://github.com/pkozul/ha-floorplan
- **openHAB Habpanel docs:** https://www.openhab.org/docs/configuration/habpanel.html
- **Grafana Canvas panel:** https://grafana.com/docs/grafana/latest/panels-visualizations/visualizations/canvas/
- **Grafana Geomap panel:** https://grafana.com/docs/grafana/latest/panels-visualizations/visualizations/geomap/
- **Ignition Perspective docs:** https://docs.inductiveautomation.com/docs/8.1/appendix/designer-components-overview
- **AVEVA System Platform graphics:** https://docs.aveva.com/bundle/system-platform/page/1057259.html
- **react-konva:** https://konvajs.org/docs/react/Images.html
- **Fabric.js:** http://fabricjs.com/
- **Interact.js:** https://interactjs.io/
- **xyflow (React Flow):** https://reactflow.dev/
- **react-zoom-pan-pinch:** https://github.com/prc5/react-zoom-pan-pinch
- **Existing canvas code:** `apps/web/components/canvas/`
- **Existing shared types:** `packages/shared-types/`
- **Existing Zustand store:** `stores/canvas-store.ts`

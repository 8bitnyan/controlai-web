# Plans & Buildings Hierarchy — UI/UX Design

## Overview

The Buildings + Plans Hierarchy change introduces a two-level site structure: **Buildings** (with a geo-pin on the site map and a building image onto which floors are pinned) and **Floors** (FloorPlans belonging to a building, placed on the building image) alongside **Standalone Plans** (legacy flat floor plans with a geo-pin). The visual design must clearly communicate this hierarchy, guide operators through the new workflows, and remain consistent with the existing control-plane aesthetic.

---

## 1. Plans Page Redesign

### 1.1 Page Header

- **Title:** "Plans" (h2, `text-lg font-semibold`)
- **Subtitle:** "Manage buildings and floor plans for this site." (`text-sm text-muted-foreground mt-0.5`)
- **Actions row (right-aligned):**
  - "Place on Map" button (`variant="outline" size="sm"`) with `MapPin` icon — opens the full-screen placement dialog
  - **Add dropdown** (`size="sm"`) with chevron-down icon — see §1.2

### 1.2 Add Menu Dropdown

The Add control is a `DropdownMenu` button labeled "Add" with a `ChevronDown` icon. Two items:

| Item | Icon | Action |
|------|------|--------|
| **Add Building** | `Building2` (muted) | Opens name-only dialog → `building.create` → navigates to building detail |
| **Add Plan** | `Map` (muted) | Opens `FloorPlanUploader` in a dialog (standalone, no `buildingId`) |

**Visual distinction:** Items use distinct icons so operators immediately understand which workflow they are entering. Both items show the icon left-aligned in a 44px-wide icon cell, label right of icon, same typographic size as surrounding UI.

**Add Building dialog:**
- Title: "Add Building"
- Description: "Give this building a name. You can upload its image and pin floors on the next page."
- Single `<Input>` with placeholder "e.g. Building A"
- Cancel / Create Building buttons (Create disabled while pending or empty name)
- On success: toast "Building created." and close

**Add Plan dialog:**
- Title: "Add Plan"
- Description: "Upload a standalone floor plan for this site."
- Embeds `FloorPlanUploader` (existing component)

### 1.3 Overall Content Layout (Two-Column Split)

To scale with dozens of buildings and floors, the grid layout is replaced by a scalable two-column split:
- **Left Column (Main List):** `flex-1 min-w-0`, vertical scrollable area containing the accordion list of buildings and standalone plans.
- **Right Column (Minimap Widget):** `w-full lg:w-96 shrink-0` fixed width on desktop. A sticky geo-minimap panel that replaces both the old docked minimap and the right-hand map placement sidebar.

### 1.4 Vertical List Anatomy & Accordion

The left column uses list rows separated into two semantic groups: **BUILDINGS** and **PLANS** (standalone).

**Row Visual Structure (Base):**
- Flex row, `items-center gap-3 p-2 rounded-lg hover:bg-muted/50 border border-transparent hover:border-border transition-colors group relative`.
- **Thumbnail:** `w-20 h-12 rounded bg-muted/40 overflow-hidden flex-shrink-0 relative border border-border/50`. If an image exists, `<Image fill object-cover>`. If not, centered `Building2` or `Map` icon (`h-5 text-muted-foreground/30`).
- **Meta block:** `flex-1 min-w-0 flex flex-col justify-center`.
  - Name: `text-sm font-semibold truncate text-foreground`.
  - Meta string: `text-xs text-muted-foreground mt-0.5`. 
    - For buildings: "{N} floors".
    - For floors/plans: "{N} devices · Last updated {date}". If device count is unavailable, degrade gracefully to "Last updated {date}".
- **Status/Badge area:** "📍 Placed" badge (`variant="secondary" text-[10px] px-1.5 py-0 h-5`) is rendered inline next to the name or in the meta block.
- **Hover Actions Container:** `flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity absolute right-2` (see §1.7).

**Building Row (Accordion Header):**
- Features a chevron toggle (`ChevronRight h-4 w-4 text-muted-foreground transition-transform duration-200`) at the far left edge of the row.
- `aria-expanded="true"` rotates the chevron `rotate-90`.
- Clicking the chevron toggles expansion. Clicking the row body navigates to the building detail page.
- Default state: Collapsed.

**Nested Floor Row (Child):**
- Rendered below an expanded building row.
- Indented to show hierarchy: `ml-10 pl-4 border-l-2 border-muted/50`.
- Slightly smaller thumbnail: `w-16 h-10`.
- Clicking navigates to the floor plan editor.

**Standalone Plan Row:**
- Same layout as building rows but no chevron toggle.
- Rendered in a separate section below all buildings.

### 1.5 Minimap Widget Column

The fixed right column folds in the essential affordances previously split across the docked minimap and the `FloorPlanSidebar`.
- **Sticky positioning:** `sticky top-6` so it remains visible while scrolling the list.
- **Container:** `rounded-xl border border-border bg-card flex flex-col overflow-hidden shadow-sm`.
- **Header:**
  - Title: "Map Placement" (`text-sm font-semibold p-4 border-b border-border bg-muted/10`).
  - Summary count: `{placed} placed · {unplaced} unplaced` displayed right-aligned in the header (`text-xs text-muted-foreground`).
- **Map Area:**
  - `h-72 relative w-full bg-muted/20`.
  - Shows building pins (green 🏢) and plan pins (blue 📍).
  - Hovering a placed row in the left list visually focuses its corresponding pin on the map.
- **Location CTA:**
  - If the site has no location coordinate, the map shows a flex-centered placeholder with a `MapPin` icon and a prompt: "Set the site location first to place plans on the map."

### 1.6 List Empty & Loading States

**Loading state:**
- Render 4-5 skeleton list rows: `w-20 h-12 rounded bg-muted/40` for the thumbnail, `h-4 w-32 bg-muted/40 rounded` for the title, `h-3 w-24 bg-muted/40 rounded` for the meta line. Wrapped in `animate-pulse`.

**Global empty (no buildings AND no plans):**
- Shown centered in the left column.
```
[MapIcon — h-8 w-8 muted, inside rounded-full bg-muted p-4]
"No plans yet"  (font-medium text-sm)
"Add a building or a standalone plan to get started."  (text-sm muted)
[Add dropdown button — centered]
```

### 1.7 Hover Actions & Badges

To avoid a messy third column, per-item actions are folded into the list row's hover state (`group-hover:opacity-100`).
- **Action Buttons:** Rendered as `variant="ghost" size="icon" h-8 w-8`.
- **Place/Remove (MapPin/MapPinOff):** Replaces the sidebar placement buttons. Allows quick placing/removing of the item from the site map.
- **Replace Image (Image icon):** Standard icon.
- **Delete (Trash2):** Destructive tint on hover.
- **Semantics:** All hover buttons must call `e.preventDefault()` and `e.stopPropagation()` to prevent triggering the row's navigation or accordion toggle.

### 1.8 Migration Notes

- **New Components:** `BuildingListRow`, `FloorListRow`, `PlanListRow` (to construct the list), and `PlansMinimapWidget` (for the right column).
- **Deprecated/Removed:** `BuildingCard` and `FloorPlanThumbnail` are deprecated for the main plans page grid layout (they may still be used elsewhere if needed). `FloorPlanSidebar` and the floating `FloorPlanGeoMap` (bottom-left) are fully removed in favor of the new `PlansMinimapWidget`.

---

## 2. Building Detail Page

### 2.1 Page Layout

Full-height flex column, max-width `max-w-5xl mx-auto`:

**Header row:**
- Back button (`ghost size="icon"` with `ArrowLeft`) → returns to Plans page
- Building name (h2, `text-xl font-bold`)
- "Placed on map" badge (`variant="secondary"` with `MapPin h-3`) — only when lat/lng are set
- Floor count subtitle ("N floors" or "No floors yet", `text-sm text-muted-foreground`)
- Action buttons (right-aligned): "Set Location" / "Edit Location" (`outline size="sm"`), "Remove from map" (`ghost size="sm" text-destructive`) if placed

**Two-column grid (lg:grid-cols-2):**
- Left: Floor Pins section (see §2.2)
- Right: Site Map Location minimap + Floor list (see §2.3, §2.4)

### 2.2 Building Image / Floor Pins Area (left column)

Column header:
- "Floor Pins" label with `Layers` icon (muted)
- "Replace Image" button (if image exists) and "Add Floor" button (`size="sm"`)

**When building has an image:** renders `BuildingFloorMap` (see §4)

**When building has NO image:**
- `BuildingFloorMap` shows no-image prompt (see §4.3)
- Below the map area: full-width "Upload Building Image" button (`variant="outline" w-full gap-2`) with `ImageIcon`

### 2.3 Site Map Location (right column, top half)

- "Site Map Location" label with `MapPin` icon (muted)
- `h-48 rounded-xl overflow-hidden border border-border bg-muted/10`
- **When placed:** Naver map centered on building pin, zoom 15, green marker with building name
- **When unplaced:** flex-centered placeholder with `MapPin h-6 opacity-40` + "No location set. Use 'Set Location' to pin this building on the site map."

### 2.4 Floor List (right column, bottom half)

- **Header:** "Floors" (`text-sm font-semibold`). If there are unplaced floors, display the count inline (e.g. "Floors · {N} unplaced" in `text-muted-foreground`).
- **When empty:** dashed border (`border-2 border-dashed rounded-xl`), `Building2 h-8 opacity-30`, "No floors yet", "Add Floor" button (`outline size="sm"`).
- **When populated:** `<ul>` with clickable floor rows:
  - Base Row: Flex container, hover states (`hover:bg-accent`), keyboard accessible (`focus-visible:ring-2`).

**Unplaced Floor Row (Drag Source):**
- When `pinX` and `pinY` are null, the row acts as the drag source to place the floor on the building image.
- **Affordance:** HTML5 `draggable={true}`. Grab cursor (`cursor-grab active:cursor-grabbing`).
- **Visuals:** `Layers h-4` icon. Name (truncated) + "Not pinned on building image" subtitle.
- **Hover/Drag Hint:** Subtle "Drag onto image to place" hint text or styling.
- **Drag Behavior:** `onDragStart` sets the data payload with `key="application/floor-plan-id"` and the floor's ID (`e.dataTransfer.setData('application/floor-plan-id', floor.id)`).
- **Fallback Action:** A "Place at center" button (`variant="ghost" size="icon" h-8 w-8 opacity-0 group-hover:opacity-100 focus-visible:opacity-100`) containing a `MapPin` icon. Clicking it places the pin at the center of the image (`pinX: 50, pinY: 50`) via `setBuildingPin.mutate`.
- *Note:* Dragging must call `e.stopPropagation()` / `e.preventDefault()` appropriately so it does not trigger the row's click-navigation.

**Placed Floor Row:**
- **Affordance:** Standard clickable row (click navigates to floor editor). Does NOT need to be draggable (the primary flow is unplaced → place, and repositioning happens on the map itself).
- **Visuals:** `Layers h-4` icon. Name (truncated) + "Pinned at X%, Y%" subtitle.
- Hover shows "Open →" label in primary color.

### 2.5 Set Location Dialog

- Title: "Set Building Location"
- Two-column grid inputs: Latitude (`-90 to 90`) and Longitude (`-180 to 180`)
- Cancel / Save Location buttons (Save disabled while pending)
- On success: toast "Building location updated." + close dialog + invalidate queries

### 2.6 Loading State

Pulse skeleton: `h-8 bg-muted rounded w-48` title, `h-64 bg-muted rounded` body, `animate-pulse`.

---

## 3. Building Card (Deprecated for Main List)

*Note: The standalone card component is preserved for other surfaces if needed.*

### 3.1 Visual Structure

```
┌─────────────────────────────┐
│   16:9 thumbnail area       │  ← bg-muted/40 when no image
│   [Building2 icon if empty] │    Building2 h-10 text-muted-foreground/30
│   [📍 Placed badge]         │  ← top-left, bg-background/80 backdrop-blur-sm
└─────────────────────────────┘
  Building Name                   text-sm font-semibold truncate
  N floors / No floors yet        text-xs text-muted-foreground
```

Wraps entire card in a `<Link>` navigating to `/floor-plans/buildings/{id}`.

### 3.2 Interactive States

| State | Visual |
|-------|--------|
| Default | Standard card border and background |
| Hover | `shadow-md`, `border-primary/30` (via `group-hover`); thumbnail scales `scale-105` |
| Focus-visible | `ring-2 ring-ring` on Link + card |
| Active | brief press depression (browser default on link) |

### 3.3 Placed Badge

- Shows only when `latitude != null && longitude != null`
- Badge: "📍 Placed", `variant="secondary"`, `text-xs py-0 px-1.5`, `bg-background/80 backdrop-blur-sm border border-border/50`
- Position: `absolute top-2 left-2` on the thumbnail

### 3.4 Image vs No-image

- **With image:** `<Image fill object-cover>` with hover scale-105
- **Without image:** centered `Building2 h-10 text-muted-foreground/30` on `bg-muted/40` background

---

## 4. Building Floor Map (BuildingFloorMap component)

### 4.1 Container

- `relative select-none overflow-hidden rounded-xl border border-border bg-muted/10`
- Cursor: `grabbing` while dragging, `default` otherwise
- `aria-label="Building floor map"`

### 4.2 Floor Pins (placed floors)

Each pin is an absolutely-positioned `div[role="button"]` with:
- Position: `left: {pinX}%; top: {pinY}%`, `transform: translate(-50%, -100%)`
- **Pin label bubble:**
  - Idle: `bg-blue-500 text-white rounded-md px-2 py-1 text-xs font-semibold border-2 border-white shadow-md`
  - Dragging: `bg-orange-500 scale-110`
  - Caret below: CSS border-trick triangle matching bubble color
  - Contents: `Layers h-3` icon + truncated floor name (12 chars) + floor level if set (muted `F{N}` suffix)
- **Cursor:** `grab` idle → `grabbing` while dragging
- **Keyboard:** Enter/Space → navigate to floor editor
- **Drag feedback:** pin immediately follows cursor; on drop, mutation fires and local state clears (pin snaps to server-confirmed position on next query invalidate)
- **aria-label:** `"Floor pin: {name}. Drag to reposition, click to open editor."`

### 4.3 No-image State

```
[ImageIcon — h-10 text-muted-foreground/40]
"No building image yet"  (text-sm font-medium text-muted-foreground)
"Upload a building image to start pinning floors onto it."  (text-xs text-muted-foreground/60)
```
- `role="status" aria-label="No building image uploaded"`
- Dashed border: `border-2 border-dashed border-border`
- Minimum height: `min-h-64` (from parent)

### 4.4 Unplaced Floors Hint

The passive "N floor(s) unplaced" hint chip has been removed from the map area. The unplaced count is now surfaced in the section header of the right-column Floor List ("Floors · {N} unplaced").

### 4.5 Drag-from-Floor-List to Place

To pin a new floor onto the building image, operators drag an unplaced floor directly from the right-column Floor List (§2.4) onto the `BuildingFloorMap`.

**Dropzone (Building Image Area):**
- The `BuildingFloorMap` container implements `onDragOver` (calls `e.preventDefault()`, sets `e.dataTransfer.dropEffect = 'move'`) and `onDrop`.
- **Drag-over visual feedback:** A subtle ring or overlay on the image container is optional; the default pointer feedback is sufficient.
- **Drop logic:**
  - On `onDrop`, extract the floor plan ID using `e.dataTransfer.getData('application/floor-plan-id')`.
  - Compute `pinX` and `pinY` as percentages relative to the container using `getBoundingClientRect()` and `clientX/clientY` (identical math to the existing `handleMouseDown` logic for placed pins).
  - Clamp values between `0` and `100`.
  - Call `setBuildingPin.mutate({ orgId, floorPlanId: id, pinX, pinY })`.
  - The floor immediately renders as a normal placed pin (optimistic UI update).

**Accessibility & Keyboard Fallback:**
- HTML5 DnD is pointer-only. 
- The click/keyboard fallback ("Place at center" button) is located on each unplaced row in the Floor List (see §2.4).
- Once a floor is placed, the keyboard-navigable placed pin can be used to open its editor.

---

## 5. Empty States Summary

| Surface | Trigger | Message | Action |
|---------|---------|---------|--------|
| Plans page | No buildings AND no plans | "No plans yet" + subtitle | Add dropdown (centered) |
| Plans page — Buildings list | Buildings section only shows when buildings > 0 | n/a (section hidden) | — |
| Plans page — Plans list | Plans section only shows when standalone plans > 0 | n/a (section hidden) | — |
| Building detail — image | No `imageUrl` | "No building image yet" / "Upload a building image to start pinning floors onto it." | "Upload Building Image" button below map |
| Building detail — floor list | `floorPlans.length === 0` | `Building2` icon + "No floors yet" | "Add Floor" button inside empty state |
| Building detail — site map | `latitude == null` | MapPin icon + "No location set. Use 'Set Location' to pin this building on the site map." | — |
| Geo minimap widget | No site coordinate | MapPin icon + "Set the site location first to place plans on the map." | — |

---

## 6. Geo-Map Dual-Pin Visual Distinction

Two entity types appear on the site geo-map:

### 6.1 Standalone Plan Pins (blue)

```html
<div style="background:#3b82f6; color:#fff; border-radius:6px; padding:3px 7px; font-size:11px; font-weight:600; border:2px solid #fff; box-shadow:0 2px 6px rgba(0,0,0,0.3);">
  {plan name}
</div>
<div style="/* CSS caret pointing down, color #3b82f6 */"/>
```
- Focused pin: `background:#f97316` (orange) to indicate the highlighted plan
- Draggable: `cursor:grab`

### 6.2 Building Pins (green 🏢)

```html
<div style="background:#16a34a; color:#fff; border-radius:6px; padding:3px 7px; font-size:11px; font-weight:700; border:2px solid #fff; box-shadow:0 2px 6px rgba(0,0,0,0.35);">
  🏢 {building name}
</div>
<div style="/* CSS caret pointing down, color #16a34a */"/>
```
- Heavier `font-weight:700` vs plans' `font-weight:600`
- 🏢 emoji prefix for immediate visual identification
- Clicking navigates to building detail page
- Draggable: `cursor:grab`

### 6.3 List Icon Legend

The list rows use matching icon colors to reinforce the distinction:
- `Building2` icon in muted text for buildings
- `MapPin` icon in `text-blue-500` / focused primary for plan placement

Floor pins (building image pins) are never shown on the site geo-map — they appear exclusively on the `BuildingFloorMap` component.

---

## 7. Accessibility

### 7.1 List Rows & Accordion
- **Chevron:** `<button>` with `aria-label="Toggle floors"` and `aria-expanded={isExpanded}`.
- **Row body:** Focusable via `focus-visible:ring-2 focus-visible:ring-ring` and `role="link"` or valid link element. Keyboard activation (Enter/Space) on chevron toggles; on row navigates.
- `alt` text on images: `"{name} image"`.

### 7.2 BuildingFloorMap
- Container: `role="button"` pins with descriptive `aria-label`
- Pin keyboard activation: Enter / Space → navigate to floor editor
- No-image prompt uses `role="status" aria-label="No building image uploaded"`
- Drag does not trap focus; mouse-only UX acceptable per spec (image pin placement)

### 7.3 AddPlanMenu
- Dropdown trigger: `aria-label="Add building or plan"`
- Menu items use `DropdownMenuItem` (keyboard navigable via arrow keys, activated by Enter/Space)
- Dialogs: title + description for screen readers; first focusable element (`autoFocus` on name input)

### 7.4 Building Detail Page
- Back button: `aria-label="Back to Plans"`
- Action buttons: descriptive `aria-label` ("Set building location on map", "Remove building from map")
- Floor list items: `<button>` with `aria-label="Open floor editor for {name}"`; `focus-visible:ring-2 focus-visible:ring-ring`
- Form inputs: explicit `<label htmlFor>` associations

### 7.5 Placement Dialog
- Full `Dialog` component with `DialogTitle` and `DialogDescription` for screen reader context
- Map interaction is pointer-only (Naver SDK limitation); list rows remain fully keyboard accessible

---

## 8. Responsive Behavior

### Plans Page
- Two-column layout: On mobile, the right column (Minimap Widget) stacks above the left column (Main List) to preserve map context before scrolling. On desktop (`lg`), it uses `flex-row` with a fixed `w-96` right column and `sticky top-6`.
- Header actions wrap on small screens (flexbox wraps).

### Building Detail Page
- `grid-cols-1 lg:grid-cols-2`: on mobile, floor-pins section stacks above site-map + floor-list
- Both columns remain legible at all breakpoints (no overflow, `overflow-hidden` on image areas)
- Action buttons use `flex-wrap` to handle narrow viewports

---

## 9. Cross-Page Consistency

| Element | Plans page | Building detail page |
|---------|------------|---------------------|
| Building pin color (geo map) | Green `#16a34a` with 🏢 | Green `#16a34a` with 🏢 |
| Floor pin color (building image) | n/a | Blue `bg-blue-500`, orange `bg-orange-500` when dragging |
| Row/Card title | `text-sm font-semibold` | `text-xl font-bold` (larger for detail) |
| Empty state icon size | `h-8 w-8` | `h-8 w-8` / `h-10 w-10` (for floor-map no-image) |
| Dashed border empty states | `border-2 border-dashed` | `border-2 border-dashed` |
| Toast messages | n/a | "Building created.", "Building location updated.", "Floor added to building." |

The "Placed on map" badge (📍 Placed) uses the same `Badge variant="secondary"` styling across the main list rows and the building detail page header, ensuring visual coherence when an operator moves between the list and detail views.

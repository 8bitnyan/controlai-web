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

### 1.3 Content Layout

Two distinct sections, separated by 8-unit vertical gap (`space-y-8`):

#### Buildings section
- Section heading: "BUILDINGS" in muted uppercase tracking-wide (`text-sm font-semibold text-muted-foreground uppercase tracking-wide`)
- **Only shown when buildings exist**
- Grid: 1 → 2 → 3 → 4 columns at sm / lg / xl breakpoints (`grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4`)
- Each building renders as a `BuildingCard` (see §3)

#### Plans section (standalone)
- Section heading: "PLANS" — same styling as Buildings
- **Only shown when standalone plans exist**
- Same grid pattern as Buildings
- Each standalone plan renders as a `FloorPlanThumbnail` (existing component)
- A `ReplaceFloorPlanImageButton` overlays on hover (top-right corner, `opacity-0 group-hover:opacity-100 transition-opacity`)

### 1.4 Empty States

**Global empty (no buildings AND no plans):**
```
[MapIcon — h-8 w-8 muted, inside rounded-full bg-muted p-4]
"No plans yet"  (font-medium text-sm)
"Add a building or a standalone plan to get started."  (text-sm muted)
[Add dropdown button — centered]
```
Centered vertically in the content area (`py-24`).

**Loading state:**
- Pulse skeleton grid matching the expected card aspect-ratio (`aspect-video rounded-lg bg-muted/40 animate-pulse`, 3 cells)

### 1.5 Docked Minimap (geo-placement quick-view)

- Position: absolute `bottom-4 left-4`, `w-72 h-52`, `rounded-xl shadow-lg border border-border z-10`
- Shows **both** building pins (green 🏢) and standalone-plan pins (blue 📍) — see §6
- When site has no coordinate: placeholder with `MapPin` icon and message "Set the site location first to place plans on the map."
- Does **not** show floor pins (floors appear only on the building image, not the site geo-map)

### 1.6 Geo-Placement Sidebar

- `w-64 border-l bg-background`
- Header: "Map Placement" + `{placed} placed · {unplaced} unplaced`
- Two independent sections — **Buildings** (above) and **Plans** (below), each with Placed / Unplaced subsections
- **Buildings placed row:** `Building2` icon in `text-green-600`, building name, lat/lng in mono, hover shows Remove (X) button
- **Buildings unplaced row:** `Building2` icon muted, building name in muted text, "No location set" or "Set site location first"; hover shows Place (+) button
- **Plans rows:** same pattern using `MapPin` icon in blue for placed, muted for unplaced; clicking placed row focuses pin on minimap
- Empty: MapPin icon + "No plans yet. Add a building or plan to get started."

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

- "Floors" label (`text-sm font-semibold`)
- **When empty:** dashed border (`border-2 border-dashed rounded-xl`), `Building2 h-8 opacity-30`, "No floors yet", "Add Floor" button (`outline size="sm"`)
- **When populated:** `<ul>` with clickable floor rows:
  - `Layers h-4 text-muted-foreground/60` icon
  - Floor name (truncated) + pin info ("Pinned at X%, Y%" or "Not pinned on building image") + level ordinal if set
  - Hover shows "Open →" label in primary color
  - Keyboard accessible (`focus-visible:ring-2 focus-visible:ring-ring`)

### 2.5 Set Location Dialog

- Title: "Set Building Location"
- Two-column grid inputs: Latitude (`-90 to 90`) and Longitude (`-180 to 180`)
- Cancel / Save Location buttons (Save disabled while pending)
- On success: toast "Building location updated." + close dialog + invalidate queries

### 2.6 Loading State

Pulse skeleton: `h-8 bg-muted rounded w-48` title, `h-64 bg-muted rounded` body, `animate-pulse`.

---

## 3. Building Card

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

When there are floors with `pinX == null`:
- Chip bottom-right: `bg-background/80 backdrop-blur-sm rounded-md px-2 py-1 text-xs text-muted-foreground border border-border`
- Text: "N floor(s) unplaced"

---

## 5. Empty States Summary

| Surface | Trigger | Message | Action |
|---------|---------|---------|--------|
| Plans page | No buildings AND no plans | "No plans yet" + subtitle | Add dropdown (centered) |
| Plans page — Buildings section | Buildings section only shows when buildings > 0 | n/a (section hidden) | — |
| Plans page — Plans section | Plans section only shows when standalone plans > 0 | n/a (section hidden) | — |
| Building detail — image | No `imageUrl` | "No building image yet" / "Upload a building image to start pinning floors onto it." | "Upload Building Image" button below map |
| Building detail — floor list | `floorPlans.length === 0` | `Building2` icon + "No floors yet" | "Add Floor" button inside empty state |
| Building detail — site map | `latitude == null` | MapPin icon + "No location set. Use 'Set Location' to pin this building on the site map." | — |
| Placement sidebar | 0 buildings AND 0 plans | MapPin icon + "No plans yet. Add a building or plan to get started." | — |
| Geo minimap | No site coordinate | MapPin icon + "Set the site location first to place plans on the map." | — |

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

### 6.3 Sidebar Legend

The placement sidebar uses matching icon colors to reinforce the distinction:
- `Building2` icon in `text-green-600` for building rows
- `MapPin` icon in `text-blue-500` / focused primary for plan rows

Floor pins (building image pins) are never shown on the site geo-map — they appear exclusively on the `BuildingFloorMap` component.

---

## 7. Accessibility

### 7.1 BuildingCard
- Entire card wrapped in `<Link>` with `focus-visible:ring-2 focus-visible:ring-ring` for keyboard focus
- `alt` text on building images: `"{name} building image"`
- `Building2` icons have `aria-hidden`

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
- Map interaction is pointer-only (Naver SDK limitation); sidebar rows remain fully keyboard accessible

---

## 8. Responsive Behavior

### Plans Page
- Card grid: 1 col (mobile) → 2 col (sm) → 3 col (lg) → 4 col (xl)
- Header actions wrap on small screens (flexbox wraps)
- Sidebar (`FloorPlanSidebar`): `w-64` fixed — on mobile, the layout may need the sidebar to be toggled; current implementation is desktop-first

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
| Building card title | `text-sm font-semibold` | `text-xl font-bold` (larger for detail) |
| Section headings | Uppercase muted tracking-wide | Uppercase muted tracking-wide (same) |
| Empty state icon size | `h-8 w-8` | `h-8 w-8` / `h-10 w-10` (for floor-map no-image) |
| Dashed border empty states | `border-2 border-dashed` | `border-2 border-dashed` |
| Toast messages | n/a | "Building created.", "Building location updated.", "Floor added to building." |

The building's "Placed on map" badge on `BuildingCard` (📍 Placed) and the corresponding badge on the building detail page header use the same `Badge variant="secondary"` styling, ensuring visual coherence when an operator moves between the list and detail views.

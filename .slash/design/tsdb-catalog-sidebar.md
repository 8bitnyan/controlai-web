# TSDB Catalog Sidebar Redesign

## Objective
Transform the site TSDB (time-series DB history) page from a single flat table into a sidebar-guided, catalog-driven explorer. The goal is to allow users to easily find and filter the data they want using their device catalog as a mental model, without losing the data-dense, technical feel of the existing system.

## Core Decisions
1. **Catalog Tree Hierarchy**: Left sidebar organized as `Category` → `Device` → `Sensor`.
2. **Client-side Filtering**: Fetch the full time range of telemetry data once. Catalog checkboxes immediately filter these already-fetched rows in-browser. No backend modifications.
3. **Unified View**: The main area displays one overlaid multi-series chart and one unified, feature-rich table below it.

## Layout Structure

```ascii
+-------------------------+---------------------------------------------------+
|  Sidebar (280px-320px)  |  Main Content                                     |
|  [collapsible]          |  [Time Range: 1h 6h 24h 7d] [Run Query]           |
|                         +---------------------------------------------------+
|  [ Search catalog... ]  |                                                   |
|                         |                   [ ECharts Line Chart ]          |
|  [-] ▣ Category (e.g.   |                                                   |
|        Sensor)          |   [Legend: Device/Sensor1 (x), Device/Sensor2 (x)]|
|    [-] ▣ DeviceKey_1    +---------------------------------------------------+
|      [x] SensorId_A     |                                                   |
|      [ ] SensorId_B     | [Table Toolbar: Search, Columns, CSV, etc.]       |
|    [+] ☐ DeviceKey_2    |                                                   |
|                         | [ Unified Data Table ]                            |
|  [+] ▣ Category 2       |                                                   |
+-------------------------+---------------------------------------------------+
```

## Component Details

### 1. Catalog Tree Sidebar
A collapsible, bordered panel (e.g., `w-72` or `w-80`) with a right border, holding the catalog tree. Background should match the canvas/metadata tints (e.g., `bg-muted/10` or `bg-background`).

**Controls:**
- **Toggle**: A collapse/expand caret or button at the top edge or header.
- **Search**: An `Input` at the top (sticky) to filter the tree down to matching devices/sensors.
- **Bulk Actions**: Tiny utility buttons (e.g., "Expand All", "Clear Selection").

**Tree Nodes:**
- **Category Level (DeviceType Category)**:
  - Icon: A Lucide icon representing the category (e.g., `Server` for broker, `Cpu` or `Activity` for sensors).
  - Label: Category display name.
  - Checkbox: Cascades to all devices under it.
- **Device Level**:
  - Icon/Status: A small status dot (e.g., green/gray) representing `registrationState` or `lastSeenAt`.
  - Label: `deviceKey` displayed in a `mono` font.
  - Sub-label/Badge: Device type `displayName` as a subtle badge if space permits.
  - Checkbox: Cascades to all sensors under it.
- **Sensor Level**:
  - Derived from distinct `sensorId`s present in the fetched telemetry rows for that device.
  - Label: `sensorId` in `mono` font.
  - Meta: A subtle count chip (e.g., `12 rows`) aligning right.
  - Checkbox: Leaf node, controls visibility of this specific series.

**Indeterminate Checkbox State:**
- A parent node (Device or Category) must show a distinct "indeterminate" state (e.g., a dash icon `minus` inside the checkbox) if some, but not all, of its children are selected.

### 2. Time Range & Query Header
- Placed above the main content area (chart + table).
- Matches the existing compact, border + `bg-muted/30` aesthetic (`px-4 py-2 gap-4`).
- Keeps the existing time preset buttons (1h/6h/24h/7d) and the "Run Query" button. 
- *Note: the raw `topic` input is replaced or relegated, as the tree handles filtering.*

### 3. Results Area

#### Chart (Multi-Series)
- ECharts line chart overlaid with multiple series.
- **Color Strategy**: Use a categorical palette for the series lines. To ensure distinction, cycle through 10-15 distinct technical colors. Ensure lines are not too thick.
- **Legend**: Scrollable, positioned below the chart or pinned to the right. Should gracefully handle 10+ series without breaking the page layout.
- Data maps dynamically from the filtered rows.

#### Unified Table
- Placed directly below the chart.
- Retains existing strengths: column sort, global search, value operator filter, column visibility, CSV export, and pagination.
- Filtered identically to the chart based on the sidebar selection.

## Interaction Flow
1. **Initial Load**: Time preset defaults to `1h`. "Run Query" fetches all telemetry for the site within the 1h window. Tree populates using `device.list`, `deviceType.list`, and derived sensor IDs from the fetched rows.
2. **Filtering**: User checks/unchecks nodes in the sidebar. This triggers a pure React state update (no TRPC/backend call), re-filtering the `rows` array passed to the Chart and Table.
3. **Empty/Loading States**:
   - *Fetching*: Display existing "Loading..." skeleton or spinner.
   - *Unavailable*: Reuse the existing unavailable reasons (`unprovisioned`, `endpoint-missing`, `error`) in the main content area.
   - *No Selection*: If all tree nodes are unchecked, display a subtle empty state in the chart/table area: "Select a device or sensor from the catalog to view data."

## Design Specifications (Aesthetic)
- **Density**: Compact spacing (`gap-1`, `gap-2`, `px-2 py-1` for list items). 
- **Typography**: 
  - Standard UI text: `text-sm` and `text-xs` using Inter/sans.
  - Identifiers (`deviceKey`, `sensorId`): `font-mono text-xs`.
- **Colors & Borders**: 
  - Borders: Subdued, using standard `border` utility.
  - Backgrounds: Use `bg-muted/30` for control panels and `bg-background` for the primary work area.
- **Components**: Rely exclusively on existing `shadcn/ui` components (`Button`, `Input`, `Badge`, `Checkbox`, `ScrollArea`).

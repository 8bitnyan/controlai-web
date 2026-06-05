# Design System: Live Broker Log Redesign

## Overview
A 2-pane redesign of the Live Broker Log, splitting the view into a structural device hierarchy (Left Pane) and a flat, chronological feed (Right Pane). 

This redesign replaces the flat table to provide spatial context (parent-child relationships) and temporal control (live pause, time slicing), catering directly to the data-dense control plane philosophy of the `controlai-web` design system.

## 1. Overall Layout & Responsive Behavior

The component is rendered in two contexts:
1. **Dialog Popup (`max-w-3xl`)**: Invoked from the header.
2. **Page Context**: Full width on the `incoming` page.

**Layout Strategy**:
- Container: `flex flex-col md:flex-row h-[500px] md:h-[600px] border rounded-lg overflow-hidden bg-background`.
- Left Pane (Tree): Fixed width `w-64` (or `w-1/3` max) on desktop. Hidden or stacked via a toggle on narrow mobile screens (though control planes prioritize desktop). Right border `border-r`.
- Right Pane (Log): `flex-1 flex flex-col overflow-hidden`.
- Both panes have independent vertical scrolling (`overflow-y-auto`).

```mermaid
graph TD
    subgraph Container
        subgraph LeftPane[Left: Device Tree]
            ALL[전체 / All Node]
            GW[Gateway Node]
            CH[Child Node]
        end
        subgraph RightPane[Right: Log Feed]
            TB[Toolbar: Source, Time, Pause, Search]
            FEED[Chronological Rows]
        end
    end
    LeftPane -. "selects" .-> RightPane
```

## 2. Left Tree Pane (Hierarchy & Selection)

The left pane reconstructs the `DeviceTree` hierarchy, optimizing for horizontal space and selection semantics.

### Node Anatomy
- **Height**: Dense, `py-1.5 px-2`.
- **Indentation**: `paddingLeft: depth * 16 + 8`px.
- **Visuals**:
  - Expand/Collapse Chevron (invisible if leaf).
  - Live Dot: `<CircleDot className="text-emerald-500" />` if reading < 5s old, else `<CircleOff className="text-muted-foreground/30" />`.
  - Icon: `RadioTower` (gateway) or `Radio` (sensor).
  - Name: `font-medium text-sm`.
  - Firmware Pill: `text-[10px] bg-sky-500/10 text-sky-700`.
- **Exclusions**: Do NOT show live numerical readings or timestamps here (unlike `device-tree.tsx`). The goal is compact navigation, not value monitoring.

### Selection & Filtering State
- **"전체 / All" Root Node**: Pinned at the top. Selecting this clears the device filter, showing logs for all boards.
- **Selection Highlight**: The currently selected node receives a persistent subtle background (e.g., `bg-accent text-accent-foreground` or `bg-muted/60`).
- **Filter Semantics**: Clicking a node sets it as the active filter. 
  - If a Gateway is selected, the right pane shows events matching the Gateway's `clientId` OR any of its descendant's `hwid`s.
  - If a Child is selected, it shows only that Child's events.

## 3. Right Log Pane (Toolbar & Feed)

The chronological log that respects the left-pane selection.

### Toolbar Anatomy (Top of Right Pane)
A dense, multi-control flex row with `p-2 border-b bg-muted/20`.

1. **Source Toggle**: Segmented control or dropdown (All / Sim / Board).
2. **Time Range**: Dropdown (All / Last 1m / Last 5m). Filters based on `Date.now() - e.ts`.
3. **Live / Pause Toggle**: 
   - State = LIVE: Icon `Pause`, "일시정지".
   - State = PAUSED: Icon `Play`, "재개".
   - When paused, new events enter the store ring but are *not* rendered.
   - **Paused Banner**: If paused and new events accumulate, show a floating or embedded banner: `bg-amber-500/15 text-amber-700 px-2 py-1 text-xs rounded mb-2 mx-2`, "일시정지됨 (N개의 새 메시지 숨김)".
4. **Search Box**: `w-48` input, placeholder "이름, clientId 검색...". Filters by resolving name/id.

### Row Anatomy
Reuses the exact dense tabular structure of the existing `LiveBrokerLog`, with `resolveEventDevice` and `formatReadings`.
- Expandable chevron.
- Time (tabular-nums).
- msgType.
- Device (name + short hwid + firmware pill).
- Source (emerald for board, sky for sim).
- Readings (`formatReadings(e)` truncated).

Expanded state remains the same: topic, summary, readings json, piggybacked children json, and `<PayloadViewer>`.

## 4. Interaction States & Visual Tokens

Follow `.slash/design/DESIGN.md` conventions (subtle layering, compact spacing, semantic colors).

- **Selection**: `bg-muted/50 font-medium`.
- **Hover**: `hover:bg-muted/30`.
- **Stale/Fresh**: Emerald `text-emerald-500` for < 5s, muted `text-muted-foreground/30` for > 5s.
- **Source Badges**: `bg-emerald-500/15 text-emerald-600` (board), `bg-sky-500/15 text-sky-600` (sim).
- **Empty States**:
  - No messages: "대기 중..." (Waiting).
  - No filter matches: "필터에 맞는 메시지 없음".
- **Scroll**: Use `max-h-full overflow-y-auto` so headers remain sticky.

## 5. Accessibility

- **Roles**: Use `role="tree"` for the left pane container, `role="treeitem"` for nodes.
- **Aria Labels**:
  - Chevron: "하위 디바이스 닫기" / "열기"
  - Play/Pause: "로그 갱신 재개" / "로그 갱신 일시정지"
- **Focus**: Ensure input search box has clear focus ring (`focus-visible:ring-1`).

## 6. Implementation Notes for Coder

- **Reuse**: 
  - `resolveEventDevice` and `formatReadings` from the current `brokers/live-broker-log.tsx`.
  - Hierarchy generation logic (`childrenByParent` synthesis using `trpc.device.list` and `trpc.incomingDevice.listForSiteGroup`) heavily mirrors `device-tree.tsx`.
  - Component wrapper (`max-w-3xl` Dialog popup) is already set up; just replace the contents of `LiveBrokerLog` and maintain its prop-less nature (reading `orgId`/`siteId` via `useParams()`).
- **Performance**:
  - The store provides a ring bounded at 500.
  - The right list updates via the existing 5Hz `THROTTLE_MS` logic.
  - **Pause Mechanics**: When `isPaused` is true, freeze the `rows` state array. Do NOT stop the `useLiveTelemetryStore.subscribe` ingestion; just skip calling `setTick` or capturing the new `getRawLog()` reverse array, and instead increment a `missedCount` state for the banner.
- **Filter Mapping**:
  - To filter events by Gateway: you must capture the Gateway's `clientId`/`realUuid` AND traverse `childrenByParent` to gather all child `realUuid`/`canvasNodeId`s into a `Set`. Use `Set.has(e.clientId)` in the filter loop.

```mermaid
flowchart LR
    S[useLiveTelemetryStore ring] --> |Throttle 5Hz| LOG_STATE
    LOG_STATE --> |Paused?| FREEZE{Freeze Array}
    FREEZE -- "No (LIVE)" --> RENDER
    FREEZE -- "Yes (PAUSE)" --> BANNER[Show 'N missed' Banner]
    
    TREE_CLICK[Tree Node Clicked] --> SEL_STATE[Set activeNodeId]
    SEL_STATE --> RESOLVE[Resolve descendant IDs]
    RESOLVE --> FILTER[Filter Event Row]
    FILTER --> RENDER
```

# Research: Multi-Tab Dashboard with react-grid-layout (v2.x) in Next.js 15 / React 19

**Date**: 2026-06-08

## Summary

Building a multi-tab dashboard with react-grid-layout v2.x requires careful coordination between tab state isolation, per-tab layout persistence, and handling the library's sensitivity to hidden containers (width measurement fails under `display:none`). The recommended approach uses a single `DashboardProvider` context holding `Record<TabId, Layout>` state, lazy-mounts each grid only on tab activation (using `visibility: hidden` + `position: absolute` instead of `display:none` to preserve width measurement), and debounces persistence writes. For Next.js 15 / React 19, the grid must be a `'use client'` component loaded via `next/dynamic` with `ssr: false` and a suspense fallback.

---

## 1. Data Model: Tabs + Per-Tab Layouts

### Recommended JSON Schema

Use a single top-level object keyed by tab ID. Each tab stores its own layout array plus metadata:

```typescript
// ---- types/dashboard.ts ----

export interface LayoutItem {
  i: string;       // widget instance ID (unique across the whole app)
  x: number;       // grid column position
  y: number;       // grid row position
  w: number;       // width in grid units
  h: number;       // height in grid units
  minW?: number;
  maxW?: number;
  minH?: number;
  maxH?: number;
  static?: boolean;
  isDraggable?: boolean;
  isResizable?: boolean;
}

export type Layout = LayoutItem[];

export interface TabConfig {
  id: string;
  label: string;
  icon?: string;
}

export interface DashboardSchema {
  version: 2;
  tabs: TabConfig[];
  layouts: Record<string, Layout>;       // keyed by tab.id
  widgetAssignments: Record<string, string[]>;  // tabId → widgetId[]
}
```

**Evidence** ([react-grid-layout README - LayoutItem interface](https://github.com/react-grid-layout/react-grid-layout/blob/master/README.md#layout-item)):
```typescript
interface LayoutItem {
  i: string;
  x: number;
  y: number;
  w: number;
  h: number;
  minW?: number;
  maxW?: number;
  minH?: number;
  maxH?: number;
  static?: boolean;
  isDraggable?: boolean;
  isResizable?: boolean;
  resizeHandles?: Array<"s" | "w" | "e" | "n" | "sw" | "nw" | "se" | "ne">;
}
```

### Why One-Layout-Per-Tab (Not Shared)

| Approach | Pros | Cons |
|----------|------|------|
| **One `Record<TabId, Layout>`** | Clean isolation, trivial load/save, independent undo per tab | Slightly larger payload (negligible) |
| **Single shared layout** | Smallest payload | Widget positions collide across tabs, complex resolution logic |
| **Single layout with y-offset per tab** | Single array | Fragile, requires manual offset math, breaks compaction |

**Recommendation**: One layout per tab via `Record<string, Layout>`. The payload is small (< 2 KB for 50 widgets) and the schema maps directly to how react-grid-layout consumes it.

### Persistence to Backend

```typescript
// ---- lib/dashboard-persistence.ts ----

const STORAGE_KEY = 'dashboard-state';

export async function saveDashboard(state: DashboardSchema): Promise<void> {
  // POST /api/dashboards/:id  with JSON body
  const res = await fetch('/api/dashboards/current', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(state),
  });
  if (!res.ok) throw new Error('Failed to save dashboard');
}

export async function loadDashboard(): Promise<DashboardSchema | null> {
  const res = await fetch('/api/dashboards/current');
  if (!res.ok) return null;
  return res.json();
}
```

---

## 2. react-grid-layout Gotchas with Tab Swapping

### 2.1 The Hidden-Container Width Problem

**Critical**: react-grid-layout requires an accurate container `width` prop to calculate grid positions. When a tab is hidden with `display: none`, the container reports `offsetWidth === 0`, causing all widgets to collapse to zero width or stack in a single column.

**Evidence** ([useContainerWidth source](https://github.com/react-grid-layout/react-grid-layout/blob/master/src/react/hooks/useContainerWidth.ts#L92-L107)):
```typescript
// The hook uses offsetWidth / contentRect.width — both return 0
// when the element (or any parent) has display: none.
observerRef.current = new ResizeObserver(entries => {
  const entry = entries[0];
  if (entry) {
    const newWidth = entry.contentRect.width;
    // newWidth === 0 when hidden!
    ...
  }
});
```

### 2.2 The Fix: `visibility: hidden` + `position: absolute` Instead of `display: none`

Instead of conditionally rendering the tab or using `display: none`, overlay inactive tabs off-screen while keeping them visible to the layout engine:

```typescript
// ---- components/TabPanel.tsx ----

'use client';

interface TabPanelProps {
  activeTab: string;
  tabId: string;
  children: React.ReactNode;
}

export function TabPanel({ activeTab, tabId, children }: TabPanelProps) {
  const isActive = activeTab === tabId;

  return (
    <div
      style={{
        // CRITICAL: visibility hidden + absolute position keeps the grid measurable
        visibility: isActive ? 'visible' : 'hidden',
        position: isActive ? 'relative' : 'absolute',
        // When hidden: take it out of flow so it doesn't affect the active tab's layout
        // When active: restore normal flow
        top: 0,
        left: isActive ? 'auto' : '-9999px',
        width: '100%',
        height: isActive ? 'auto' : '0',
        overflow: 'hidden',
        zIndex: isActive ? 1 : -1,
      }}
    >
      {children}
    </div>
  );
}
```

**Alternative**: Mount grids lazily (only render when tab becomes active for the first time) and keep them mounted with `display: none` — but then you must also keep a width ref that remeasures on tab switch:

```typescript
// Re-measure width when tab becomes active after being hidden
useEffect(() => {
  if (isActive) {
    // Small delay to allow the browser to compute layout before RGL measures
    requestAnimationFrame(() => {
      measureWidth(); // from useContainerWidth hook
    });
  }
}, [isActive, measureWidth]);
```

**Evidence** ([GitHub discussion #2137](https://github.com/react-grid-layout/react-grid-layout/discussions/2137)): A user reports width collapse when using `measureBeforeMount` with hidden containers. The recommended workaround is a custom ResizeObserver that re-measures when the container becomes visible.

### 2.3 Key Remounting and Grid State Reset

Use stable keys per grid instance (not the tab ID alone) to avoid React unmounting/remounting the grid on every tab switch:

```typescript
// Bad: remounts entire grid on tab switch
{activeTab === 'tab1' && <DashboardGrid tabId="tab1" />}

// Good: keeps all grids mounted, only hides them
<TabPanel activeTab={activeTab} tabId="tab1">
  <DashboardGrid tabId="tab1" />
</TabPanel>
```

If you must lazy-mount (performance reason), use a persisted map of mounted tabs:

```typescript
const [mountedTabs, setMountedTabs] = useState<Set<string>>(new Set(['default']));

const activateTab = (tabId: string) => {
  setActiveTab(tabId);
  setMountedTabs(prev => new Set(prev).add(tabId));
};
```

---

## 3. Drag/Resize + Edit Mode Toggle + Debounced Persistence

### 3.1 Edit Mode Pattern

```typescript
// ---- components/DashboardGrid.tsx ----

'use client';

import { useState, useCallback, useMemo } from 'react';
import ReactGridLayout, { useContainerWidth } from 'react-grid-layout';
import { useDebouncedCallback } from 'use-debounce';

interface DashboardGridProps {
  tabId: string;
  layout: LayoutItem[];
  isEditMode: boolean;
  onLayoutChange: (tabId: string, newLayout: LayoutItem[]) => void;
}

export function DashboardGrid({ tabId, layout, isEditMode, onLayoutChange }: DashboardGridProps) {
  const { width, containerRef, mounted } = useContainerWidth();

  // Debounce persistence to backend — 800ms after last interaction
  const debouncedSave = useDebouncedCallback(
    (newLayout: LayoutItem[]) => {
      onLayoutChange(tabId, newLayout);
    },
    800,
  );

  const handleLayoutChange = useCallback(
    (newLayout: LayoutItem[]) => {
      // Update local state immediately (fast UX)
      // Persist is debounced (avoids spamming the backend)
      debouncedSave(newLayout);
    },
    [debouncedSave],
  );

  const children = useMemo(
    () =>
      layout.map((item) => (
        <div key={item.i} className="widget-container">
          <WidgetContent widgetId={item.i} />
        </div>
      )),
    [layout],
  );

  if (!mounted) return <div ref={containerRef} className="grid-skeleton" />;

  return (
    <div ref={containerRef}>
      <ReactGridLayout
        width={width}
        layout={layout}
        gridConfig={{ cols: 12, rowHeight: 60 }}
        dragConfig={{ enabled: isEditMode }}
        resizeConfig={{ enabled: isEditMode }}
        onLayoutChange={handleLayoutChange}
        compactType="vertical"
      >
        {children}
      </ReactGridLayout>
    </div>
  );
}
```

### 3.2 State Architecture

```typescript
// ---- context/DashboardContext.tsx ----

'use client';

import { createContext, useContext, useState, useCallback, useEffect, useRef } from 'react';
import { DashboardSchema, Layout, LayoutItem } from '@/types/dashboard';
import { saveDashboard, loadDashboard } from '@/lib/dashboard-persistence';

interface DashboardContextValue {
  schema: DashboardSchema;
  activeTab: string;
  setActiveTab: (id: string) => void;
  isEditMode: boolean;
  toggleEditMode: () => void;
  updateLayout: (tabId: string, layout: Layout) => void;
  isDirty: boolean;
}

const DashboardContext = createContext<DashboardContextValue | null>(null);

export function DashboardProvider({ children, initialSchema }: { children: React.ReactNode; initialSchema: DashboardSchema }) {
  const [schema, setSchema] = useState<DashboardSchema>(initialSchema);
  const [activeTab, setActiveTab] = useState(initialSchema.tabs[0]?.id ?? '');
  const [isEditMode, setIsEditMode] = useState(false);
  const [isDirty, setIsDirty] = useState(false);
  const saveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const updateLayout = useCallback((tabId: string, layout: Layout) => {
    setSchema(prev => ({
      ...prev,
      layouts: { ...prev.layouts, [tabId]: layout },
    }));
    setIsDirty(true);
  }, []);

  // Auto-save with debounce
  useEffect(() => {
    if (!isDirty) return;

    if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);

    saveTimeoutRef.current = setTimeout(async () => {
      // Read current state from a ref to avoid stale closures
      setSchema(current => {
        saveDashboard(current);
        return current;
      });
      setIsDirty(false);
    }, 2000);

    return () => {
      if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
    };
  }, [isDirty]);

  // Save on page unload (tab close / navigation)
  useEffect(() => {
    const handleBeforeUnload = () => {
      if (isDirty) {
        // Use sendBeacon for reliable unload persistence
        navigator.sendBeacon('/api/dashboards/current', JSON.stringify(schema));
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isDirty, schema]);

  return (
    <DashboardContext.Provider value={{ schema, activeTab, setActiveTab, isEditMode, toggleEditMode: () => setIsEditMode(v => !v), updateLayout, isDirty }}>
      {children}
    </DashboardContext.Provider>
  );
}
```

### 3.3 Toggle Edit Mode

```tsx
// ---- components/EditModeToggle.tsx ----

'use client';

export function EditModeToggle() {
  const { isEditMode, toggleEditMode } = useDashboard();

  return (
    <button
      onClick={toggleEditMode}
      data-active={isEditMode}
      className="edit-mode-toggle"
    >
      {isEditMode ? 'Done Editing' : 'Edit Layout'}
    </button>
  );
}
```

When edit mode is off (`isEditMode: false`), the `dragConfig.enabled` and `resizeConfig.enabled` become `false`, effectively locking widgets in place.

---

## 4. Performance: Active-Only Render vs Keep-Alive

| Strategy | Memory | CPU on Tab Switch | Width Measurement | Use Case |
|----------|--------|-------------------|-------------------|----------|
| **Always render all tabs** (hidden) | Higher (all widgets mounted) | Instant, no re-mount | Works with `visibility:hidden` | < 5 tabs, < 20 widgets each |
| **Lazy mount + keep alive** | Medium (previously mounted remain) | Fast re-show | Works with `visibility:hidden` | Most apps (recommended) |
| **Active tab only** (unmount others) | Lowest | Slow (full re-mount, data re-fetch) | N/A | Mobile, resource-constrained |
| **Virtualized** (windowed widgets) | Lowest | Fast | Requires extra infra | 100+ widgets per tab |

**Recommended**: Lazy mount + keep alive. First-visit tabs mount their grid once; subsequent tab switches just toggle `visibility`. This avoids the re-measurement glitch and gives instant switching.

```typescript
// ---- hooks/useTabMounting.ts ----

'use client';

import { useState, useCallback } from 'react';

export function useTabMounting(initialTab: string) {
  const [everActivated, setEverActivated] = useState<Set<string>>(() => new Set([initialTab]));

  const activate = useCallback((tabId: string) => {
    setEverActivated(prev => {
      if (prev.has(tabId)) return prev;
      return new Set(prev).add(tabId);
    });
  }, []);

  const hasEverActivated = useCallback(
    (tabId: string) => everActivated.has(tabId),
    [everActivated],
  );

  return { activate, hasEverActivated };
}
```

### Memoize Children for Performance

**Evidence** ([react-grid-layout README - Performance](https://github.com/react-grid-layout/react-grid-layout/blob/master/README.md#performance)):
```typescript
// The grid compares children by reference. Memoize them for better performance.
function MyGrid({ count, width }) {
  const children = useMemo(() => {
    return Array.from({ length: count }, (_, i) => (
      <div key={i} data-grid={{ x: i % 12, y: Math.floor(i / 12), w: 1, h: 1 }} />
    ));
  }, [count]);

  return (
    <ReactGridLayout width={width} gridConfig={{ cols: 12 }}>
      {children}
    </ReactGridLayout>
  );
}
```

### Fast Compactors for Large Layouts

**Evidence** ([react-grid-layout extras - fast compactors](https://github.com/react-grid-layout/react-grid-layout/blob/master/README.md#fast-compactors)): For 200+ items, the standard O(n²) compactor becomes slow. Use `fastVerticalCompactor` (O(n log n)):

```typescript
import { fastVerticalCompactor } from "react-grid-layout/extras";

<ReactGridLayout
  compactor={fastVerticalCompactor}
  layout={layout}
  width={width}
/>;
```

Performance benchmarks from the repo:
| Items | Standard Vertical | Fast Vertical | Speedup |
|-------|-------------------|---------------|---------|
| 50    | 112 µs           | 19 µs        | 6x      |
| 200   | 821 µs           | 51 µs        | 16x     |
| 500   | 5.7 ms           | 129 µs       | 45x     |

---

## 5. Next.js 15 / React 19 Considerations

### 5.1 `'use client'` Directive

react-grid-layout uses DOM APIs (`ResizeObserver`, `offsetWidth`, mouse events) and cannot be server-rendered. Every component that imports it must be marked `'use client'`.

### 5.2 Dynamic Import with `ssr: false`

**Evidence** ([Next.js docs - dynamic imports with no SSR](https://nextjs.org/docs/pages/guides/lazy-loading#with-no-ssr)):
```tsx
// ---- components/dashboard/DashboardGridWrapper.tsx ----

'use client';

import dynamic from 'next/dynamic';
import { Skeleton } from '@/components/ui/skeleton';

export const DashboardGrid = dynamic(
  () => import('./DashboardGrid').then((mod) => mod.DashboardGrid),
  {
    ssr: false,
    loading: () => (
      <div className="grid-skeleton" style={{ height: 600 }}>
        <Skeleton className="h-full w-full" />
      </div>
    ),
  },
);
```

### 5.3 Page Composition (Server + Client)

Use a Server Component for the page shell to fetch the dashboard schema, then pass it down to a Client boundary:

```tsx
// ---- app/dashboard/page.tsx ----

import { DashboardProvider } from '@/context/DashboardContext';
import { loadDashboard } from '@/lib/dashboard-persistence';
import { DashboardShell } from './DashboardShell';

// Server Component — fetches data, sends to client
export default async function DashboardPage() {
  const schema = await loadDashboard();

  if (!schema) {
    return <DashboardEmptyState />;
  }

  return (
    <DashboardProvider initialSchema={schema}>
      <DashboardShell />
    </DashboardProvider>
  );
}
```

```tsx
// ---- app/dashboard/DashboardShell.tsx ----

'use client';

import { DashboardTabs } from './DashboardTabs';
import { TabPanel } from './TabPanel';
import { DashboardGrid } from './DashboardGrid';
import { EditModeToggle } from './EditModeToggle';
import { useDashboard } from '@/context/DashboardContext';
import { useTabMounting } from '@/hooks/useTabMounting';

export function DashboardShell() {
  const { schema, activeTab, setActiveTab, isEditMode, updateLayout } = useDashboard();
  const { activate, hasEverActivated } = useTabMounting(schema.tabs[0]?.id ?? '');

  const handleTabChange = (tabId: string) => {
    setActiveTab(tabId);
    activate(tabId);
  };

  return (
    <div className="dashboard-shell">
      <div className="dashboard-toolbar">
        <DashboardTabs
          tabs={schema.tabs}
          activeTab={activeTab}
          onTabChange={handleTabChange}
        />
        <EditModeToggle />
      </div>

      <div className="dashboard-grid-area">
        {schema.tabs.map((tab) =>
          hasEverActivated(tab.id) ? (
            <TabPanel key={tab.id} activeTab={activeTab} tabId={tab.id}>
              <DashboardGrid
                tabId={tab.id}
                layout={schema.layouts[tab.id] ?? []}
                isEditMode={isEditMode}
                onLayoutChange={updateLayout}
              />
            </TabPanel>
          ) : null,
        )}
      </div>
    </div>
  );
}
```

### 5.4 CSS Imports

Import the required stylesheets in your layout or Client entry:

```tsx
// ---- app/layout.tsx ----
import 'react-grid-layout/css/styles.css';
import 'react-resizable/css/styles.css';
// (these are global CSS, import in layout is fine)
```

Or import them within the dynamic component if you prefer:

```tsx
// ---- components/dashboard/DashboardGrid.tsx ----
import 'react-grid-layout/css/styles.css';
import 'react-resizable/css/styles.css';
```

### 5.5 React 19 Compatibility

react-grid-layout v2.2.x works with React 18+. React 19 should be compatible since v2 has already removed `flushSync` usage and uses standard React 18+ APIs (the library was rewritten in v2 to eliminate the React 18 batch warning). For React 19's upcoming concurrent features, ensure you test that dragging/resizing feels smooth under heavy rendering — the library's use of `useContainerWidth` with `requestAnimationFrame` (instead of synchronous measurement) helps here.

**Evidence** ([React 18 support in v2.0.0 changelog](https://github.com/react-grid-layout/react-grid-layout/releases)):
> Full React 18 support. The library now works seamlessly with React 18's automatic batching without any flushSync warnings. Removed flushSync usage from drag and resize handlers.

---

## 6. Complete Page Composition Flow

```
┌─────────────────────────────────────────────────────┐
│                   app/dashboard/page.tsx             │
│              (Server Component — fetches data)       │
├─────────────────────────────────────────────────────┤
│  <DashboardProvider initialSchema={schema}>         │
│    <DashboardShell />  ──── 'use client'             │
│  </DashboardProvider>                                │
└─────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────┐
│              DashboardShell (client)                 │
├─────────────────────────────────────────────────────┤
│  ┌──────────────────┐  ┌─────────────────────────┐  │
│  │  DashboardTabs   │  │  EditModeToggle          │  │
│  │  (tab switcher)  │  │  (lock/unlock widgets)   │  │
│  └──────────────────┘  └─────────────────────────┘  │
│                                                      │
│  ┌─────────────────────────────────────────────────┐│
│  │  TabPanel tabId="overview"                       ││
│  │  ┌─────────────────────────────────────────────┐││
│  │  │  DashboardGrid (dynamic, ssr:false)          │││
│  │  │  ├─ useContainerWidth()                      │││
│  │  │  ├─ ReactGridLayout (v2)                     │││
│  │  │  │  └─ Widget × N (memoized)                 │││
│  │  │  └─ onLayoutChange → debounced save           │││
│  │  └─────────────────────────────────────────────┘││
│  └─────────────────────────────────────────────────┘│
│  ┌─────────────────────────────────────────────────┐│
│  │  TabPanel tabId="analytics" (hidden, measurable) ││
│  └─────────────────────────────────────────────────┘│
└─────────────────────────────────────────────────────┘
```

---

## Key Recommendations Summary

1. **Data model**: `Record<TabId, Layout>` inside a single `DashboardSchema` object with a `version` field for migration
2. **Hidden grids**: Use `visibility: hidden` + `position: absolute` — never `display: none` — to preserve `ResizeObserver` measurements
3. **Tab switching**: Lazy-mount + keep-alive pattern; mount on first visit, keep mounted but hidden afterward
4. **Edit mode**: Toggle `dragConfig.enabled` / `resizeConfig.enabled` — no need to re-mount or swap components
5. **Persistence**: Debounce `onLayoutChange` (800ms) to backend; `beforeunload` handler for edge cases; `navigator.sendBeacon` for reliability
6. **Next.js SSR**: `dynamic(() => import(...), { ssr: false })` with a skeleton fallback
7. **Performance**: Memoize children array; `useDebouncedCallback` for saves; consider fast compactors for 200+ widgets
8. **CSS**: Import `react-grid-layout/css/styles.css` and `react-resizable/css/styles.css` at the layout level

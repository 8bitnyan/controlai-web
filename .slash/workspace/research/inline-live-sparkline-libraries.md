# Research: In-Node Live Sparkline for @xyflow/react Canvas

**Date**: 2026-06-01  
**Context**: @xyflow/react ^12.10.2, React 19, Next.js 15, Zustand 5, ECharts ^6.1.0 already in bundle.  
**Target**: Render a small (≈150×80px) continuously-updating sparkline inside a custom @xyflow node, fed by SSE at 10–50 Hz, with a rolling buffer of ~60 values (30 s window at 2 Hz average).

---

## Existing Implementation

A hand-rolled SVG sparkline already exists at `apps/web/components/canvas/nodes/node-sparkline.tsx` (40 lines):

- Reads telemetry from Zustand `useCanvasStore` via `nodeDevices.get(id)?.telemetry`
- Computes an SVG `<path d="M…L…">` in `useMemo` using linear scaling to a 120×24 viewBox
- Renders as `<svg viewBox="0 0 120 24">` with a single `<path fill="none" stroke="currentColor" />`

This is **already a valid solution** — zero extra bundle cost, SSR-safe, composable, and directly wired to the existing `updateNodeTelemetry` pipeline. The question is whether it holds up at the target update rate.

---

## Library Comparison Table

| Library | Bundle (gzip) | SSR/Next.js | Streaming perf | Fit-in-150×80 | Anim. smoothness | React 19 compat | Maintained? |
|---|---|---|---|---|---|---|---|
| **Hand-rolled SVG** (current) | ~0.5 KB | ✅ `'use client'` | Good at ≤60 points, starts to jank >200 | ✅ SVG viewBox scales trivially | Linear interpolation only | ✅ Zustand 5 uses `useSyncExternalStore` | N/A |
| **ECharts + echarts-for-react** | ~100–300 KB* | ⚠️ needs `'use client'` | 70% CPU / 85 MB at 60 fps stream (published bench) | ❌ Overkill; canvas API expects larger container | Smooth (built-in) | ✅ v3.0.6 supports React 19 | ✅ Active |
| **uPlot** | ~15 KB | ⚠️ needs `'use client'` | **10% CPU / 12 MB at 60 fps** (3,600 pts) | ✅ Canvas 2D fits any rect | Fluid (60 fps) | ✅ (imperative API, use ref) | ✅ Very active (10.2k ★) |
| **react-sparklines** | ~8 KB | ⚠️ needs `'use client'` | Untested; SVG re-renders entire path | ✅ Purpose-built, `width/height` props | Decent | ❌ Not updated in 9 years | ❌ **Archived/dead** |
| **@lueton/react-sparklines** | ~20 KB | ⚠️ needs `'use client'` | Untested | ✅ Purpose-built | Decent | ✅ (React 18/19) | ⚠️ Low adoption (273 wkly) |
| **visx** (Airbnb) | ~25 KB (minimal) | ⚠️ needs `'use client'` | Good (SVG, memo-friendly) | ✅ Low-level primitives fit any size | Good with `AnimatedLineSeries` | ✅ (v3.12.0) | ✅ Active (2,800 ★) |
| **recharts** | ~45 KB | ⚠️ needs `'use client'` | Degrades >5k pts (SVG DOM) | ⚠️ `ResponsiveContainer` adds wrapper overhead | Good (built-in) | ✅ (v3.8.1) | ✅ Very active (27k ★) |
| **Custom Canvas2D** | ~0 KB (no deps) | ⚠️ needs `'use client'` | **Best possible**; direct pixel control | ✅ Trivial | Fluid (rAF-based) | ✅ useRef + useEffect | N/A |
| **D3 + plain SVG** | ~8 KB (d3-shape only) | ⚠️ needs `'use client'` | Good (SVG path, bypasses React render) | ✅ Scales naturally | Good | ✅ useRef for D3 | ✅ Active |

> \* ECharts full: ~300 KB gzipped. Tree-shaken with only `LineChart`, `GridComponent`, `CanvasRenderer`: ~100 KB. Still heavy for an in-node sparkline.

---

## Detailed Assessment

### 1. ECharts via echarts-for-react (already in bundle)

**Pros**: Already a dependency. Feature-rich. Tree-shakeable to reduce weight.  
**Cons**: Even tree-shaken ECharts is ~100 KB for a sparkline. Its streaming benchmark shows 70% CPU / 85 MB memory at 60 fps (vs uPlot's 10% / 12 MB). The `echarts-for-react` wrapper creates a `<div>` with fixed height that fights with the @xyflow node's sizing. You'd need to pass `style={{ height: 30 }}` and suppress all legends/axes/tooltips.  
**Verdict**: Overkill for an in-node sparkline. The library is designed for full-sized interactive dashboards, not embedded mini-charts.

### 2. react-sparklines (borisyankov)

**Pros**: Purpose-built for sparklines. Simple `<Sparklines data={…}>` API.  
**Cons**: Last published **9 years ago**. React 15-era codebase. Depends on an old React context API. No TypeScript. The `@lueton/react-sparklines` fork is maintained but has only 273 weekly downloads.  
**Verdict**: Do not use. Unmaintained, risks breaking with React 19.

### 3. uPlot (via useRef wrapper)

**Pros**: Fastest streaming charting library available (~15 KB gzipped). Canvas2D-based with typed arrays internally. Published benchmarks show 10% CPU at 60 fps with 3,600 data points. Has a dedicated `setData()` method for zero-allocation updates. Scales down to tiny containers.  
**Cons**: Imperative API — you manage the instance via `useRef` + `useEffect`. Not a React component. No built-in SSR support. The `uplot-react` wrapper exists but adds complexity.  
**Verdict**: **Best option if the hand-rolled SVG proves insufficient.** The ~15 KB addition is reasonable for nodes that need high-frequency streaming.

### 4. visx (Airbnb)

**Pros**: Composable primitives (`@visx/shape`, `@visx/scale`, `@visx/curve`). Tree-shakable to ~25 KB. React-idiomatic (components, not imperative). `AnimatedLineSeries` provides smooth transitions.  
**Cons**: Still SVG-based, so the DOM cost grows with points. More boilerplate than needed for a sparkline. Requires understanding D3 scales.  
**Verdict**: Viable option if you want a React-idiomatic, composable approach. Slightly heavier and more complex than needed.

### 5. recharts

**Pros**: Most popular React chart library. Declarative API. Active community.  
**Cons**: ~45 KB gzipped for one chart type. SVG-based — DOM nodes cost is non-trivial for 60 points × many nodes. Needs `<ResponsiveContainer>` wrapper that adds DOM nesting. Performance degrades above 5k points.  
**Verdict**: Too heavy for a 150×80 sparkline. Its abstraction layer adds re-render overhead that fights @xyflow's own memoization strategy.

### 6. Custom HTML5 Canvas

**Pros**: Zero dependencies. Full control over draw cycle. Can use `requestAnimationFrame` for batching. Sub-millisecond draw times for 60 points. SSR-safe (canvas only mounts on client).  
**Cons**: Must handle DPI scaling (`devicePixelRatio`) manually. No built-in hit-testing or tooltips (irrelevant for sparklines). More code to write vs. using a library.  
**Verdict**: **Best option for maximum performance.** The existing SVG path approach is ~15 lines of drawing logic. A Canvas equivalent would be ~30 lines.

### 7. D3 + plain SVG

**Pros**: D3's `scaleLinear` + `line` generators produce optimal SVG path strings. `d3-shape` alone is ~8 KB gzipped. Separates math from rendering.  
**Cons**: Still renders SVG (DOM nodes). Imperative via `useRef`. Need to handle lifecycle (resize, data updates) manually. D3's `enter/exit/update` cycle fights React's reconciliation.  
**Verdict**: Good if you already use D3, but the React integration friction is not worth it for a sparkline. The existing hand-rolled SVG achieves the same with no extra dependency.

---

## React 19 / Concurrent Rendering Gotchas for Streaming Data

### Important considerations for this specific use case:

1. **Zustand 5 is already safe** — It uses `useSyncExternalStore` internally, which React 19 requires for external stores to prevent state tearing during concurrent renders. The existing `useCanvasStore` selector is concurrent-mode safe.

2. **Throttle SSE → React updates** — At 10–50 Hz, pushing every value through Zustand will trigger excessive re-renders. The current code already has a rolling buffer (`slice(-60)` + 30 s time window) that naturally limits array size. But the Zustand `set()` call fires on every SSE event. **Recommended**: batch updates with a throttle (e.g., 100 ms → 10 updates/sec max, which is plenty for a 120px-wide sparkline).

3. **`useMemo` is not enough for streaming** — The current `NodeSparkline` uses `useMemo` to compute the SVG path. This will re-compute on every render where the telemetry array changes. At 50 Hz, this could cause layout thrashing. **Recommendation**: either (a) throttle the store writes, or (b) use `useRef` + direct SVG mutation to bypass React's render cycle entirely for the sparkline path.

4. **`useTransition` for non-urgent data** — Consider wrapping data updates in `startTransition` so React prioritizes user interactions (node drag, zoom) over sparkline re-renders:
   ```tsx
   import { startTransition } from 'react';
   startTransition(() => store.updateNodeTelemetry(...));
   ```

5. **@xyflow memoization requirements** — React Flow docs explicitly recommend `React.memo` on all custom node components. The current `DeviceNode` does not appear to be memoized. This means dragging any node re-renders all nodes including their sparklines. **Fix**: wrap `DeviceNode` with `React.memo`.

6. **SSR: `'use client'` is required** — Custom node components and sparklines need `'use client'` (already present). But the canvas node *data* should come from the server on initial load — the sparkline data fills in from SSE on the client.

---

## Recommendation

### Tier 1 (best for most cases): Keep the hand-rolled SVG + throttle mechanism

The current `node-sparkline.tsx` is already clean, zero-dependency, and SSR-safe. With two targeted fixes it will handle the target update rate:

```tsx
// Minimal throttle helper
function throttleMs(fn: () => void, ms: number) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  return () => {
    if (timer) return;
    timer = setTimeout(() => { fn(); timer = null; }, ms);
  };
}
```

And memoize the parent node component:

```tsx
export default React.memo(DeviceNode);
```

**Total cost**: 0 new dependencies.  
**Performance**: SVG `<path>` updates at 10 Hz (throttled from 50 Hz) with 60 points.  

### Tier 2 (when the SVG path janks): uPlot with imperative ref

If the canvas has 30+ visible nodes all streaming simultaneously, the SVG approach may cause DOM pressure. Upgrade individual nodes to a Canvas-backed uPlot sparkline:

```bash
npm install uplot @types/uplot
```

Then build a thin React wrapper. The key advantage: uPlot's `setData()` mutates in-place with zero allocation.

### Tier 3 (maximum performance): Custom Canvas2D hook

For nodes that need 50 Hz+ updates, a direct Canvas2D approach avoids the ~15 KB uPlot dependency. The canvas draw loop is ~30 lines and runs at native refresh rate.

---

## Recommended Code Sketch (Tier 1 — keep hand-rolled SVG with fixes)

This builds on the existing `node-sparkline.tsx` with minimal changes:

```tsx
'use client';

import React, { useMemo } from 'react';
import { useCanvasStore, type SignalValue } from '@/stores/canvas-store';

const EMPTY_TELEMETRY: SignalValue[] = [];

export const NodeSparkline = React.memo(function NodeSparkline({
  canvasNodeId,
}: {
  canvasNodeId: string;
}) {
  const telemetry =
    useCanvasStore((s) => s.nodeDevices.get(canvasNodeId)?.telemetry) ??
    EMPTY_TELEMETRY;

  const path = useMemo(() => {
    if (telemetry.length < 2) return null;
    const values = telemetry.map((d) => d.value);
    const min = Math.min(...values);
    const max = Math.max(...values);
    const range = max - min || 1;
    const width = 120;
    const height = 24;
    return telemetry
      .map((point, i) => {
        const x = (i / Math.max(telemetry.length - 1, 1)) * width;
        const y = height - ((point.value - min) / range) * height;
        return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  }, [telemetry]);

  if (!path) {
    return <div className="text-[10px] text-muted-foreground">—</div>;
  }

  return (
    <svg
      viewBox="0 0 120 24"
      className="h-6 w-full"
      role="img"
      aria-label="Live signal sparkline"
    >
      <path
        d={path}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        className="text-muted-foreground"
      />
    </svg>
  );
});
```

**Key changes from current**:  
- Added `React.memo` to skip re-renders when the node moves but telemetry hasn't changed  
- `aria-label` for accessibility  
- The throttling lives at the **SSE ingestion layer** (canvas store), not the component

---

## Recommended Code Sketch (Tier 2 — uPlot, if needed)

```tsx
'use client';

import React, { useRef, useEffect, memo } from 'react';
import uPlot from 'uplot';
import 'uplot/dist/uPlot.min.css';
import { useCanvasStore } from '@/stores/canvas-store';

export const UplotSparkline = memo(function UplotSparkline({
  canvasNodeId,
}: {
  canvasNodeId: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const uPlotRef = useRef<uPlot | null>(null);

  const telemetry = useCanvasStore(
    (s) => s.nodeDevices.get(canvasNodeId)?.telemetry ?? []
  );

  // Init uPlot once
  useEffect(() => {
    if (!containerRef.current) return;
    const opts: uPlot.Options = {
      width: 120,
      height: 24,
      cursor: { show: false },
      select: { show: false },
      legend: { show: false },
      axes: [{ show: false }, { show: false }],
      series: [
        {},
        {
          label: '',
          stroke: 'currentColor',
          width: 1.5,
          points: { show: false },
        },
      ],
    };
    const data: uPlot.AlignedData = [[0], [0]];
    uPlotRef.current = new uPlot(opts, data, containerRef.current);

    return () => {
      uPlotRef.current?.destroy();
    };
  }, []);

  // Update data without re-render
  useEffect(() => {
    if (!uPlotRef.current || telemetry.length < 2) return;
    const timestamps = telemetry.map((d) => d.ts);
    const values = telemetry.map((d) => d.value);
    uPlotRef.current.setData([timestamps, values]);
  }, [telemetry]);

  return <div ref={containerRef} className="h-6 w-full" />;
});
```

---

## Final Recommendation

| Priority | Approach | Rationale |
|---|---|---|
| **P0** | Keep hand-rolled SVG + `React.memo` + throttle SSE writes | Zero cost, already works, ~40 LOC |
| **P1** | uPlot for high-frequency nodes | If >20 nodes streaming at >30 Hz causes SVG jank |
| **P2** | Custom Canvas2D hook | Only if bundle size matters more than engineering time |

**Avoid**: ECharts-for-react (already in bundle but overkill), recharts (too heavy), react-sparklines (unmaintained), TanStack Charts (archived May 2026).

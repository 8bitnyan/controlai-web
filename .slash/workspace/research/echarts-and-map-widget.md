# Research: ECharts in Next.js 15 / React 19 & Pluggable Map Widget

**Date**: 2026-06-08

## Summary

Two independent research tracks: (A) Best practices for using ECharts 6 with `echarts-for-react` 3 inside resizable `react-grid-layout` cells—covering resize handling, SSR avoidance, real-time performance, and CSS-variable theming; (B) A clean abstraction for a swappable map widget, comparing Leaflet, MapLibre GL, Google Maps, and Mapbox, with a recommended provider-interface pattern.

---

# Part A — ECharts in React 19 / Next.js 15

## A1. SSR Handling: `'use client'` + Dynamic Import

ECharts depends on `window`, `document`, and canvas — it **cannot** be server-rendered. Two mandatory guards for Next.js App Router:

**1. Mark the chart component `'use client'`** — this opts the component tree out of RSC (React Server Components) at the boundary.

**2. Dynamically import with `ssr: false`** — Next.js lazy-loads the module only on the client.

```tsx
// components/charts/ClientChart.tsx
'use client';

import ReactECharts from 'echarts-for-react';
import type { EChartsOption } from 'echarts-for-react/lib/types';

export default function ClientChart({ option }: { option: EChartsOption }) {
  return <ReactECharts option={option} style={{ height: '100%', width: '100%' }} />;
}
```

```tsx
// app/dashboard/page.tsx
import dynamic from 'next/dynamic';

const ClientChart = dynamic(() => import('@/components/charts/ClientChart'), {
  ssr: false,
  loading: () => <div className="h-full w-full animate-pulse bg-muted rounded" />,
});

export default function DashboardPage() {
  return <ClientChart option={gaugeOption} />;
}
```

> **Next.js transpile requirement**: ECharts and zrender are CommonJS. In `next.config.js`:
> ```js
> transpilePackages: ['echarts', 'zrender'],
> ```
> Source: [echarts-for-react README](https://github.com/hustcc/echarts-for-react#readme)

## A2. Resize Handling for `react-grid-layout` Cells

### How `echarts-for-react` handles resize natively

`echarts-for-react` v3.0.6 uses the [`size-sensor`](https://github.com/hustcc/size-sensor) library (not `ResizeObserver`) to listen for element size changes. When `autoResize` is `true` (default), it binds a sensor on `componentDidMount` and calls `echartsInstance.resize({ width: 'auto', height: 'auto' })` on size changes.

**Evidence** from the core source ([`core.tsx` line 147-167](https://github.com/hustcc/echarts-for-react/blob/3e0b5ef1850c6b8a55e6a6fe6eaf3294b951592d/src/core.tsx#L147-L167)):
```tsx
private async renderNewEcharts() {
  const { onEvents, onChartReady, autoResize = true } = this.props;
  await this.initEchartsInstance();
  const echartsInstance = this.updateEChartsOption();
  this.bindEvents(echartsInstance, onEvents || {});
  if (isFunction(onChartReady)) onChartReady(echartsInstance);
  // 5. on resize
  if (this.ele && autoResize) {
    bind(this.ele, () => {
      this.resize();
    });
  }
}
```

The `resize()` method ([lines 234-253](https://github.com/hustcc/echarts-for-react/blob/3e0b5ef1850c6b8a55e6a6fe6eaf3294b951592d/src/core.tsx#L234-L253)):
```tsx
private resize() {
  const echartsInstance = this.getEchartsInstance();
  if (!this.isInitialResize) {
    try {
      echartsInstance.resize({
        width: 'auto',
        height: 'auto',
      });
    } catch (e) {
      console.warn(e);
    }
  }
  this.isInitialResize = false;
}
```

### Critical insights for `react-grid-layout`

1. **`size-sensor` works for element-level resize** — it polls `getBoundingClientRect()` via `requestAnimationFrame` under the hood, which handles grid cell resizes triggered by react-grid-layout's CSS transform/width changes.

2. **Default `height: 300`** — the component renders `<div style={{ height: 300 }}>`. For grid cells, always pass `style={{ height: '100%', width: '100%' }}` and ensure the parent grid cell has an explicit height (react-grid-layout sets inline styles, so this works).

3. **Initial resize skip** — the first resize is deliberately skipped to avoid cancelling initial chart animations. This is fine for grid layouts since the first render happens after mount.

4. **Grid resize events are NOT window.resize** — react-grid-layout resizes elements without triggering `window.resize`. The `size-sensor` / ResizeObserver approach is exactly what you need.

5. **Alternative: Use ResizeObserver directly** — if you find `size-sensor` unreliable, wrap the chart:
```tsx
'use client';
import { useEffect, useRef } from 'react';
import * as echarts from 'echarts';

export function ResizableChart({ option }: { option: any }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<echarts.ECharts>();

  useEffect(() => {
    if (!containerRef.current) return;
    chartRef.current = echarts.init(containerRef.current);
    const ro = new ResizeObserver(() => {
      chartRef.current?.resize();
    });
    ro.observe(containerRef.current);
    return () => {
      ro.disconnect();
      chartRef.current?.dispose();
    };
  }, []);

  useEffect(() => {
    chartRef.current?.setOption(option, { notMerge: true });
  }, [option]);

  return <div ref={containerRef} style={{ width: '100%', height: '100%' }} />;
}
```

## A3. Disposing Instances (Memory Leak Prevention)

`echarts-for-react` disposes on `componentWillUnmount` ([source line 89-91](https://github.com/hustcc/echarts-for-react/blob/3e0b5ef1850c6b8a55e6a6fe6eaf3294b951592d/src/core.tsx#L89-L91)):
```tsx
componentWillUnmount() {
  this.dispose();
}
```

The `dispose()` method ([lines 132-142](https://github.com/hustcc/echarts-for-react/blob/3e0b5ef1850c6b8a55e6a6fe6eaf3294b951592d/src/core.tsx#L132-L142)):
```tsx
private dispose() {
  if (this.ele) {
    try { clear(this.ele); } catch (e) { console.warn(e); }
    this.echarts.dispose(this.ele);
  }
}
```

This is critical for dashboard widgets that mount/unmount (e.g., tab switching, grid layout changes). **Always ensure dispose runs** — with `echarts-for-react`'s class component this happens automatically. For custom hooks, clean up in the `useEffect` return.

## A4. Performance: Real-Time Data Updates

For streaming data (WebSocket, Server-Sent Events, polling), the key flags are:

```tsx
<ReactECharts
  option={option}
  notMerge={true}       // ← CRITICAL: replaces all series, doesn't diff-merge
  lazyUpdate={true}     // ← batches multiple setOption calls into one render
/>
```

**Evidence from source** — these are passed directly to `echartsInstance.setOption` ([line 223](https://github.com/hustcc/echarts-for-react/blob/3e0b5ef1850c6b8a55e6a6fe6eaf3294b951592d/src/core.tsx#L223)):
```tsx
echartInstance.setOption(option, { notMerge, replaceMerge, lazyUpdate });
```

**Best practices for real-time performance**:

| Technique | Why | Code |
|-----------|-----|------|
| `notMerge: true` | Prevents ECharts from diff-joining old + new series, which is expensive for time-series with changing series count | `setOption(data, { notMerge: true })` |
| `lazyUpdate: true` | Batches rapid successive `setOption` calls into a single render cycle | `setOption(data, { lazyUpdate: true })` |
| Trim data window | Keep a fixed-length rolling window (e.g., 200 points) instead of appending forever | `data.push(newPoint); if (data.length > 200) data.shift()` |
| Throttle updates | Don't push every WebSocket message; sample at ~30fps max | `throttle(updateChart, 33)` |
| Disable animations | Skip transition animations during streaming | `animationDuration: 0, animationDurationUpdate: 0` |
| Use `replaceMerge` for series | If series count changes, use `replaceMerge: 'series'` | `setOption(data, { replaceMerge: 'series' })` |
| Downsample with LTTB | For >10K points, use Largest-Triangle-Three-Buckets algorithm before passing to ECharts | [ECharts built-in sampling](https://echarts.apache.org/en/option.html#series-line.sampling): `sampling: 'lttb'` |

**Example — real-time line chart with rolling window**:
```tsx
'use client';
import ReactECharts from 'echarts-for-react';
import { useRef, useCallback } from 'react';

const MAX_POINTS = 200;

export function RealtimeTimeSeries() {
  const dataRef = useRef<{ time: string; value: number }[]>([]);

  const getOption = useCallback(() => ({
    xAxis: { type: 'time' },
    yAxis: { type: 'value' },
    series: [{
      type: 'line',
      data: dataRef.current.map(d => [d.time, d.value]),
      sampling: 'lttb',
      animationDuration: 0,
      animationDurationUpdate: 0,
      areaStyle: { opacity: 0.15 },
    }],
    tooltip: { trigger: 'axis' },
  }), []);

  const addDataPoint = (value: number) => {
    dataRef.current.push({ time: new Date().toISOString(), value });
    if (dataRef.current.length > MAX_POINTS) dataRef.current.shift();
  };

  return (
    <ReactECharts
      option={getOption()}
      notMerge={true}
      lazyUpdate={true}
      style={{ height: '100%', width: '100%' }}
    />
  );
}
```

## A5. Gauge Chart Configuration

ECharts `gauge` series type supports radial and semi-circle gauges with threshold bands, pointer, and animated detail values.

```tsx
const gaugeOption = {
  series: [{
    type: 'gauge',
    startAngle: 180,           // semi-circle: 180 to 0
    endAngle: 0,
    min: 0,
    max: 100,
    splitNumber: 5,
    progress: {                // ECharts 5+: colored progress band
      show: true,
      width: 8,
    },
    axisLine: {
      lineStyle: {
        width: 8,
        color: [
          [0.3, '#22c55e'],    // green 0-30%
          [0.7, '#eab308'],    // yellow 30-70%
          [1, '#ef4444'],      // red 70-100%
        ],
      },
    },
    axisTick: { length: 6, lineStyle: { color: 'auto', width: 2 } },
    splitLine: { length: 12, lineStyle: { color: 'auto', width: 3 } },
    axisLabel: { fontSize: 11, distance: 20 },
    pointer: {
      length: '60%',
      width: 4,
      itemStyle: { color: 'auto' },
    },
    detail: {
      valueAnimation: true,    // ← animates the displayed number
      fontSize: 20,
      fontWeight: 'bold',
      offsetCenter: [0, '40%'],
      formatter: '{value}%',
    },
    data: [{ value: 67, name: 'CPU' }],
  }],
};
```

**Reference**: [ECharts gauge example](https://echarts.apache.org/examples/en/editor.html?c=gauge-grade) with multi-color axis bands and value animation.

## A6. Sparkline (Tiny Inline Chart) in ECharts

ECharts doesn't have a dedicated `sparkline` series type, but you can create sparklines by stripping all axes, labels, and tooltips, and using minimal styling:

```tsx
const sparklineOption = {
  grid: { left: 0, right: 0, top: 0, bottom: 0 },  // zero margins
  xAxis: { show: false, type: 'category' },
  yAxis: { show: false, type: 'value' },
  series: [{
    type: 'line',
    data: [3, 7, 2, 8, 5, 9, 4, 6],
    smooth: true,
    showSymbol: false,
    lineStyle: { width: 1.5 },
    areaStyle: { opacity: 0.1 },
    animationDuration: 300,
  }],
  tooltip: { show: false },   // no tooltip — tiny chart
};
```

Use a small container:
```tsx
<div style={{ width: 120, height: 32 }}>
  <ReactECharts option={sparklineOption} style={{ height: '100%', width: '100%' }} />
</div>
```

> **Alternative**: For truly tiny sparklines, consider an SVG-based approach (e.g., `react-sparklines` or a custom `<svg>` polyline) to avoid the ECharts bundle overhead for each cell. ECharts shines when interactive tooltips and responsive resizing matter.

## A7. Theming with CSS Variables

ECharts supports a `theme` prop on `ReactECharts`. The cleanest approach for CSS-variable-driven theming:

**1. Register a theme that reads CSS custom properties**:
```tsx
import * as echarts from 'echarts/core';
import { useTheme } from 'next-themes'; // or any CSS-variable approach

export function useEChartsTheme() {
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === 'dark';

  useEffect(() => {
    const style = getComputedStyle(document.documentElement);
    echarts.registerTheme('dashboard', {
      backgroundColor: 'transparent',
      textStyle: {
        color: style.getPropertyValue('--chart-text').trim() || '#333',
      },
      // ECharts 6+ supports direct palette via theme
      color: [
        style.getPropertyValue('--chart-color-1').trim() || '#5470c6',
        style.getPropertyValue('--chart-color-2').trim() || '#91cc75',
        style.getPropertyValue('--chart-color-3').trim() || '#fac858',
      ],
    });
  }, [isDark]);

  return 'dashboard';
}
```

**2. Use the theme on your chart**:
```tsx
function ThemedChart() {
  const theme = useEChartsTheme();
  return <ReactECharts option={option} theme={theme} />;
}
```

**3. CSS variables** (in your global CSS):
```css
:root {
  --chart-text: #1a1a2e;
  --chart-color-1: #5470c6;
  --chart-color-2: #91cc75;
  --chart-color-3: #fac858;
}

.dark {
  --chart-text: #e0e0e0;
  --chart-color-1: #6b8cff;
  --chart-color-2: #5fba7a;
  --chart-color-3: #facc15;
}
```

> **Note**: ECharts 6 introduced `darkMode` in the option object itself: `option.darkMode = true` auto-applies dark styling. But CSS variables give you design-system-level control.

## A8. Type-Safe ECharts Options

`echarts-for-react` v3.0.6 ships its own types. The `option` prop is typed as `any` to avoid version conflicts but you can overlay your own:

```bash
npm install -D @types/echarts
```

Or use the built-in re-export:
```tsx
import type { EChartsOption } from 'echarts-for-react/lib/types';
```

---

# Part B — Generic Pluggable Map Widget

## B1. Map Library Comparison

| Feature | **Leaflet** (`react-leaflet`) | **MapLibre GL JS** (`react-maplibre` / `react-map-gl`) | **Google Maps** (`@react-google-maps/api`) | **Mapbox GL JS** (`react-map-gl`) |
|---|---|---|---|---|
| **License** | BSD-2-Clause (open) | MIT (open) | Proprietary (pay-per-use) | Proprietary (requires Mapbox token) |
| **API key required?** | ❌ No (free OSM tiles) | ❌ No (free OSM/demo tiles) | ✅ Yes (billing required) | ✅ Yes (Mapbox token) |
| **~Bundle size** | 42 KB gzip | 180 KB gzip | 90 KB+ (dynamic) | ~200 KB gzip |
| **Rendering** | DOM (SVG/Canvas) | WebGL (GPU) | Canvas/WebGL | WebGL |
| **Vector tiles** | Via plugin (`maplibre-gl-leaflet`) | ✅ Native | ✅ Native | ✅ Native |
| **Raster tiles** | ✅ Native | ✅ Native | ✅ Native | ✅ Native |
| **3D / terrain** | ❌ No | ✅ Yes | ✅ Yes | ✅ Yes |
| **React integration** | `react-leaflet` v4 (stable) | `react-maplibre` (vis.gl) | `@react-google-maps/api` | `react-map-gl` (vis.gl) |
| **npm weekly downloads** (leaflet) | ~5M | ~2.6M | N/A | ~3.4M (mapbox-gl) |
| **Best for** | Simple markers, choropleth, low-bundle constraints, no API key | Modern vector maps, custom styling, performance, global use | Google ecosystem, Street View, Directions, Places | Vector maps + Mapbox Studio styling |
| **Korea-specific?** | No — works globally with OSM | No — works globally | Yes — has Korea data but requires key | No — works globally |

**Source**: [PkgPulse 2026 comparison](https://www.pkgpulse.com/guides/mapbox-vs-leaflet-vs-maplibre-interactive-maps-2026), [Geoapify library popularity 2026](https://www.geoapify.com/map-libraries-comparison-leaflet-vs-maplibre-gl-vs-openlayers-trends-and-statistics)

## B2. Recommended Default: react-leaflet + OpenStreetMap

**For your dashboard widget** use **`react-leaflet`** as the default provider because:

1. **No API key needed** — tiles from `https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png` work immediately.
2. **Lightweight** — ~42 KB gzip, which matters when every dashboard panel loads separately.
3. **Mature React integration** — `react-leaflet` v4 is stable with React 18/19.
4. **Simple marker + popup API** — maps directly to your "device/site markers with status colors and hover info windows" requirement.
5. **Portable** — works globally, not locked to Korea.
6. **Easy to swap later** — the provider pattern below abstracts Leaflet behind an interface, so swapping to Naver/Google/MapLibre requires changing only the provider implementation.

### react-leaflet in Next.js 15 — working setup

**Evidence from [XXL Steve blog](https://xxlsteve.net/blog/react-leaflet-on-next-15) and [StackOverflow](https://stackoverflow.com/questions/79320589/next-js-15-1-2-with-react-leaflet-5-0-0-rc-1-component-wont-load-tried-strict):**

**Step 1**: Install
```bash
npm install leaflet react-leaflet
npm install -D @types/leaflet
```

**Step 2**: Create the component (`components/map/LeafletMap.tsx`)
```tsx
'use client';

import { MapContainer, TileLayer, Marker, Popup } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import 'leaflet-defaulticon-compatibility/dist/leaflet-defaulticon-compatibility.css';
import 'leaflet-defaulticon-compatibility';
import type { LatLngExpression } from 'leaflet';

interface LeafletMapProps {
  center: LatLngExpression;
  zoom?: number;
  markers?: {
    position: LatLngExpression;
    status: 'online' | 'offline' | 'warning';
    label: string;
  }[];
}

const statusColors = {
  online: '#22c55e',
  offline: '#ef4444',
  warning: '#eab308',
};

export default function LeafletMap({ center, zoom = 13, markers = [] }: LeafletMapProps) {
  return (
    <MapContainer
      center={center}
      zoom={zoom}
      scrollWheelZoom={true}
      style={{ width: '100%', height: '100%' }}
    >
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      {markers.map((m, i) => (
        <Marker key={i} position={m.position}>
          <Popup>{m.label}</Popup>
        </Marker>
      ))}
    </MapContainer>
  );
}
```

**Step 3**: Dynamic import in page (`app/dashboard/page.tsx`)
```tsx
import dynamic from 'next/dynamic';

const MapWidget = dynamic(() => import('@/components/map/LeafletMap'), {
  ssr: false,
  loading: () => <div className="h-full w-full animate-pulse bg-muted" />,
});

export default function DashboardPage() {
  return (
    <div style={{ width: '100%', height: 400 }}>
      <MapWidget
        center={[37.5665, 126.978]}   // Seoul default
        markers={[
          { position: [37.5665, 126.978], status: 'online', label: 'Site A' },
        ]}
      />
    </div>
  );
}
```

> **Marker icon fix**: Leaflet's default marker icons break with bundlers. Solutions:
> - Use `leaflet-defaulticon-compatibility` package (cleanest)
> - Or manually import marker PNGs and set `L.Icon.Default.mergeOptions`

## B3. Provider Interface for Swappable Maps

The core idea: define a **thin abstraction layer** that all map providers implement, then wire the desired provider via React Context or a simple prop.

### The Interface

```tsx
// types/map-provider.ts

/** A single device/site marker on the map */
export interface MapMarker {
  id: string;
  latitude: number;
  longitude: number;
  status: 'online' | 'offline' | 'warning' | 'unknown';
  label: string;
  /** Optional: extra data for info window */
  detail?: Record<string, string | number>;
}

/** Props every map widget must accept */
export interface MapWidgetProps {
  center: { latitude: number; longitude: number };
  zoom?: number;
  markers: MapMarker[];
  onMarkerClick?: (marker: MapMarker) => void;
  className?: string;
  style?: React.CSSProperties;
}

/** The contract every provider component must satisfy */
export type MapWidgetComponent = React.ComponentType<MapWidgetProps>;
```

### The Provider Context

```tsx
// context/MapProvider.tsx
'use client';

import { createContext, useContext } from 'react';
import type { MapWidgetComponent } from '@/types/map-provider';
import { LeafletMap } from '@/components/map/LeafletMap';

const MapContext = createContext<MapWidgetComponent>(LeafletMap);

export function MapProvider({
  children,
  provider,
}: {
  children: React.ReactNode;
  provider?: MapWidgetComponent;
}) {
  const MapComponent = provider ?? LeafletMap;
  return <MapContext.Provider value={MapComponent}>{children}</MapContext.Provider>;
}

export function useMapWidget(): MapWidgetComponent {
  return useContext(MapContext);
}
```

### Usage in Dashboard

```tsx
// components/map/MapWidget.tsx
'use client';

import { useMapWidget } from '@/context/MapProvider';
import type { MapWidgetProps } from '@/types/map-provider';

export default function MapWidget(props: MapWidgetProps) {
  const MapComponent = useMapWidget();
  return <MapComponent {...props} />;
}
```

### Switching Providers

**Default: Leaflet** (`components/map/LeafletMap.tsx`) — as shown in B2 above.

**Naver Maps adapter example** (for Korea deployment):
```tsx
// components/map/NaverMap.tsx
'use client';

import { useEffect, useRef } from 'react';
import type { MapWidgetProps } from '@/types/map-provider';

export function NaverMap({ center, zoom = 13, markers, onMarkerClick }: MapWidgetProps) {
  const mapRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<any>(null);

  useEffect(() => {
    // Initialize Naver Maps
    const map = new naver.maps.Map(mapRef.current!, {
      center: new naver.maps.LatLng(center.latitude, center.longitude),
      zoom,
    });
    mapInstanceRef.current = map;

    // Add markers
    markers.forEach((m) => {
      const marker = new naver.maps.Marker({
        position: new naver.maps.LatLng(m.latitude, m.longitude),
        map,
        icon: { /* status color icon */ },
      });
      naver.maps.Event.addListener(marker, 'click', () => onMarkerClick?.(m));
    });

    return () => map.destroy();
  }, []);  // re-run when markers change in real impl

  return <div ref={mapRef} style={{ width: '100%', height: '100%' }} />;
}
```

**Wire it up**:
```tsx
// app/layout.tsx (or page-level)
import { MapProvider } from '@/context/MapProvider';
import { LeafletMap } from '@/components/map/LeafletMap';
// import { NaverMap } from '@/components/map/NaverMap';

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <MapProvider provider={LeafletMap}>   {/* ← Swap to NaverMap here */}
      {children}
    </MapProvider>
  );
}
```

### Alternative: Direct Prop (Simpler)

For a less architectural approach, just pass `provider` as a prop:

```tsx
interface MapWidgetWrapperProps extends MapWidgetProps {
  provider: MapWidgetComponent;
}
```

But context is better for dashboard-wide consistency (all map instances switch together).

## B4. Implementation Recommendations

| Need | Recommendation |
|------|---------------|
| **Default for global dashboard** | `react-leaflet` + OpenStreetMap tiles — zero-config, zero-cost |
| **High-density markers (500+)** | Switch to `react-maplibre` (WebGL rendering handles thousands of markers smoothly) |
| **Korea-only deployment** | Implement the `NaverMap` adapter; Naver has better Korea map data (detailed building outlines, Korean labels, addressing) |
| **If already paying for Google Maps** | Implement `@react-google-maps/api` adapter — but note billing |
| **Info windows on hover** | All providers support popups; react-leaflet's `<Popup>` is the simplest |
| **Status-colored markers** | All providers support custom icon/marker styling. Leaflet: `L.icon()` with SVG/divIcon |
| **Resize with grid cell** | Leaflet invalidates size on container resize: wrap with `ResizeObserver` → `map.invalidateSize()` |

## References

- [echarts-for-react source (v3.0.6)](https://github.com/hustcc/echarts-for-react/blob/master/src/core.tsx)
- [echarts-for-react npm README](https://www.npmjs.com/package/echarts-for-react)
- [ECharts gauge example](https://echarts.apache.org/examples/en/editor.html?c=gauge-grade)
- [ECharts time series + sampling](https://echarts.apache.org/en/option.html#series-line.sampling)
- [React-Leaflet with Next.js 15 guide](https://xxlsteve.net/blog/react-leaflet-on-next-15)
- [MapLibre GL JS docs](https://maplibre.org/maplibre-gl-js/docs/)
- [PkgPulse 2026 Map Libs comparison](https://www.pkgpulse.com/guides/mapbox-vs-leaflet-vs-maplibre-interactive-maps-2026)
- [Geoapify library popularity 2026](https://www.geoapify.com/map-libraries-comparison-leaflet-vs-maplibre-gl-vs-openlayers-trends-and-statistics)
- [vis.gl react-maplibre](https://visgl.github.io/react-maplibre/)

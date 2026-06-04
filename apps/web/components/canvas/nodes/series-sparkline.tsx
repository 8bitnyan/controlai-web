'use client';

import { useMemo } from 'react';
import type { SignalValue } from '@/stores/live-telemetry-store';

/**
 * Series-driven sparkline variant.
 *
 * Unlike NodeSparkline (which reads the canvas-store directly), this component
 * accepts a `series` prop so it can be used by surfaces that source data from
 * the live-telemetry store (floor-plan nodes, device-signal widget, etc.)
 * without introducing a canvas-store dependency.
 *
 * SVG math mirrors node-sparkline.tsx exactly:
 *   viewBox 0 0 120 24, y = 24 - ((v - min) / range) * 24
 */
export function SeriesSparkline({ series }: { series: SignalValue[] }) {
  const path = useMemo(() => {
    if (series.length < 2) return null;
    const values = series.map((d) => d.value);
    const min = Math.min(...values);
    const max = Math.max(...values);
    const range = max - min || 1;
    return series
      .map((point, i) => {
        const x = (i / Math.max(series.length - 1, 1)) * 120;
        const y = 24 - ((point.value - min) / range) * 24;
        return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  }, [series]);

  if (!path) {
    return <div className="text-[10px] text-muted-foreground">No signal yet</div>;
  }

  return (
    <svg viewBox="0 0 120 24" className="h-6 w-full">
      <path d={path} fill="none" stroke="currentColor" strokeWidth="1.5" className="text-muted-foreground" />
    </svg>
  );
}

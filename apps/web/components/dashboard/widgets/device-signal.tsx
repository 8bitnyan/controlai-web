'use client';

import React from 'react';
import type { WidgetConfig } from '@controlai-web/shared-types';
import { useLiveTelemetry } from '@/hooks/use-live-telemetry';
import { SeriesSparkline } from '@/components/canvas/nodes/series-sparkline';

interface DeviceSignalProps {
  widget: WidgetConfig;
}

/**
 * Device-signal dashboard widget.
 *
 * Reads `widget.bindingV2 = { deviceKey, metric? }` and displays the live
 * value + unit, a series sparkline, and a freshness indicator dot via
 * `useLiveTelemetry(deviceKey)`.
 *
 * Shows an unbound/empty state when no `deviceKey` is configured.
 */
export function DeviceSignal({ widget }: DeviceSignalProps) {
  const binding = widget.bindingV2;

  if (!binding) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-1 text-center text-muted-foreground">
        <span className="text-2xl">📡</span>
        <p className="text-xs">No device bound</p>
        <p className="text-[10px]">Edit widget config to set a deviceKey</p>
      </div>
    );
  }

  return <BoundDeviceSignal deviceKey={binding.deviceKey} metric={binding.metric} />;
}

/** Rendered when a deviceKey and metric are present — isolates the live-telemetry hook. */
function BoundDeviceSignal({ deviceKey, metric }: { deviceKey: string; metric: string }) {
  const { latest, series, isFresh } = useLiveTelemetry(deviceKey);

  return (
    <div className="flex h-full flex-col justify-between gap-2 p-1">
      {/* Header: metric label + freshness dot */}
      <div className="flex items-center justify-between">
        <span className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
          {metric}
        </span>
        <span
          data-testid="freshness-dot"
          className={`h-2 w-2 rounded-full ${isFresh ? 'bg-green-500' : 'bg-gray-400'}`}
          title={isFresh ? 'Live' : 'Stale'}
        />
      </div>

      {/* Live value */}
      <div className="flex flex-1 items-center justify-center" data-testid="live-value">
        {latest !== null ? (
          <span className="text-3xl font-semibold tabular-nums">
            {latest.value.toFixed(2)}
          </span>
        ) : (
          <span className="text-sm text-muted-foreground">—</span>
        )}
      </div>

      {/* Sparkline */}
      <div data-testid="sparkline-container">
        <SeriesSparkline series={series} />
      </div>

      {/* Device key footer */}
      <div className="text-[9px] text-muted-foreground truncate" title={deviceKey}>
        {deviceKey}
      </div>
    </div>
  );
}

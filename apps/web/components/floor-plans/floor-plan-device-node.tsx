'use client';

import React, { useMemo } from 'react';
import type { NodeProps } from '@xyflow/react';
import { cn } from '@/lib/utils';
import type { FloorPlanViewMode } from '@controlai-web/shared-types';
import { useCanvasStore, type SignalValue } from '@/stores/canvas-store';
import { StatusDot } from '@/components/canvas/nodes/status-dot';
import { NodeSparkline } from '@/components/canvas/nodes/node-sparkline';

export type FloorPlanDeviceNodeData = {
  deviceKey: string;
  name: string;
  registrationState: 'UNREGISTERED' | 'REGISTERING' | 'REGISTERED' | 'ORPHANED';
  viewMode: FloorPlanViewMode;
};

const EMPTY_TELEMETRY: SignalValue[] = [];
const FRESHNESS_WINDOW_MS = 30_000;

// StatusDot expects a NodeStatus; map telemetry freshness to its closest equivalent.
function toNodeStatus(isFresh: boolean): 'HEALTHY' | 'UNKNOWN' {
  return isFresh ? 'HEALTHY' : 'UNKNOWN';
}

const FloorPlanDeviceNode = React.memo(function FloorPlanDeviceNode({ data: rawData }: NodeProps) {
  const data = rawData as FloorPlanDeviceNodeData;
  const { deviceKey, name, registrationState, viewMode } = data;

  // IMPORTANT: do NOT inline `?? []` in selector — new array each render causes infinite loop.
  const telemetry =
    useCanvasStore((s) => s.nodeDevices.get(deviceKey)?.telemetry) ?? EMPTY_TELEMETRY;

  const isFresh = useMemo(() => {
    if (telemetry.length === 0) return false;
    const latest = telemetry[telemetry.length - 1]!;
    return Date.now() - latest.ts <= FRESHNESS_WINDOW_MS;
  }, [telemetry]);

  const latestValue = telemetry.length > 0 ? telemetry[telemetry.length - 1]!.value : undefined;

  const isDashed =
    registrationState === 'UNREGISTERED' || registrationState === 'ORPHANED';

  const fillClass = isFresh ? 'bg-green-500' : 'bg-gray-400';
  const borderClass = isDashed ? 'border-dashed' : 'border-solid';

  const pill = (
    <div
      className={cn(
        'relative flex h-12 w-12 shrink-0 items-center justify-center rounded-full border-2 border-white/60',
        fillClass,
        borderClass,
      )}
      data-testid="fp-node-pill"
    >
      <StatusDot
        status={toNodeStatus(isFresh)}
        className="absolute -right-1 -top-1"
      />
    </div>
  );

  if (viewMode === 'simple') {
    return (
      <div data-testid="fp-node-simple">
        {pill}
      </div>
    );
  }

  return (
    <div
      className="flex min-h-20 w-40 flex-col gap-1 rounded-lg border-2 border-gray-200 bg-white p-2 shadow-sm"
      data-testid="fp-node-detailed"
    >
      <div className="flex items-center gap-2">
        {pill}
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="truncate text-xs font-semibold leading-tight">{name}</span>
          {latestValue !== undefined && (
            <span className="font-mono text-[10px] text-muted-foreground">{latestValue}</span>
          )}
        </div>
      </div>
      <NodeSparkline canvasNodeId={deviceKey} />
    </div>
  );
});

export default FloorPlanDeviceNode;

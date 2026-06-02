'use client';

import React, { memo, useMemo } from 'react';
import { type NodeProps } from '@xyflow/react';
import { cn } from '@/lib/utils';
import { useCanvasStore } from '@/stores/canvas-store';
import { NodeSparkline } from '@/components/canvas/nodes/node-sparkline';

/** Data stored in each xyflow node for a floor-plan device placement. */
export interface FloorPlanNodeData {
  deviceKey: string;
  /** canvasNodeId from the Device row — used to look up telemetry in canvas-store */
  canvasNodeId: string;
  label: string;
  deviceTypeId: string;
  registrationState: 'UNREGISTERED' | 'REGISTERING' | 'REGISTERED' | 'ORPHANED';
  /** 'simple' | 'detailed' — passed in as data so xyflow re-renders on toggle */
  viewMode: 'simple' | 'detailed';
}

const ONLINE_WINDOW_MS = 30_000; // 30 seconds

function isOnline(
  telemetry: Array<{ ts: number; value: number }> | undefined,
): boolean {
  if (!telemetry || telemetry.length === 0) return false;
  const latest = telemetry[telemetry.length - 1];
  return Date.now() - latest.ts < ONLINE_WINDOW_MS;
}

function registrationIsActive(
  state: FloorPlanNodeData['registrationState'],
): boolean {
  return state === 'REGISTERED' || state === 'REGISTERING';
}

/**
 * Simple-mode pill: ~48×48 px circle.
 * Fill = green (online) | gray (offline)
 * Outline = solid 2px (REGISTERED/REGISTERING) | dashed 2px (UNREGISTERED/ORPHANED)
 */
const SimplePill = memo(function SimplePill({
  online,
  active,
  label,
  selected,
}: {
  online: boolean;
  active: boolean;
  label: string;
  selected: boolean;
}) {
  return (
    <div
      className={cn(
        'relative flex h-12 w-12 items-center justify-center rounded-full',
        'text-white text-[9px] font-semibold text-center leading-tight px-1',
        online ? 'bg-green-500' : 'bg-gray-400',
        selected && 'ring-2 ring-offset-1 ring-blue-500',
      )}
      style={{
        border: `2px ${active ? 'solid' : 'dashed'} ${online ? '#16a34a' : '#9ca3af'}`,
        boxSizing: 'border-box',
      }}
      title={label}
      role="img"
      aria-label={`Device: ${label}, ${online ? 'online' : 'offline'}`}
    >
      <span className="truncate max-w-[40px]">{label.slice(0, 4)}</span>
    </div>
  );
});

/**
 * Detailed-mode card: ~160×80 px rounded rectangle.
 * Contains: label, registration badge, online status dot, latest value, sparkline.
 */
const DetailedCard = memo(function DetailedCard({
  canvasNodeId,
  online,
  active,
  label,
  selected,
  latestValue,
}: {
  canvasNodeId: string;
  online: boolean;
  active: boolean;
  label: string;
  selected: boolean;
  latestValue: number | undefined;
}) {
  return (
    <div
      className={cn(
        'relative w-40 min-h-[80px] rounded-lg border-2 bg-white shadow-sm px-3 py-2',
        selected && 'ring-2 ring-offset-1 ring-blue-500',
      )}
      style={{
        borderStyle: active ? 'solid' : 'dashed',
        borderColor: online ? '#16a34a' : '#9ca3af',
      }}
      role="img"
      aria-label={`Device: ${label}, ${online ? 'online' : 'offline'}`}
    >
      {/* Status indicator */}
      <div className="absolute -top-1 -right-1">
        <span
          className={cn(
            'block h-3 w-3 rounded-full border-2 border-white shadow-sm',
            online ? 'bg-green-500' : 'bg-gray-400',
          )}
          role="status"
          aria-label={online ? 'Online' : 'Offline'}
        />
      </div>

      {/* Label */}
      <div className="text-xs font-semibold text-foreground truncate">{label}</div>

      {/* Registration badge */}
      <div className="text-[9px] text-muted-foreground mt-0.5">
        {active ? '● Registered' : '○ Unregistered'}
      </div>

      {/* Latest value */}
      {latestValue !== undefined && (
        <div className="text-[11px] font-mono text-foreground mt-1">
          {latestValue.toFixed(2)}
        </div>
      )}

      {/* Sparkline */}
      <div className="mt-1">
        <NodeSparkline canvasNodeId={canvasNodeId} />
      </div>
    </div>
  );
});

/**
 * Dual-mode xyflow node for floor plan device placements.
 *
 * `data.viewMode` controls which renderer is used. Mode toggling works by
 * updating `viewMode` on all nodes — xyflow re-renders them, no new SSE
 * subscription is opened or closed.
 */
function FloorPlanDeviceNodeInner({ id, data: rawData, selected }: NodeProps) {
  const data = rawData as unknown as FloorPlanNodeData;
  const { canvasNodeId, label, registrationState, viewMode } = data;

  const telemetry = useCanvasStore(
    (s) => s.nodeDevices.get(canvasNodeId)?.telemetry,
  );

  const online = useMemo(() => isOnline(telemetry), [telemetry]);
  const active = registrationIsActive(registrationState);
  const latestValue =
    telemetry && telemetry.length > 0
      ? telemetry[telemetry.length - 1].value
      : undefined;

  if (viewMode === 'detailed') {
    return (
      <DetailedCard
        canvasNodeId={canvasNodeId}
        online={online}
        active={active}
        label={label}
        selected={selected ?? false}
        latestValue={latestValue}
      />
    );
  }

  return (
    <SimplePill
      online={online}
      active={active}
      label={label}
      selected={selected ?? false}
    />
  );
}

export const FloorPlanDeviceNode = memo(FloorPlanDeviceNodeInner);
FloorPlanDeviceNode.displayName = 'FloorPlanDeviceNode';

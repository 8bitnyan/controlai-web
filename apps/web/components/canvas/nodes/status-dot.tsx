import React from 'react';
import { cn } from '@/lib/utils';
import type { NodeStatus } from '@controlai-web/shared-types';
import { freshnessToColor } from '@/lib/live-telemetry/liveness';

interface StatusDotProps {
  /** Legacy status mode — used by floor-plan and status-board. */
  status?: NodeStatus;
  /**
   * Freshness mode — when provided, overrides `status` for color and
   * aria-label derivation. Callers can pass only `isFresh` (no `status`).
   */
  isFresh?: boolean;
  msgPerSec?: number;
  className?: string;
}

const STATUS_COLORS: Record<NodeStatus, string> = {
  UNKNOWN: 'bg-gray-400',
  HEALTHY: 'bg-green-500',
  DEGRADED: 'bg-yellow-500',
  UNREACHABLE: 'bg-red-500',
};

export function StatusDot({ status, isFresh, msgPerSec, className }: StatusDotProps) {
  const dotColor =
    isFresh !== undefined
      ? freshnessToColor(isFresh)
      : STATUS_COLORS[status ?? 'UNKNOWN'];

  const statusLabel =
    isFresh !== undefined ? (isFresh ? 'HEALTHY' : 'UNKNOWN') : (status ?? 'UNKNOWN');

  return (
    <div className={cn('absolute -top-1 -right-1 flex items-center gap-1', className)}>
      {msgPerSec !== undefined && msgPerSec > 0 && (
        <span className="text-[9px] font-mono text-muted-foreground leading-none">
          {msgPerSec} msg/s
        </span>
      )}
      <span
        className={cn(
          'h-2.5 w-2.5 rounded-full border border-white shadow-sm',
          dotColor,
        )}
        aria-label={`Status: ${statusLabel}`}
        role="status"
      />
    </div>
  );
}

'use client';

import React, { useState } from 'react';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import * as Icons from 'lucide-react';
import { cn } from '@/lib/utils';
import { getDeviceType, type NodeData } from '@controlai-web/shared-types';
import { useLiveTelemetryAggregate } from '@/stores/live-telemetry-store';
import { StatusDot } from './status-dot';
import { NodeConfigDialog } from './node-config-dialog';
import { NodeDetailDialog } from './node-detail-dialog';
import { useCanvasContext } from '../canvas-context';
import { useCanvasStore } from '@/stores/canvas-store';
import { trpc } from '@/lib/trpc/client';

/**
 * Broker node — renders aggregate live-telemetry liveness instead of a
 * per-device subscription. `anyFresh` reflects whether any downstream device
 * has sent a signal within the freshness window; `windowCount` is the total
 * number of series entries across all fresh signals (tooltip).
 */
export default function BrokerNode({ id, data: rawData, selected }: NodeProps) {
  const data = rawData as NodeData & {
    deviceTypeId?: string;
    adminPreview?: boolean;
    onShowSiteDetail?: (siteId: string) => void;
  };

  const { anyFresh, windowCount } = useLiveTelemetryAggregate();

  const localManifest = getDeviceType(data.deviceTypeId ?? '');
  const deviceTypeQuery = trpc.deviceType.get.useQuery(
    { id: data.deviceTypeId ?? '' },
    { enabled: Boolean(data.deviceTypeId) && !data.deviceTypeId, retry: false },
  );
  const remoteManifest = (deviceTypeQuery.data as { manifest?: unknown } | undefined)?.manifest;
  const manifest =
    (remoteManifest as ReturnType<typeof getDeviceType>) ??
    localManifest ??
    getDeviceType('core-generic-sensor')!;

  const Icon = (
    Icons[manifest.visual.iconRef as keyof typeof Icons] ?? Icons.Server
  ) as React.ComponentType<{ className?: string }>;

  const [configOpen, setConfigOpen] = useState(false);
  const [detailOpen, setDetailOpen] = useState(false);
  const { orgId, siteGroupId } = useCanvasContext();
  const device = useCanvasStore((s) => s.getDeviceByCanvasNodeId(id));

  const { data: sites = [] } = trpc.broker.list.useQuery(
    { orgId, siteGroupId },
    { enabled: true },
  );
  const boundSite = sites.find((s) => s.canvasNodeId === id) ?? null;

  const nodeType = 'broker' as const;
  const identity = device?.deviceKey.slice(0, 8) ?? null;

  const activityLabel = anyFresh
    ? `Active — ${windowCount} readings in window`
    : 'Idle — no recent signals';

  return (
    <>
      <div
        className={cn(
          'relative min-w-[200px] rounded-lg border-2 bg-white px-4 py-3 shadow-sm cursor-pointer',
          selected && 'ring-2 ring-offset-1',
        )}
        style={{ borderColor: manifest.visual.accentColor }}
        onClick={() => setDetailOpen(true)}
        onDoubleClick={() => setDetailOpen(true)}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => e.key === 'Enter' && setDetailOpen(true)}
        data-testid="broker-node"
      >
        <StatusDot isFresh={anyFresh} />

        <Handle
          id="default-in"
          type="target"
          position={Position.Left}
          style={{ opacity: 0, pointerEvents: 'none', top: '50%' }}
        />
        <Handle
          id="default-out"
          type="source"
          position={Position.Right}
          style={{ opacity: 0, pointerEvents: 'none', top: '50%' }}
        />

        <div className="flex items-center gap-2">
          <Icon className="h-4 w-4" />
          <div>
            <div className="text-xs font-semibold">{manifest.displayName}</div>
            <div className="text-xs text-muted-foreground truncate max-w-[160px]">
              {data.label}
            </div>
            {identity && (
              <div className="mt-0.5 text-[10px] font-mono text-muted-foreground">{identity}</div>
            )}
          </div>
        </div>

        <div className="mt-2 flex items-center gap-1.5 border-t border-border/50 pt-2">
          <span
            className={cn(
              'h-1.5 w-1.5 rounded-full',
              anyFresh ? 'bg-green-500 animate-pulse' : 'bg-gray-400',
            )}
            aria-hidden="true"
          />
          <span
            className="text-[10px] text-muted-foreground"
            title={activityLabel}
            data-testid="broker-activity-label"
          >
            {anyFresh ? 'Active' : 'Idle'}
          </span>
          {anyFresh && windowCount > 0 && (
            <span className="text-[10px] font-mono text-muted-foreground">
              ({windowCount})
            </span>
          )}
        </div>

        {boundSite && (
          <div className="mt-2 border-t border-border/50 pt-2">
            <div className="flex items-center justify-between">
              <span className="text-[9px] text-green-700">Provisioned</span>
              <button
                type="button"
                className="text-[9px] text-blue-600 hover:underline"
                onClick={() => data.onShowSiteDetail?.(boundSite.id)}
              >
                Details
              </button>
            </div>
          </div>
        )}
      </div>

      <NodeDetailDialog
        open={detailOpen}
        onClose={() => setDetailOpen(false)}
        nodeId={id}
        manifest={manifest as Parameters<typeof NodeDetailDialog>[0]['manifest']}
        data={data as NodeData}
        device={device}
        identity={identity}
        onEditConfig={() => {
          setDetailOpen(false);
          setConfigOpen(true);
        }}
      />
      <NodeConfigDialog
        open={configOpen}
        onClose={() => setConfigOpen(false)}
        nodeId={id}
        nodeType={nodeType}
        data={data as NodeData}
      />
    </>
  );
}

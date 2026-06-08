'use client';

import React, { useState } from 'react';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import * as Icons from 'lucide-react';
import { cn } from '@/lib/utils';
import { getDeviceType, type NodeData } from '@controlai-web/shared-types';
import { useLiveTelemetryAggregate } from '@/stores/live-telemetry-store';
import { Badge } from '@/components/ui/badge';
import { StatusDot } from './status-dot';
import { NodeConfigDialog } from './node-config-dialog';
import { NodeDetailDialog } from './node-detail-dialog';
import { BrokerProvisioningPanel } from './broker-provisioning-panel';
import { useCanvasContext } from '../canvas-context';
import { useCanvasStore } from '@/stores/canvas-store';
import { trpc } from '@/lib/trpc/client';

/**
 * Broker node — renders aggregate live-telemetry liveness instead of a
 * per-device subscription. `anyFresh` reflects whether any downstream device
 * has sent a signal within the freshness window; `windowCount` is the total
 * number of series entries across all fresh signals (tooltip).
 *
 * The lower panel resolves the bound `ProvisionedBroker` via the new
 * provisioning layer (`provisioning.broker.list`) and reflects the real
 * `ProvisionStatus`. Clicking "Manage" opens the provisioning panel dialog.
 * The legacy `broker.list` "Provisioned" badge is retained in parallel (parallel
 * layer — strangler discipline).
 */

type ProvisionStatus =
  | 'PROVISIONING'
  | 'RUNNING'
  | 'STOPPED'
  | 'UPDATING'
  | 'DEPROVISIONING'
  | 'DELETED'
  | 'FAILED';

const PROVISION_STATUS_STYLE: Record<
  ProvisionStatus,
  { cls: string; label: string; pulse?: boolean }
> = {
  PROVISIONING: { cls: 'bg-yellow-500', label: 'Provisioning', pulse: true },
  RUNNING:      { cls: 'bg-green-500',  label: 'Running',      pulse: false },
  STOPPED:      { cls: 'bg-gray-400',   label: 'Stopped',      pulse: false },
  UPDATING:     { cls: 'bg-blue-500',   label: 'Updating',     pulse: true },
  DEPROVISIONING: { cls: 'bg-orange-500', label: 'Deprovisioning', pulse: true },
  DELETED:      { cls: 'bg-red-500',    label: 'Deleted',      pulse: false },
  FAILED:       { cls: 'bg-red-600',    label: 'Failed',       pulse: false },
};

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
  const [provisioningOpen, setProvisioningOpen] = useState(false);

  const { orgId, siteGroupId, projectId } = useCanvasContext();
  const device = useCanvasStore((s) => s.getDeviceByCanvasNodeId(id));

  // Legacy broker.list — kept for backwards-compatible "Provisioned" badge
  const { data: sites = [] } = trpc.broker.list.useQuery(
    { orgId, siteGroupId },
    { enabled: true },
  );
  const boundSite = sites.find((s) => s.canvasNodeId === id) ?? null;

  // New provisioning layer — resolve the bound ProvisionedBroker for this canvas node
  const { data: provisionedBrokers = [], refetch: refetchProvisioned } =
    trpc.provisioning.broker.list.useQuery(
      { orgId, projectId, canvasNodeId: id },
      { enabled: Boolean(projectId) },
    );

  const provisionedBroker = (
    provisionedBrokers as Array<{ status: ProvisionStatus; id: string; endpointHost?: string | null }>
  ).find((b) => b.status !== 'DELETED') ?? null;

  // Poll while the broker is in a transitioning state
  const isTransitioning =
    provisionedBroker?.status === 'PROVISIONING' ||
    provisionedBroker?.status === 'UPDATING' ||
    provisionedBroker?.status === 'DEPROVISIONING';

  React.useEffect(() => {
    if (!isTransitioning || !projectId) return;
    const interval = setInterval(() => {
      void refetchProvisioned();
    }, 4000);
    return () => clearInterval(interval);
  }, [isTransitioning, projectId, refetchProvisioned]);

  const nodeType = 'broker' as const;
  const identity = device?.deviceKey.slice(0, 8) ?? null;

  const activityLabel = anyFresh
    ? `Active — ${windowCount} readings in window`
    : 'Idle — no recent signals';

  const provStatusStyle = provisionedBroker
    ? (PROVISION_STATUS_STYLE[provisionedBroker.status] ?? PROVISION_STATUS_STYLE.FAILED)
    : null;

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

        {/* ── Provisioning layer status (new layer) ─────────────────────── */}
        <div
          className="mt-2 border-t border-border/50 pt-2"
          onClick={(e) => e.stopPropagation()}
        >
          {provisionedBroker ? (
            <div className="flex items-center justify-between gap-1">
              <div className="flex items-center gap-1.5">
                <span
                  className={cn(
                    'h-1.5 w-1.5 rounded-full',
                    provStatusStyle!.cls,
                    provStatusStyle!.pulse && 'animate-pulse',
                  )}
                  aria-hidden="true"
                />
                <span className="text-[9px] font-medium" data-testid="provision-status-label">
                  {provStatusStyle!.label}
                </span>
              </div>
              <button
                type="button"
                className="text-[9px] text-blue-600 hover:underline focus:outline-none"
                onClick={(e) => {
                  e.stopPropagation();
                  setProvisioningOpen(true);
                }}
                data-testid="broker-manage-button"
              >
                Manage
              </button>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-1">
              <span className="text-[9px] text-muted-foreground">Not provisioned</span>
              <button
                type="button"
                className="text-[9px] text-blue-600 hover:underline focus:outline-none"
                onClick={(e) => {
                  e.stopPropagation();
                  setProvisioningOpen(true);
                }}
                data-testid="broker-provision-open-button"
              >
                Provision
              </button>
            </div>
          )}

          {/* Legacy "Provisioned" badge from apply/daemon layer — kept in parallel */}
          {boundSite && !provisionedBroker && (
            <div className="mt-1 flex items-center justify-between">
              <Badge
                variant="outline"
                className="text-[9px] h-4 bg-green-50 text-green-700 border-green-200"
              >
                Legacy Provisioned
              </Badge>
              <button
                type="button"
                className="text-[9px] text-blue-600 hover:underline"
                onClick={(e) => {
                  e.stopPropagation();
                  data.onShowSiteDetail?.(boundSite.id);
                }}
              >
                Details
              </button>
            </div>
          )}
        </div>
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

      {/* Provisioning panel — only rendered when projectId is available */}
      {projectId && (
        <BrokerProvisioningPanel
          open={provisioningOpen}
          onClose={() => setProvisioningOpen(false)}
          orgId={orgId}
          projectId={projectId}
          canvasNodeId={id}
          onProvisioned={() => void refetchProvisioned()}
        />
      )}
    </>
  );
}

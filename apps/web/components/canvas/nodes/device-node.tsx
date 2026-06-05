'use client';

import { useEffect, useState } from 'react';
import React from 'react';
import { Handle, NodeResizer, Position, useUpdateNodeInternals, type NodeProps } from '@xyflow/react';
import * as Icons from 'lucide-react';
import { cn } from '@/lib/utils';
import { getDeviceType, type BrokerData, type NodeData, type NodeType } from '@controlai-web/shared-types';
import { StatusDot } from './status-dot';
import { NodeConfigDialog } from './node-config-dialog';
import { NodeDetailDialog } from './node-detail-dialog';
import { useCanvasContext } from '../canvas-context';
import { trpc } from '@/lib/trpc/client';
import { Badge } from '@/components/ui/badge';
import { useCanvasStore } from '@/stores/canvas-store';
import { NodeSparkline } from './node-sparkline';
import { useLiveTelemetry } from '@/hooks/use-live-telemetry';
import { Button } from '@/components/ui/button';
import { ConnectSerialDialog } from '@/components/devices/connect-serial-dialog';

function parseSemverLite(version: string | undefined): [number, number] {
  const [major = '0', minor = '0'] = (version ?? '').split('.');
  return [Number.parseInt(major, 10) || 0, Number.parseInt(minor, 10) || 0];
}

function isVersionBehind(pinned: string | undefined, current: string | undefined): boolean {
  const [pMajor, pMinor] = parseSemverLite(pinned);
  const [cMajor, cMinor] = parseSemverLite(current);
  if (pMajor !== cMajor) return pMajor < cMajor;
  return pMinor < cMinor;
}

const TAG_COLORS: Record<string, string> = {
  'mqtt-stream': '#6366f1',
  'metric-stream': '#10b981',
  'rs485-uplink': '#f59e0b',
  'analog-uplink': '#06b6d4',
  'lorawan-uplink': '#8b5cf6',
};

function getTagColor(tags: string[]): string {
  if (tags.length === 0) return '#9ca3af';
  if (tags.length > 1) return '#64748b';
  const [firstTag] = tags;
  if (!firstTag) return '#9ca3af';
  return TAG_COLORS[firstTag] ?? '#9ca3af';
}

function collectPortTags(port: { provides?: string[]; accepts?: string[] } | undefined) {
  const merged = [...(port?.provides ?? []), ...(port?.accepts ?? [])].filter(Boolean);
  return Array.from(new Set(merged));
}

export default function DeviceNode({ id, data: rawData, selected, positionAbsoluteX, positionAbsoluteY }: NodeProps) {
  const data = rawData as NodeData & {
    deviceTypeId?: string;
    manifestOverride?: ReturnType<typeof getDeviceType>;
    applyError?: boolean;
    onShowSiteDetail?: (siteId: string) => void;
    adminPreview?: boolean;
  };
  // Resolution: prefer admin live-preview override → DB (source of truth; reflects admin edits) →
  // local in-process registry (built-ins fallback) → core-generic-sensor last resort.
  // Some IDs (daejak-main-v1, daejak-vm, etc.) exist in BOTH the code-registry AND the DB; the DB
  // wins because admins may have edited them. retry:false caps the cost of 404s for built-in IDs
  // that have no DeviceType row yet (one-time per ID per session, then cached).
  const localManifest = getDeviceType(data.deviceTypeId ?? '');
  const deviceTypeQuery = trpc.deviceType.get.useQuery({ id: data.deviceTypeId ?? '' }, { enabled: Boolean(data.deviceTypeId) && !data.manifestOverride, retry: false });
  const remoteManifest = (deviceTypeQuery.data as { manifest?: any } | undefined)?.manifest;
  const manifest = data.manifestOverride ?? remoteManifest ?? localManifest ?? getDeviceType('core-generic-sensor')!;
  const Icon = (Icons[manifest.visual.iconRef as keyof typeof Icons] ?? Icons.Box) as React.ComponentType<{ className?: string }>;
  const [configOpen, setConfigOpen] = useState(false);
  const [detailOpen, setDetailOpen] = useState(false);
  const { orgId, siteGroupId } = useCanvasContext();
  const device = useCanvasStore((state) => state.getDeviceByCanvasNodeId(id));
  const { isFresh, latest, series } = useLiveTelemetry(device?.deviceKey ?? '');
  const isBroker = manifest.category === 'broker';
  const { data: sites = [] } = trpc.broker.list.useQuery({ orgId, siteGroupId }, { enabled: isBroker });
  const boundSite = isBroker ? sites.find((s) => s.canvasNodeId === id) : null;
  const nodeType = (manifest.category === 'tsdb' ? 'timescaledb' : manifest.category) as NodeType;
  const identity = !device
    ? null
    : device.registrationState === 'REGISTERED'
      ? device.realUuid?.slice(0, 12) ?? device.deviceKey.slice(0, 8)
      : device.deviceKey.slice(0, 8);

  const isUnregistered = device?.registrationState === 'UNREGISTERED';
  const isRegistered = device?.registrationState === 'REGISTERED';
  const [serialOpen, setSerialOpen] = useState(false);
  const isGateway = manifest.category === 'gateway';
  const gatewayByCanvas = trpc.gateway.byCanvasNode.useQuery({ orgId, siteGroupId, canvasNodeId: id }, { enabled: isGateway });
  const pinnedVersion = (data as NodeData & { deviceTypeVersion?: string }).deviceTypeVersion;
  const currentVersion = deviceTypeQuery.data?.version;
  const hasUpgrade = isVersionBehind(pinnedVersion, currentVersion);

  // Manifest ports are the LOGICAL schema entries. A port with count=N is expanded into N
  // physical handles `${id}-1`..`${id}-N`. count=1 (or undefined) keeps the original id.
  // bundleSize annotates how many handles a single edge consumes (visual only here; edge
  // bundleSize is set on connect by canvas.tsx using the source handle's manifest entry).
  type RawPort = { id: string; direction: 'in' | 'out' | 'bidir'; portType?: string; provides?: string[]; accepts?: string[]; count?: number; bundleSize?: number };
  const rawPorts = (manifest.ports ?? []) as RawPort[];
  type ExpandedPort = RawPort & { handleId: string; instanceIndex: number; total: number };
  const allPorts: ExpandedPort[] = rawPorts.flatMap((p) => {
    const n = Math.max(1, p.count ?? 1);
    if (n === 1) return [{ ...p, handleId: p.id, instanceIndex: 1, total: 1 }];
    return Array.from({ length: n }, (_, k) => ({ ...p, handleId: `${p.id}-${k + 1}`, instanceIndex: k + 1, total: n }));
  });
  const updateNodeInternals = useUpdateNodeInternals();
  const portsSignature = allPorts.map((p) => `${p.handleId}:${p.direction}`).join('|');
  useEffect(() => { updateNodeInternals(id); }, [id, portsSignature, updateNodeInternals]);
  // Direction-driven handle assignment per the tag-based connection model:
  // - 'in' → target on LEFT
  // - 'out' → source on RIGHT
  // - 'bidir' → target on LEFT AND source on RIGHT (same id reused; ReactFlow distinguishes by handle type)
  const leftTargets = allPorts.filter((p) => p.direction === 'in' || p.direction === 'bidir');
  const rightSources = allPorts.filter((p) => p.direction === 'out' || p.direction === 'bidir');
  const inCount = leftTargets.length;
  const outCount = rightSources.length;
  const maxPortRows = Math.max(inCount, outCount, 1);

  return (
    <>
      <div className={cn('relative min-w-[260px] rounded-lg border-2 bg-white pl-16 pr-16 py-3 shadow-sm cursor-pointer', isUnregistered && 'border-dashed border-amber-500', isRegistered && 'border-solid', selected && 'ring-2 ring-offset-1')} style={{ borderColor: isUnregistered ? '#f59e0b' : manifest.visual.accentColor, minHeight: 24 + maxPortRows * 28 }} onClick={() => setDetailOpen(true)} onDoubleClick={() => setDetailOpen(true)} role="button" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && setDetailOpen(true)}>
        {isUnregistered && (
          <div className="pointer-events-none absolute inset-0 z-10 rounded-lg" style={{ backgroundImage: 'repeating-linear-gradient(45deg, rgba(245,158,11,0.10) 0, rgba(245,158,11,0.10) 10px, rgba(0,0,0,0.06) 10px, rgba(0,0,0,0.06) 20px)' }} aria-hidden />
        )}
        <NodeResizer minWidth={220} minHeight={120} isVisible={selected || data?.adminPreview === true} />
        <StatusDot isFresh={isFresh} />
        {/* Legacy compatibility: old edges reference 'default-in'/'default-out' handles. Render hidden ones so ReactFlow can still anchor them. */}
        <Handle id="default-in" type="target" position={Position.Left} style={{ opacity: 0, pointerEvents: 'none', top: '50%' }} />
        <Handle id="default-out" type="source" position={Position.Right} style={{ opacity: 0, pointerEvents: 'none', top: '50%' }} />
        {leftTargets.map((p, i) => {
          const topPct = inCount === 1 ? 50 : ((i + 1) / (inCount + 1)) * 100;
          const tags = collectPortTags(p);
          const color = getTagColor(tags);
          const tagSummary = tags.join(', ') || 'untagged';
          const bundle = (p.bundleSize ?? 1) > 1;
          const handleSize = bundle ? 14 : 10;
          const label = p.total > 1 ? `${p.id}·${p.instanceIndex}` : p.handleId.replace(/^child-/, '');
          return (
            <React.Fragment key={`tgt-${p.handleId}`}>
              <Handle id={p.handleId} type="target" position={Position.Left} style={{ top: `${topPct}%`, background: color, width: handleSize, height: handleSize, borderColor: color, borderWidth: bundle ? 2 : 1 }} title={`${p.handleId} accepts: ${tagSummary}${bundle ? ` · bundle×${p.bundleSize}` : ''}`} />
              <span className="absolute pointer-events-none text-[9px] font-medium px-1 rounded bg-white/90 text-foreground border whitespace-nowrap" style={{ top: `calc(${topPct}% - 7px)`, left: 18, maxWidth: 56, overflow: 'hidden', textOverflow: 'ellipsis' }}>{label}</span>
            </React.Fragment>
          );
        })}
        <div className="flex items-center justify-between gap-2">
          {isGateway ? <Button size="icon" variant="ghost" className="h-6 w-6" onClick={(e) => { e.stopPropagation(); setSerialOpen(true); }}><Icons.Usb className="h-3.5 w-3.5" /></Button> : <span />}
        </div>
        <div className="flex items-center gap-2">
          <Icon className={cn('h-4 w-4', isUnregistered && 'opacity-40')} />
          <div>
            <div className="text-xs font-semibold flex items-center gap-1.5">
              <span>{manifest.displayName}</span>
              {hasUpgrade ? <span className="inline-block h-2 w-2 rounded-full bg-orange-500" title={`v${pinnedVersion ?? '0.0'} → v${currentVersion} available`} /> : null}
            </div>
            <div className="text-xs text-muted-foreground truncate max-w-[200px]">{data.label}</div>
            {device && (
              <>
                {device.registrationState === 'UNREGISTERED' && (
                  <div className="mt-1 inline-flex items-center gap-1 rounded border border-amber-400 bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-700" style={{ backgroundImage: 'repeating-linear-gradient(45deg, rgba(245,158,11,0.12) 0, rgba(245,158,11,0.12) 4px, transparent 4px, transparent 8px)' }} title="This board is not registered yet">
                    <Icons.Construction className="h-3 w-3" />
                    <span>Unregistered</span>
                  </div>
                )}
                {device.registrationState === 'REGISTERING' && (
                  <div className="mt-1 flex items-center gap-1 text-[10px] text-amber-600">
                    <Icons.Loader2 className="h-3 w-3 animate-spin" />
                    <span>Registering…</span>
                  </div>
                )}
                {device.registrationState === 'ORPHANED' && (
                  <div className="mt-1 flex items-center gap-1 text-[10px] text-red-600">
                    <span className="h-1.5 w-1.5 rounded-full bg-red-500" />
                    <span>Orphaned</span>
                  </div>
                )}
                {identity && <div className="mt-0.5 text-[10px] font-mono text-muted-foreground">{identity}</div>}
              </>
            )}
            {latest !== null && (
              <div className="mt-0.5 font-mono text-[10px] text-muted-foreground" data-testid="latest-value">{latest.value}</div>
            )}
            {latest !== null ? <div className="mt-0.5 text-[10px] text-muted-foreground">last: {Math.max(0, Math.round((Date.now() - latest.ts) / 1000))}s ago</div> : null}
          </div>
        </div>
        {isBroker && boundSite && (
          <div className="mt-2 border-t border-border/50 pt-2">
            <div className="space-y-1">
              <div className="flex items-center justify-between"><Badge className="text-[9px] bg-green-100 text-green-700 hover:bg-green-100">Provisioned</Badge><button type="button" className="text-[9px] text-blue-600 hover:underline" onClick={() => data.onShowSiteDetail?.(boundSite.id)}>Details</button></div>
            </div>
          </div>
        )}
        {rightSources.map((p, i) => {
          const topPct = outCount === 1 ? 50 : ((i + 1) / (outCount + 1)) * 100;
          const tags = collectPortTags(p);
          const color = getTagColor(tags);
          const tagSummary = tags.join(', ') || 'untagged';
          const bundle = (p.bundleSize ?? 1) > 1;
          const handleSize = bundle ? 14 : 10;
          const label = p.total > 1 ? `${p.id}·${p.instanceIndex}` : p.handleId.replace(/^child-/, '');
          return (
            <React.Fragment key={`src-${p.handleId}`}>
              <Handle id={p.handleId} type="source" position={Position.Right} style={{ top: `${topPct}%`, background: color, width: handleSize, height: handleSize, borderColor: color, borderWidth: bundle ? 2 : 1 }} title={`${p.handleId} provides: ${tagSummary}${bundle ? ` · bundle×${p.bundleSize}` : ''}`} />
              <span className="absolute pointer-events-none text-[9px] font-medium px-1 rounded bg-white/90 text-foreground border whitespace-nowrap" style={{ top: `calc(${topPct}% - 7px)`, right: 18, maxWidth: 56, overflow: 'hidden', textOverflow: 'ellipsis', textAlign: 'right' }}>{label}</span>
            </React.Fragment>
          );
        })}
        <div className="mt-2 border-t border-border/50 pt-2">
          <NodeSparkline series={series} />
        </div>
      </div>
      <NodeDetailDialog open={detailOpen} onClose={() => setDetailOpen(false)} nodeId={id} manifest={manifest as any} data={data as NodeData} device={device} identity={identity} onEditConfig={() => { setDetailOpen(false); setConfigOpen(true); }} orgId={orgId} siteGroupId={siteGroupId} deviceKey={device?.deviceKey} nodePosition={{ x: positionAbsoluteX ?? 0, y: positionAbsoluteY ?? 0 }} />
      <NodeConfigDialog open={configOpen} onClose={() => setConfigOpen(false)} nodeId={id} nodeType={nodeType} data={data as NodeData} />
      {gatewayByCanvas.data ? <ConnectSerialDialog open={serialOpen} onOpenChange={setSerialOpen} orgId={orgId} gatewayId={gatewayByCanvas.data.id} isSimulator={gatewayByCanvas.data.kind === 'simulator'} /> : null}
    </>
  );
}

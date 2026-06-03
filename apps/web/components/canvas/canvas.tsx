'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  useReactFlow,
  type Node,
  type Edge,
  type NodeTypes,
  type Connection,
  type IsValidConnection,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { toast } from 'sonner';
import { useCanvasStore } from '@/stores/canvas-store';
import { validateConnection } from '@controlai-web/shared-types';
import DeviceNode from './nodes/device-node';
import OrphanNode from './nodes/orphan-node';
import { NodePalette } from './node-palette';
import { SimulationToggle } from '@/components/canvas/simulation-toggle';
import { TopicSchemaPill } from '@/components/canvas/topic-schema-pill';
import { ApplyModal } from './apply-modal';
import { CanvasContextProvider } from './canvas-context';
import { trpc } from '@/lib/trpc/client';
import { RotateCcw, RotateCw, Trash2, Maximize2, Wifi, WifiOff, Loader2, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useSiteInbound, isBrokerMessage } from '@/hooks/use-site-inbound';

/* eslint-disable @typescript-eslint/no-explicit-any */
const NODE_TYPES: NodeTypes = { sensor: DeviceNode as any, gateway: DeviceNode as any, broker: DeviceNode as any, ingest: DeviceNode as any, tsdb: DeviceNode as any, timescaledb: DeviceNode as any, monitoring: DeviceNode as any, orphan: OrphanNode as any };
/* eslint-enable @typescript-eslint/no-explicit-any */

interface CanvasProps {
  orgId: string;
  projectId: string;
  siteGroupId: string;
  siteId?: string; // for SSE telemetry
}

export function validateCanvasConnection(params: {
  connection: Connection;
  nodes: Node[];
  edges: Edge[];
}) {
  const { connection, nodes, edges } = params;
  const source = nodes.find((n) => n.id === connection.source);
  const target = nodes.find((n) => n.id === connection.target);
  if (!source || !target) return { ok: false, reason: 'Missing source or target node' as const };
  return validateConnection({
    sourceId: (source.data as { deviceTypeId?: string }).deviceTypeId ?? '',
    sourcePortId: connection.sourceHandle ?? undefined,
    sourceCurrentChildren: edges.filter((e) => e.source === connection.source).length,
    targetId: (target.data as { deviceTypeId?: string }).deviceTypeId ?? '',
    targetPortId: connection.targetHandle ?? undefined,
    targetCurrentParents: edges.filter((e) => e.target === connection.target).length,
  });
}

function toConnection(connection: Edge | Connection): Connection {
  return {
    source: connection.source,
    target: connection.target,
    sourceHandle: connection.sourceHandle ?? null,
    targetHandle: connection.targetHandle ?? null,
  };
}

export function Canvas({ orgId, projectId, siteGroupId, siteId }: CanvasProps) {
  const reactFlowWrapper = useRef<HTMLDivElement>(null);
  const { screenToFlowPosition, deleteElements, fitView } = useReactFlow();

  const {
    nodes,
    edges,
    onNodesChange,
    onEdgesChange,
    onConnect,
    addNode,
    undo,
    redo,
    canUndo,
    canRedo,
    isDirty,
    lastSaved,
    markSaved,
    loadConfig,
    sseStatus,
    setSseStatus,
    updateNodeTelemetry,
    updateNodeLastMessage,
    getDeviceByCanvasNodeId,
  } = useCanvasStore();
  const trpcUtils = trpc.useUtils();
  trpc.stream.deviceTypeOnChanged.useSubscription(undefined, {
    onData: () => {
      void trpcUtils.deviceType.list.invalidate();
      void trpcUtils.deviceType.get.invalidate();
      void trpcUtils.deviceType.allKnownTags.invalidate();
    },
  });

  // Load initial config — narrow type to avoid TS2589 deep inference in useEffect deps
  const { data: rawNodeConfig } = trpc.nodeConfig.load.useQuery({ orgId, siteGroupId });
  const nodeConfig = rawNodeConfig as { nodes: unknown; edges: unknown } | null | undefined;
  const { data: devices } = trpc.device.list.useQuery({ orgId, siteGroupId });

  useEffect(() => {
    if (!devices) return;
    const deviceList = devices as Array<{ canvasNodeId: string }>;
    useCanvasStore.getState().bulkSetNodeDevices(
      deviceList.map((device) => ({ canvasNodeId: device.canvasNodeId, device: device as never })),
    );
  }, [devices]);

  // Reset the canvas store whenever the site (siteGroupId) changes so the previous
  // site's nodes/edges/dirty state never bleed into a different site's canvas.
  // Without this, switching from site A (with unsaved edits) to site B would show
  // site A's canvas indefinitely because the loadConfig effect below is gated by
  // isDirty.
  useEffect(() => {
    loadConfig([], []);
    // loadConfig is stable from Zustand create(); omit to prevent deep type inference
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [siteGroupId]);

  useEffect(() => {
    if (!nodeConfig) return;
    // Guard: never clobber in-progress unsaved edits with a refetched server snapshot
    // (e.g. tRPC refetchOnWindowFocus, query invalidation) FOR THE SAME SITE. The
    // siteGroupId-keyed reset effect above already cleared dirty state when the
    // user navigated to a different site, so this guard only fires for legitimate
    // background refetches on the current site.
    if (useCanvasStore.getState().isDirty) return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    loadConfig((nodeConfig.nodes as any[]) ?? [], (nodeConfig.edges as any[]) ?? []);
    // loadConfig is stable from Zustand create(); omit to prevent deep type inference
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nodeConfig]);

  // Autosave: 30s after last change
  const saveMutation = trpc.nodeConfig.save.useMutation({
    onSuccess: async () => {
      markSaved();
      await trpcUtils.device.list.invalidate({ orgId, siteGroupId });
      await trpcUtils.nodeConfig.load.invalidate({ orgId, siteGroupId });
    },
  });

  const saveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!isDirty) return;
    if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
    saveTimeoutRef.current = setTimeout(() => {
      // Read latest nodes/edges via getState() so live-simulation SSE telemetry
      // (which mutates the `nodes` array reference on every frame) does NOT
      // reset this debounce. Keeping `nodes`/`edges` out of the dep array is
      // intentional — otherwise the timer is cleared faster than 30s and
      // autosave never fires while simulation is running.
      const { nodes: latestNodes, edges: latestEdges } = useCanvasStore.getState();
      saveMutation.mutate({
        orgId,
        siteGroupId,
        nodes: latestNodes as unknown as unknown[],
        edges: latestEdges as unknown[],
      });
    }, 30_000);
    return () => {
      if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
    };
  }, [isDirty, orgId, siteGroupId, saveMutation]);

  const handleManualSave = useCallback(() => {
    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current);
      saveTimeoutRef.current = null;
    }
    const { nodes: latestNodes, edges: latestEdges } = useCanvasStore.getState();
    saveMutation.mutate({
      orgId,
      siteGroupId,
      nodes: latestNodes as unknown as unknown[],
      edges: latestEdges as unknown[],
    });
  }, [orgId, siteGroupId, saveMutation]);

  // SSE telemetry
  useSiteInbound({
    orgId,
    siteGroupId,
    enabled: true,
    onMessage: (msg) => {
      if (!msg || !isBrokerMessage(msg)) return;
      if (typeof msg.clientId !== 'string') return; // skip framing/connected
      const gatewayNode = nodes.find((n) => n.type === 'gateway' && n.id.startsWith(msg.clientId!.replace(/^gw-/, '')));
      const lastMsg = { topic: msg.topic, summary: msg.payloadSummary ?? '', ts: msg.ts ?? Date.now(), source: (msg.source ?? 'sim') as 'sim' | 'board' };
      if (gatewayNode) {
        updateNodeTelemetry(gatewayNode.id, 'ok', 0);
        updateNodeLastMessage(gatewayNode.id, lastMsg);
      }
      for (const reading of msg.readings ?? []) {
        const sensor = nodes.find((n) => n.id === reading.sensorId);
        if (!sensor) continue;
        updateNodeTelemetry(sensor.id, 'ok', 0, { ts: reading.ts ?? Date.now(), value: reading.value });
        updateNodeLastMessage(sensor.id, lastMsg);
      }
    },
    onStatusChange: setSseStatus,
  });

  // Connection validation
  const handleIsValidConnection = useCallback<IsValidConnection>((connection) => {
    const result = validateCanvasConnection({ connection: toConnection(connection), nodes, edges });
    if (!result.ok) toast.error(result.reason);
    return result.ok;
  }, [edges, nodes]);

  // Drag-and-drop from palette
  const onDragOver = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
  }, []);

  const onDrop = useCallback(
    (event: React.DragEvent) => {
      event.preventDefault();
      const deviceTypeId = event.dataTransfer.getData('application/reactflow-devicetypeid');
      if (!deviceTypeId) return toast.error('Unknown dropped node type');

      const position = screenToFlowPosition({
        x: event.clientX,
        y: event.clientY,
      });

      addNode(deviceTypeId, position);
    },
    [screenToFlowPosition, addNode],
  );

  // Keyboard shortcuts
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      const meta = e.metaKey || e.ctrlKey;
      if (meta && e.key === 'z' && !e.shiftKey) {
        e.preventDefault();
        undo();
      }
      if (meta && (e.key === 'y' || (e.key === 'z' && e.shiftKey))) {
        e.preventDefault();
        redo();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [undo, redo]);

  const selectedNodes = nodes.filter((n) => n.selected);
  const selectedEdges = edges.filter((e) => (e as Edge & { selected?: boolean }).selected);

  function handleDelete() {
    const hasRegisteredNode = selectedNodes.some((node) => {
      const device = getDeviceByCanvasNodeId(node.id);
      return device && device.registrationState !== 'UNREGISTERED';
    });

    if (hasRegisteredNode) {
      const confirmed = window.confirm('This device is REGISTERED. Deleting will mark it ORPHANED. Continue?');
      if (!confirmed) return;
    }

    deleteElements({ nodes: selectedNodes, edges: selectedEdges });
  }

  // ApplyRun status for toolbar
  const { data: applyStatus } = trpc.provision.status.useQuery({ orgId, siteGroupId });

  // Controlled Apply modal state (shared by Apply button + Re-run button)
  const [applyOpen, setApplyOpen] = useState(false);
  const hasOrphans = useMemo(() => nodes.some((n) => (n.data as { __orphan?: boolean })?.__orphan), [nodes]);
  const nodesWithUi = nodes.map((node) => node.type === 'broker'
    ? {
        ...node,
        data: {
          ...(node.data as Record<string, unknown>),
          onShowSiteDetail: (siteId: string) => {
            window.location.href = `/orgs/${orgId}/projects/${projectId}/sites/${siteGroupId}/brokers?focusSite=${siteId}`;
          },
        },
      }
    : node);

  return (
    <CanvasContextProvider orgId={orgId} siteGroupId={siteGroupId}>
    <>
    <div className="flex h-full min-h-[600px] flex-col gap-0">
      {/* Toolbar */}
      <div className="flex items-center justify-between border-b bg-background px-3 py-2 gap-2">
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            onClick={undo}
            disabled={!canUndo}
            title="Undo (⌘Z)"
            aria-label="Undo"
          >
            <RotateCcw className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={redo}
            disabled={!canRedo}
            title="Redo (⌘⇧Z)"
            aria-label="Redo"
          >
            <RotateCw className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={handleDelete}
            disabled={selectedNodes.length === 0 && selectedEdges.length === 0}
            title="Delete selected"
            aria-label="Delete selected"
          >
            <Trash2 className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => fitView({ padding: 0.2 })}
            title="Fit view"
            aria-label="Fit view"
          >
            <Maximize2 className="h-4 w-4" />
          </Button>
        </div>

        <div className="flex items-center gap-3">
          {/* Save status */}
          <span className="text-xs text-muted-foreground">
            {isDirty ? 'Unsaved changes' : lastSaved ? `Saved ${formatRelative(lastSaved)}` : ''}
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={handleManualSave}
            disabled={hasOrphans || !isDirty || saveMutation.isPending}
            title="Save now (⌘S)"
            aria-label="Save now"
          >
            {saveMutation.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Save className="h-4 w-4" />
            )}
            <span className="ml-1">Save</span>
          </Button>

          {/* Apply run status */}
          {applyStatus && (
            <span
              className={cn(
                'text-xs font-medium',
                applyStatus.success ? 'text-green-600' : 'text-red-600',
              )}
            >
              {applyStatus.success
                ? `Last applied: ${formatRelative(new Date(applyStatus.createdAt))}`
                : 'Last apply failed'}
            </span>
          )}
          {/* Re-run button when last apply failed */}
          {applyStatus && !applyStatus.success && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setApplyOpen(true)}
              aria-label="Re-run apply"
            >
              Re-run
            </Button>
          )}

          {/* SSE status */}
          <span
            className={cn(
              'flex items-center gap-1 text-xs',
              sseStatus === 'connected' && 'text-green-600',
              sseStatus === 'connecting' && 'text-yellow-600',
              (sseStatus === 'disconnected' || sseStatus === 'error') && 'text-gray-400',
            )}
            aria-label={`SSE: ${sseStatus}`}
          >
            {sseStatus === 'connected' && <Wifi className="h-3 w-3" />}
            {sseStatus === 'connecting' && <Loader2 className="h-3 w-3 animate-spin" />}
            {(sseStatus === 'disconnected' || sseStatus === 'error') && <WifiOff className="h-3 w-3" />}
            {sseStatus === 'connected' ? 'Live' : sseStatus === 'connecting' ? 'Connecting…' : 'Disconnected'}
          </span>

          <SimulationToggle orgId={orgId} siteGroupId={siteGroupId} />
          <TopicSchemaPill />

          <Button size="sm" onClick={() => setApplyOpen(true)} aria-label="Apply pipeline configuration" disabled={hasOrphans} title={hasOrphans ? 'N nodes have unknown device types — migrate or delete before saving/applying' : undefined}>
            Apply
          </Button>
        </div>
      </div>

      {/* Canvas area with sidebar */}
      <div className="flex flex-1 overflow-hidden">
        {/* Left palette */}
        <div className="p-2">
          <NodePalette />
        </div>

        {/* Flow canvas */}
        <div
          ref={reactFlowWrapper}
          className="relative flex-1"
          onDragOver={onDragOver}
          onDrop={onDrop}
        >
          {/* Empty state hint — shown when canvas has no nodes */}
          {nodes.length === 0 && (
            <div
              className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center"
              aria-hidden
            >
              <p className="rounded-lg border border-dashed bg-background/80 px-6 py-4 text-sm text-muted-foreground backdrop-blur-sm">
                Drag node types from the panel to start
              </p>
            </div>
          )}
          <ReactFlow
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            nodes={nodesWithUi as any}
            edges={edges}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={(connection) => { if (handleIsValidConnection(connection)) onConnect(connection); }}
            isValidConnection={handleIsValidConnection}
            nodeTypes={NODE_TYPES}
            deleteKeyCode={['Backspace', 'Delete']}
            fitView
            fitViewOptions={{ padding: 0.2 }}
            proOptions={{ hideAttribution: true }}
          >
            <Background />
            <Controls aria-label="Canvas controls" />
            <MiniMap nodeBorderRadius={8} aria-label="Mini map" />
          </ReactFlow>
        </div>
      </div>
    </div>

    {/* Apply modal — controlled from toolbar Apply + Re-run buttons */}
    <ApplyModal
      open={applyOpen}
      onClose={() => setApplyOpen(false)}
      orgId={orgId}
      siteGroupId={siteGroupId}
    />
    </>
    </CanvasContextProvider>
  );
}

function formatRelative(date: Date): string {
  const diffMs = Date.now() - date.getTime();
  const diffSec = Math.floor(diffMs / 1000);
  if (diffSec < 60) return 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  return `${diffHr}h ago`;
}

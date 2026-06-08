'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import { validateConnection, getDeviceType, registerRuntimeDeviceType, type DeviceType } from '@controlai-web/shared-types';
import DeviceNode from './nodes/device-node';
import OrphanNode from './nodes/orphan-node';
import { NodePalette } from './node-palette';
import { TopicSchemaPill } from '@/components/canvas/topic-schema-pill';
import { ApplyModal } from './apply-modal';
import { CanvasContextProvider } from './canvas-context';
import { trpc } from '@/lib/trpc/client';
import { RotateCcw, RotateCw, Trash2, Maximize2, Loader2, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

/* eslint-disable @typescript-eslint/no-explicit-any */
const NODE_TYPES: NodeTypes = { sensor: DeviceNode as any, gateway: DeviceNode as any, broker: DeviceNode as any, ingest: DeviceNode as any, tsdb: DeviceNode as any, timescaledb: DeviceNode as any, monitoring: DeviceNode as any, orphan: OrphanNode as any };
/* eslint-enable @typescript-eslint/no-explicit-any */

interface CanvasProps {
  orgId: string;
  projectId: string;
  siteGroupId: string;
  siteId?: string;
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

// Module-level sentinel: tracks the last siteGroupId for which the canvas store was reset.
// Persists across component unmounts so returning to the same tab (remount with identical
// siteGroupId) does NOT re-trigger the reset — only a real site change does.
let lastResetSiteGroupId: string | null = null;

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

  // Reset the canvas store only on a REAL site change (siteGroupId differs from the last
  // reset). Same-site remounts — e.g. returning to the Canvas tab — must NOT wipe the
  // persisted store (nodes/edges/nodeDevices) because that would briefly unbind every
  // device's live telemetry until device.list refetches. The module-level
  // `lastResetSiteGroupId` survives component unmount, so returning to the same tab
  // with the same siteGroupId is detected and the reset is skipped.
  useEffect(() => {
    if (lastResetSiteGroupId === siteGroupId) return;
    lastResetSiteGroupId = siteGroupId;
    loadConfig([], []);
    // Clear previous site's device map here (site change) rather than inside
    // loadConfig, so same-site refetches after save don't wipe live telemetry state.
    useCanvasStore.getState().bulkSetNodeDevices([]);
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
    async (event: React.DragEvent) => {
      event.preventDefault();
      const deviceTypeId = event.dataTransfer.getData('application/reactflow-devicetypeid');
      if (!deviceTypeId) return toast.error('Unknown dropped node type');

      const position = screenToFlowPosition({
        x: event.clientX,
        y: event.clientY,
      });

      // The client runtime registry is seeded from code manifests only; DB-derived
      // device types (admin catalog / inferred from signal) are not present until
      // lazily fetched. Hydrate the registry on demand before addNode asserts.
      if (!getDeviceType(deviceTypeId)) {
        try {
          const version: unknown = await trpcUtils.deviceType.get.fetch({ id: deviceTypeId });
          const manifest = (version as { manifest?: unknown }).manifest;
          registerRuntimeDeviceType(manifest as DeviceType);
        } catch {
          void trpcUtils.deviceType.list.invalidate();
          return toast.error('이 디바이스 타입은 더 이상 존재하지 않습니다. 팔레트를 새로고침했습니다.');
        }
      }

      addNode(deviceTypeId, position);
      // trpcUtils is a stable ref from useUtils(); omit to prevent deep type inference
      // eslint-disable-next-line react-hooks/exhaustive-deps
    },
    [screenToFlowPosition, addNode],
  );

  const selectedNodes = nodes.filter((n) => n.selected);
  const selectedEdges = edges.filter((e) => (e as Edge & { selected?: boolean }).selected);

  // Delete confirmation dialog
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<{
    nodes: typeof selectedNodes;
    edges: typeof selectedEdges;
  } | null>(null);

  function handleDelete() {
    if (selectedNodes.length === 0 && selectedEdges.length === 0) return;
    setPendingDelete({ nodes: selectedNodes, edges: selectedEdges });
    setDeleteDialogOpen(true);
  }

  function confirmDelete() {
    if (pendingDelete) {
      deleteElements({ nodes: pendingDelete.nodes, edges: pendingDelete.edges });
    }
    setDeleteDialogOpen(false);
    setPendingDelete(null);
  }

  function cancelDelete() {
    setDeleteDialogOpen(false);
    setPendingDelete(null);
  }

  const releasedCount = (pendingDelete?.nodes ?? []).filter((node) => {
    const device = getDeviceByCanvasNodeId(node.id);
    return device && device.registrationState !== 'UNREGISTERED';
  }).length;

  // Keyboard shortcuts (undo/redo + delete via dialog)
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
      if ((e.key === 'Backspace' || e.key === 'Delete') && !meta) {
        const tag = (e.target as HTMLElement).tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || (e.target as HTMLElement).isContentEditable) return;
        handleDelete();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
    // handleDelete is re-created on every render (reads current selectedNodes/selectedEdges
    // via closure). Including selectedNodes/selectedEdges in deps ensures the handler is
    // re-registered whenever the selection changes so keyboard delete always acts on the
    // current selection.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [undo, redo, selectedNodes, selectedEdges]);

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
    <CanvasContextProvider orgId={orgId} siteGroupId={siteGroupId} projectId={projectId}>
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
            deleteKeyCode={null}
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

    {/* Delete confirmation dialog */}
    <Dialog open={deleteDialogOpen} onOpenChange={(open) => { if (!open) cancelDelete(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Delete selected nodes?</DialogTitle>
          <DialogDescription>
            {releasedCount > 0
              ? `${releasedCount} registered ${releasedCount === 1 ? 'device' : 'devices'} will be released back to the registration list. This cannot be undone.`
              : 'The selected nodes will be permanently removed from the canvas. This cannot be undone.'}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={cancelDelete}>
            Cancel
          </Button>
          <Button variant="destructive" onClick={confirmDelete}>
            Delete
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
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

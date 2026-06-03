'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Node,
  type NodeTypes,
  type NodeChange,
  applyNodeChanges,
} from '@xyflow/react';
import { trpc } from '@/lib/trpc/client';
import { useFloorPlanMode } from '@/hooks/use-floor-plan-mode';
import { useSiteInbound } from '@/hooks/use-site-inbound';
import { useCanvasStore } from '@/stores/canvas-store';
import { pctToPx, pxToPct } from '@/lib/floor-plan/coords';
import FloorPlanDeviceNode, {
  type FloorPlanDeviceNodeData,
} from './floor-plan-device-node';
import FloorPlanBackgroundNode, {
  type FloorPlanBackgroundNodeData,
} from './floor-plan-background-node';
import { UnplacedDevicesSidebar } from './unplaced-devices-sidebar';
import { cn } from '@/lib/utils';
import type { FloorPlanViewMode } from '@controlai-web/shared-types';
import type { Device } from '@controlai-web/db';

// ─── Types ────────────────────────────────────────────────────────────────────

interface FloorPlanData {
  id: string;
  imageUrl: string | null;
  imageWidth: number | null;
  imageHeight: number | null;
  [key: string]: unknown;
}

interface FloorPlanEditorProps {
  orgId: string;
  /** Site primary key — passed as siteGroupId to device queries and SSE hook */
  siteId: string;
  floorPlan: FloorPlanData;
}

// ─── Node types (defined outside component to avoid re-creation on every render) ─

/* eslint-disable @typescript-eslint/no-explicit-any */
const FLOOR_PLAN_NODE_TYPES: NodeTypes = {
  floorPlanDevice: FloorPlanDeviceNode as any,
  floorPlanBackground: FloorPlanBackgroundNode as any,
};
/* eslint-enable @typescript-eslint/no-explicit-any */

/** Stable ID for the synthetic background node — distinct from any placement id. */
const BG_NODE_ID = '__floorplan-bg__';

// Stable empty-array references shared across renders so query fallbacks never
// produce a new array identity (see the loading-loop note at the query sites).
// Typed as never[] so the `?? EMPTY` fallbacks don't union with the large tRPC
// inferred row types (avoids TS2589 deep-instantiation); downstream `as` casts
// recover the concrete element types where needed.
const EMPTY_PLACEMENTS: never[] = [];
const EMPTY_DEVICES: never[] = [];
const EMPTY_DEVICE_TYPES: never[] = [];

// ─── Helpers ──────────────────────────────────────────────────────────────────

function buildNodes(
  placements: Array<{ id: string; deviceKey: string; x: number; y: number }>,
  devices: Device[],
  imageWidth: number,
  imageHeight: number,
  viewMode: FloorPlanViewMode,
): Node[] {
  return placements.map((p) => {
    const device = devices.find((d) => d.deviceKey === p.deviceKey);
    return {
      id: p.id,
      type: 'floorPlanDevice',
      position: {
        x: pctToPx(p.x, imageWidth),
        y: pctToPx(p.y, imageHeight),
      },
      data: {
        deviceKey: p.deviceKey,
        name: device?.canvasNodeId ?? p.deviceKey,
        registrationState: device?.registrationState ?? 'UNREGISTERED',
        viewMode,
      } satisfies FloorPlanDeviceNodeData,
      draggable: false, // controlled by editMode
    };
  });
}

// ─── Inner editor (uses useReactFlow — must be a child of ReactFlowProvider) ──

interface InnerEditorProps {
  orgId: string;
  siteId: string;
  floorPlan: FloorPlanData;
}

function InnerEditor({ orgId, siteId, floorPlan }: InnerEditorProps) {
  const { screenToFlowPosition } = useReactFlow();
  const [mode, setMode] = useFloorPlanMode(floorPlan.id);
  const [editMode, setEditMode] = useState(false);
  const [nodes, setNodes] = useState<Node[]>([]);
  const containerRef = useRef<HTMLDivElement>(null);

  const imageWidth = floorPlan.imageWidth ?? 1;
  const imageHeight = floorPlan.imageHeight ?? 1;

  // ── tRPC data ─────────────────────────────────────────────────────────────

  // Stable empty-array fallbacks: destructuring defaults (`= []`) create a NEW
  // array reference every render while the query data is undefined (loading),
  // which would make the node-building effect's dependency array change every
  // render and trigger an infinite setNodes loop ("Maximum update depth").
  const { data: placementsData } = trpc.devicePlacement.listByFloorPlan.useQuery({
    orgId,
    floorPlanId: floorPlan.id,
  });
  const placements = placementsData ?? EMPTY_PLACEMENTS;

  const { data: allDevicesData } = trpc.device.list.useQuery({
    orgId,
    siteGroupId: siteId,
  });
  const allDevices = allDevicesData ?? EMPTY_DEVICES;

  const { data: deviceTypesData } = trpc.deviceType.list.useQuery({ take: 200 });
  const deviceTypes = deviceTypesData ?? EMPTY_DEVICE_TYPES;

  const deviceTypeLabels = useMemo(() => {
    const m = new Map<string, { displayName: string; category: string }>();
    for (const dt of deviceTypes as Array<{ id: string; displayName: string; category: string }>) {
      m.set(dt.id, { displayName: dt.displayName, category: dt.category });
    }
    return m;
  }, [deviceTypes]);

  const upsertMutation = trpc.devicePlacement.upsert.useMutation();
  const deleteMutation = trpc.devicePlacement.delete.useMutation();
  const trpcUtils = trpc.useUtils();

  // ── Build nodes from placements ───────────────────────────────────────────

  useEffect(() => {
    const devices = allDevices as unknown as Device[];
    const deviceNodes = buildNodes(
      placements as Array<{ id: string; deviceKey: string; x: number; y: number }>,
      devices,
      imageWidth,
      imageHeight,
      mode,
    ).map((n) => ({ ...n, draggable: editMode }));

    // Background node lives at the origin with exact image dimensions so device
    // nodes (positioned via pctToPx in the same coordinate space) overlay it 1:1.
    const bgNode: Node = {
      id: BG_NODE_ID,
      type: 'floorPlanBackground',
      position: { x: 0, y: 0 },
      data: {
        imageUrl: floorPlan.imageUrl ?? '',
        width: imageWidth,
        height: imageHeight,
      } satisfies FloorPlanBackgroundNodeData,
      draggable: false,
      selectable: false,
      focusable: false,
      deletable: false,
      zIndex: -1,
      style: { width: imageWidth, height: imageHeight },
    };

    setNodes([bgNode, ...deviceNodes]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placements, allDevices, imageWidth, imageHeight]);

  // When mode changes, update only data.viewMode on device nodes — background node is unaffected
  useEffect(() => {
    setNodes((prev) =>
      prev.map((n) => {
        if (n.type === 'floorPlanBackground') return n;
        return { ...n, data: { ...(n.data as FloorPlanDeviceNodeData), viewMode: mode } };
      }),
    );
  }, [mode]);

  // When editMode changes, update draggable flag on device nodes only — bg node stays non-draggable
  useEffect(() => {
    setNodes((prev) =>
      prev.map((n) => {
        if (n.type === 'floorPlanBackground') return n;
        return { ...n, draggable: editMode };
      }),
    );
  }, [editMode]);

  // ── SSE — mounted ONCE; independent of view mode ──────────────────────────

  const updateNodeTelemetry = useCanvasStore((s) => s.updateNodeTelemetry);

  useSiteInbound({
    orgId,
    siteGroupId: siteId,
    enabled: true,
    onMessage: (msg) => {
      if (!msg) return;
      const readings = (msg as { readings?: Array<{ sensorId: string; value: number; ts?: number }> }).readings;
      for (const reading of readings ?? []) {
        updateNodeTelemetry(reading.sensorId, 'ok', 0, {
          ts: reading.ts ?? Date.now(),
          value: reading.value,
        });
      }
    },
  });

  // ── Node changes (position via drag) ─────────────────────────────────────

  const onNodesChange = useCallback(
    (changes: NodeChange<Node>[]) => setNodes((nds) => applyNodeChanges(changes, nds)),
    [],
  );

  const onNodeDragStop = useCallback(
    async (_event: React.MouseEvent, node: Node) => {
      if (!editMode) return;
      const xPct = pxToPct(node.position.x, imageWidth);
      const yPct = pxToPct(node.position.y, imageHeight);
      // node.id is placementId (set in buildNodes); data.deviceKey is the device
      const data = node.data as FloorPlanDeviceNodeData;
      await upsertMutation.mutateAsync({
        orgId,
        floorPlanId: floorPlan.id,
        deviceKey: data.deviceKey,
        x: xPct,
        y: yPct,
      });
      await trpcUtils.devicePlacement.listByFloorPlan.invalidate({ orgId, floorPlanId: floorPlan.id });
    },
    [editMode, imageWidth, imageHeight, orgId, floorPlan.id, upsertMutation, trpcUtils],
  );

  // ── Drop from sidebar ─────────────────────────────────────────────────────

  const onDragOver = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
  }, []);

  const onDrop = useCallback(
    async (event: React.DragEvent) => {
      event.preventDefault();
      if (!editMode) return;
      const deviceKey = event.dataTransfer.getData('application/floor-plan-device-key');
      if (!deviceKey) return;

      const position = screenToFlowPosition({ x: event.clientX, y: event.clientY });
      const xPct = pxToPct(position.x, imageWidth);
      const yPct = pxToPct(position.y, imageHeight);

      await upsertMutation.mutateAsync({
        orgId,
        floorPlanId: floorPlan.id,
        deviceKey,
        x: xPct,
        y: yPct,
      });
      await trpcUtils.devicePlacement.listByFloorPlan.invalidate({ orgId, floorPlanId: floorPlan.id });
    },
    [editMode, screenToFlowPosition, imageWidth, imageHeight, orgId, floorPlan.id, upsertMutation, trpcUtils],
  );

  // ── Keyboard: Delete/Backspace to remove selected placement ──────────────

  useEffect(() => {
    async function handleKeyDown(e: KeyboardEvent) {
      if (!editMode) return;
      if (e.key !== 'Delete' && e.key !== 'Backspace') return;
      const selected = nodes.filter((n) => n.selected);
      if (selected.length === 0) return;
      e.preventDefault();
      for (const node of selected) {
        await deleteMutation.mutateAsync({ orgId, placementId: node.id });
      }
      await trpcUtils.devicePlacement.listByFloorPlan.invalidate({ orgId, floorPlanId: floorPlan.id });
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [editMode, nodes, orgId, floorPlan.id, deleteMutation, trpcUtils]);

  // ── Derived: placed device keys for sidebar ───────────────────────────────

  const placedDeviceKeys = new Set(
    (placements as Array<{ deviceKey: string }>).map((p) => p.deviceKey),
  );

  const devices = allDevices as unknown as Device[];

  return (
    <div className="flex h-full min-h-[600px] flex-col">
      {/* Toolbar */}
      <div className="flex items-center gap-3 border-b bg-background px-3 py-2">
        <button
          className={cn(
            'rounded px-3 py-1 text-sm font-medium',
            mode === 'simple' ? 'bg-primary text-primary-foreground' : 'bg-muted',
          )}
          onClick={() => setMode('simple')}
          aria-pressed={mode === 'simple'}
        >
          Simple
        </button>
        <button
          className={cn(
            'rounded px-3 py-1 text-sm font-medium',
            mode === 'detailed' ? 'bg-primary text-primary-foreground' : 'bg-muted',
          )}
          onClick={() => setMode('detailed')}
          aria-pressed={mode === 'detailed'}
        >
          Detailed
        </button>

        <div className="ml-auto flex items-center gap-2">
          <button
            className={cn(
              'rounded px-3 py-1 text-sm font-medium',
              editMode ? 'bg-orange-500 text-white' : 'bg-muted',
            )}
            onClick={() => setEditMode((prev) => !prev)}
            aria-pressed={editMode}
            data-testid="edit-mode-toggle"
          >
            {editMode ? 'Editing' : 'Edit layout'}
          </button>
        </div>
      </div>

      {/* Main area */}
      <div className="flex flex-1 overflow-hidden">
        {/* Sidebar — only visible in edit mode */}
        {editMode && (
          <div className="w-56 shrink-0 overflow-y-auto border-r bg-background p-2" data-testid="unplaced-sidebar">
            <UnplacedDevicesSidebar
              devices={devices}
              placedDeviceKeys={placedDeviceKeys}
              enabled={editMode}
              deviceTypeLabels={deviceTypeLabels}
            />
          </div>
        )}

        {/* Canvas — flex-1 so ReactFlow gets a proper sized viewport */}
        <div
          ref={containerRef}
          className="relative flex-1"
          onDragOver={onDragOver}
          onDrop={onDrop}
          data-testid="fp-canvas-container"
        >
          <ReactFlow
            nodes={nodes}
            edges={[]}
            onNodesChange={onNodesChange}
            onNodeDragStop={onNodeDragStop}
            nodeTypes={FLOOR_PLAN_NODE_TYPES}
            nodesDraggable={editMode}
            nodesConnectable={false}
            elementsSelectable={editMode}
            panOnDrag={!editMode}
            zoomOnScroll={false}
            fitView
            fitViewOptions={{ padding: 0.1 }}
            deleteKeyCode={null}
            proOptions={{ hideAttribution: true }}
            style={{ background: 'transparent' }}
          />
        </div>
      </div>
    </div>
  );
}

// ─── Public export — wraps InnerEditor in ReactFlowProvider ───────────────────

export function FloorPlanEditor({ orgId, siteId, floorPlan }: FloorPlanEditorProps) {
  return (
    <ReactFlowProvider>
      <InnerEditor orgId={orgId} siteId={siteId} floorPlan={floorPlan} />
    </ReactFlowProvider>
  );
}

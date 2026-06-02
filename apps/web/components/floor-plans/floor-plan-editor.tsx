'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ReactFlow,
  Background,
  Controls,
  useNodesState,
  useViewport,
  type Node,
  type NodeChange,
  type OnNodesDelete,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import Image from 'next/image';
import { trpc } from '@/lib/trpc/client';
import { cn } from '@/lib/utils';
import { useCanvasStore } from '@/stores/canvas-store';
import { useSiteInbound, isBrokerMessage } from '@/hooks/use-site-inbound';
import { useFloorPlanMode } from '@/hooks/use-floor-plan-mode';
import { FloorPlanDeviceNode, type FloorPlanNodeData } from './floor-plan-device-node';
import { UnplacedDevicesSidebar, type UnplacedDevice } from './unplaced-devices-sidebar';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { pctToPixel, pixelToPct } from '@controlai-web/shared-types';
import { Edit3, Eye, Layers } from 'lucide-react';

// ─── Node types registry ──────────────────────────────────────────────────────

const nodeTypes = {
  floorPlanDevice: FloorPlanDeviceNode,
} as const;

// ─── Background image component (inside ReactFlow, synced to viewport) ────────

function FloorPlanBackground({
  imageUrl,
  imageWidth,
  imageHeight,
}: {
  imageUrl: string;
  imageWidth: number;
  imageHeight: number;
}) {
  const { x, y, zoom } = useViewport();

  return (
    <div
      style={{
        position: 'absolute',
        left: 0,
        top: 0,
        width: imageWidth,
        height: imageHeight,
        transform: `translate(${x}px, ${y}px) scale(${zoom})`,
        transformOrigin: '0 0',
        pointerEvents: 'none',
        zIndex: 0,
      }}
      aria-hidden="true"
    >
      <Image
        src={imageUrl}
        alt="Floor plan"
        width={imageWidth}
        height={imageHeight}
        className="block"
        priority
        unoptimized={imageUrl.includes('localhost')}
      />
    </div>
  );
}

// ─── Types ─────────────────────────────────────────────────────────────────────

interface FloorPlanEditorProps {
  orgId: string;
  siteId: string;
  floorPlanId: string;
  floorPlan: {
    id: string;
    name: string;
    imageUrl?: string | null;
    imageWidth?: number | null;
    imageHeight?: number | null;
  };
}

// ─── Main editor ──────────────────────────────────────────────────────────────

export function FloorPlanEditor({
  orgId,
  siteId,
  floorPlanId,
  floorPlan,
}: FloorPlanEditorProps) {
  const reactFlowWrapper = useRef<HTMLDivElement>(null);
  const [editMode, setEditMode] = useState(false);
  const [viewMode, setViewMode] = useFloorPlanMode(floorPlanId);

  const updateNodeTelemetry = useCanvasStore((s) => s.updateNodeTelemetry);
  const setSseStatus = useCanvasStore((s) => s.setSseStatus);
  const bulkSetNodeDevices = useCanvasStore((s) => s.bulkSetNodeDevices);

  // ── tRPC queries ────────────────────────────────────────────────────────────

  const { data: placements = [] } = trpc.devicePlacement.listByFloorPlan.useQuery({
    orgId,
    floorPlanId,
  });

  const { data: siteDevices = [] } = trpc.device.list.useQuery({ orgId, siteId });

  const utils = trpc.useUtils();
  const upsertPlacement = trpc.devicePlacement.upsert.useMutation({
    onSuccess: () => utils.devicePlacement.listByFloorPlan.invalidate({ orgId, floorPlanId }),
  });
  const deletePlacement = trpc.devicePlacement.delete.useMutation({
    onSuccess: () => utils.devicePlacement.listByFloorPlan.invalidate({ orgId, floorPlanId }),
  });

  // ── Devices ─────────────────────────────────────────────────────────────────

  const imageWidth = floorPlan.imageWidth ?? 1000;
  const imageHeight = floorPlan.imageHeight ?? 800;

  // Build a map of deviceKey → device
  const deviceMap = useMemo(
    () => new Map(siteDevices.map((d: any) => [d.deviceKey, d])),
    [siteDevices],
  );

  // Placed deviceKeys
  const placedKeys = useMemo(
    () => new Set(placements.map((p: any) => p.deviceKey)),
    [placements],
  );

  // Sync devices to canvas-store so SSE telemetry lands on correct canvasNodeId
  useEffect(() => {
    if (!siteDevices.length) return;
    bulkSetNodeDevices(
      siteDevices.map((d: any) => ({
        canvasNodeId: d.canvasNodeId,
        device: {
          deviceKey: d.deviceKey,
          deviceTypeId: d.deviceTypeId,
          registrationState: d.registrationState,
          realUuid: d.realUuid ?? null,
          shadowUuid: d.shadowUuid,
          parentDeviceKey: d.parentDeviceKey ?? null,
          siteId: d.siteId,
          simulationDesired: d.simulationDesired,
          config: d.config ?? {},
        },
      })),
    );
  }, [siteDevices, bulkSetNodeDevices]);

  // Unplaced sidebar devices
  const unplacedDevices = useMemo<UnplacedDevice[]>(
    () =>
      siteDevices
        .filter((d: any) => !placedKeys.has(d.deviceKey))
        .map((d: any) => ({
          deviceKey: d.deviceKey,
          canvasNodeId: d.canvasNodeId,
          label: d.config?.label ?? d.deviceKey.slice(0, 8),
          deviceTypeId: d.deviceTypeId,
          registrationState: d.registrationState as UnplacedDevice['registrationState'],
        })),
    [siteDevices, placedKeys],
  );

  // ── xyflow nodes ─────────────────────────────────────────────────────────────

  function placementToNode(p: any): Node<FloorPlanNodeData> {
    const device = deviceMap.get(p.deviceKey) as any;
    return {
      id: p.deviceKey,
      type: 'floorPlanDevice',
      position: {
        x: pctToPixel(p.x, imageWidth),
        y: pctToPixel(p.y, imageHeight),
      },
      data: {
        deviceKey: p.deviceKey,
        canvasNodeId: device?.canvasNodeId ?? p.deviceKey,
        label: device?.config?.label ?? p.deviceKey.slice(0, 8),
        deviceTypeId: device?.deviceTypeId ?? '',
        registrationState: device?.registrationState ?? 'UNREGISTERED',
        viewMode,
      },
      draggable: editMode,
      selectable: true,
      deletable: editMode,
    };
  }

  const initialNodes = useMemo(
    () => placements.map((p: any) => placementToNode(p)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [placements, deviceMap, imageWidth, imageHeight, editMode, viewMode],
  );

  const [nodes, setNodes, onNodesChange] = useNodesState<Node<FloorPlanNodeData>>(initialNodes);

  // Keep nodes in sync with server data + mode + edit mode
  useEffect(() => {
    setNodes(placements.map((p: any) => placementToNode(p)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placements, viewMode, editMode, deviceMap]);

  // ── SSE telemetry ───────────────────────────────────────────────────────────

  useSiteInbound({
    orgId,
    siteGroupId: siteId,
    onMessage: (msg) => {
      if (!isBrokerMessage(msg)) return;
      const readings = (msg as any).readings as Array<{ sensorId: string; value: number; ts?: number }> | undefined;
      if (!readings?.length) return;
      // Find the device by matching canvasNodeId (from the canvas store)
      // msg.clientId corresponds to a device's canvasNodeId in the broker stream
      const canvasNodeId = (msg as any).clientId as string | undefined;
      if (!canvasNodeId) return;
      const reading = readings[0];
      updateNodeTelemetry(canvasNodeId, 'HEALTHY', 1, {
        ts: reading.ts ?? Date.now(),
        value: reading.value,
      });
    },
    onStatusChange: setSseStatus,
  });

  // ── Drag-drop from sidebar ──────────────────────────────────────────────────

  const onDragOver = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  }, []);

  const onDrop = useCallback(
    (event: React.DragEvent) => {
      if (!editMode) return;
      event.preventDefault();

      const raw = event.dataTransfer.getData('application/floorplan-device');
      if (!raw) return;

      let device: UnplacedDevice;
      try {
        device = JSON.parse(raw) as UnplacedDevice;
      } catch {
        return;
      }

      const wrapper = reactFlowWrapper.current;
      if (!wrapper) return;

      const bounds = wrapper.getBoundingClientRect();
      // Compute drop position relative to the wrapper
      const dropX = event.clientX - bounds.left;
      const dropY = event.clientY - bounds.top;

      // Convert to percentage coordinates
      const xPct = pixelToPct(dropX, bounds.width) * (bounds.width / imageWidth);
      const yPct = pixelToPct(dropY, bounds.height) * (bounds.height / imageHeight);

      upsertPlacement.mutate({
        orgId,
        floorPlanId,
        deviceKey: device.deviceKey,
        x: Math.max(0, Math.min(100, xPct * 100)),
        y: Math.max(0, Math.min(100, yPct * 100)),
      });
    },
    [editMode, orgId, floorPlanId, upsertPlacement, imageWidth, imageHeight],
  );

  // ── Node drag stop → save position ─────────────────────────────────────────

  const onNodeDragStop = useCallback(
    (_event: React.MouseEvent, node: Node<FloorPlanNodeData>) => {
      if (!editMode) return;
      const xPct = pixelToPct(node.position.x, imageWidth);
      const yPct = pixelToPct(node.position.y, imageHeight);
      upsertPlacement.mutate({
        orgId,
        floorPlanId,
        deviceKey: node.id,
        x: xPct,
        y: yPct,
      });
    },
    [editMode, orgId, floorPlanId, upsertPlacement, imageWidth, imageHeight],
  );

  // ── Delete key → remove placement ──────────────────────────────────────────

  const onNodesDelete: OnNodesDelete<Node<FloorPlanNodeData>> = useCallback(
    (deleted) => {
      if (!editMode) return;
      deleted.forEach((node) => {
        deletePlacement.mutate({
          orgId,
          floorPlanId,
          deviceKey: node.id,
        });
      });
    },
    [editMode, orgId, floorPlanId, deletePlacement],
  );

  // Block node changes (drag) when edit mode is off
  const handleNodesChange = useCallback(
    (changes: NodeChange<Node<FloorPlanNodeData>>[]) => {
      if (!editMode) {
        // Only allow selection changes; block position/drag changes
        const safeChanges = changes.filter((c) => c.type === 'select' || c.type === 'dimensions');
        onNodesChange(safeChanges);
        return;
      }
      onNodesChange(changes);
    },
    [editMode, onNodesChange],
  );

  // ── Render ──────────────────────────────────────────────────────────────────

  const hasImage = !!floorPlan.imageUrl;

  return (
    <div className="flex h-full w-full overflow-hidden">
      {/* Main canvas */}
      <div className="relative flex-1 flex flex-col overflow-hidden">
        {/* Toolbar */}
        <div className="flex items-center gap-2 px-4 py-2 border-b bg-background z-10">
          <h2 className="text-sm font-semibold text-foreground flex-1 truncate">{floorPlan.name}</h2>

          {/* View mode toggle */}
          <div className="flex items-center rounded-md border overflow-hidden">
            <button
              onClick={() => setViewMode('simple')}
              className={cn(
                'flex items-center gap-1 px-2.5 py-1 text-xs transition-colors',
                viewMode === 'simple'
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:bg-accent',
              )}
              aria-pressed={viewMode === 'simple'}
              aria-label="Simple mode"
            >
              <Eye className="h-3 w-3" aria-hidden />
              Simple
            </button>
            <button
              onClick={() => setViewMode('detailed')}
              className={cn(
                'flex items-center gap-1 px-2.5 py-1 text-xs transition-colors border-l',
                viewMode === 'detailed'
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:bg-accent',
              )}
              aria-pressed={viewMode === 'detailed'}
              aria-label="Detailed mode"
            >
              <Layers className="h-3 w-3" aria-hidden />
              Detailed
            </button>
          </div>

          {/* Edit mode toggle */}
          <Button
            size="sm"
            variant={editMode ? 'default' : 'outline'}
            onClick={() => setEditMode((prev) => !prev)}
            aria-pressed={editMode}
            className="h-7 gap-1.5 text-xs"
          >
            <Edit3 className="h-3 w-3" aria-hidden />
            {editMode ? 'Editing' : 'Edit'}
          </Button>
        </div>

        {/* ReactFlow canvas */}
        <div className="relative flex-1" ref={reactFlowWrapper}>
          <ReactFlow
            nodes={nodes}
            edges={[]}
            nodeTypes={nodeTypes}
            onNodesChange={handleNodesChange}
            onNodeDragStop={onNodeDragStop}
            onNodesDelete={onNodesDelete}
            onDrop={onDrop}
            onDragOver={onDragOver}
            nodesDraggable={editMode}
            nodesConnectable={false}
            edgesReconnectable={false}
            deleteKeyCode={editMode ? 'Delete' : null}
            fitView
            fitViewOptions={{ padding: 0.1 }}
            className="bg-muted/30"
          >
            {/* Floor plan image background — synced to viewport transform */}
            {hasImage && (
              <FloorPlanBackground
                imageUrl={floorPlan.imageUrl!}
                imageWidth={imageWidth}
                imageHeight={imageHeight}
              />
            )}
            <Controls />
            {!hasImage && (
              <Background />
            )}
          </ReactFlow>

          {!hasImage && (
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
              <div className="text-center text-muted-foreground">
                <p className="text-sm">이 도면에는 업로드된 이미지가 없습니다.</p>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Unplaced devices sidebar — only in Edit mode */}
      {editMode && (
        <UnplacedDevicesSidebar devices={unplacedDevices} />
      )}
    </div>
  );
}

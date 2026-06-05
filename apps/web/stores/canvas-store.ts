'use client';

import { create } from 'zustand';
import {
  applyNodeChanges,
  applyEdgeChanges,
  type Node,
  type Edge,
  type NodeChange,
  type EdgeChange,
  type Connection,
  addEdge,
} from '@xyflow/react';
import {
  assertKnownDeviceType,
  defaultNodeData,
  getDeviceType,
} from '@controlai-web/shared-types';
import type { NodeData } from '@controlai-web/shared-types';
import { parsePayloadTopology } from '../../../packages/api/src/lib/payload-topology';

const MAX_HISTORY = 50;
type ManifestCanvasNodeData = {
  deviceTypeId?: string;
  deviceTypeVersion?: string;
  category?: string;
  label?: string;
  visual?: { iconRef?: string; accentColor?: string };
  config?: Record<string, unknown>;
  __orphan?: boolean;
  [k: string]: unknown;
};
type CanvasNodeData = NodeData | ManifestCanvasNodeData;

interface HistoryEntry {
  nodes: Node<CanvasNodeData>[];
  edges: Edge[];
}

export type DeviceRow = {
  deviceKey: string;
  deviceTypeId: string;
  registrationState: 'UNREGISTERED' | 'REGISTERING' | 'REGISTERED' | 'ORPHANED';
  realUuid?: string | null;
  shadowUuid: string;
  parentDeviceKey?: string | null;
  siteId?: string | null;
  simulationDesired: boolean;
  config: Record<string, unknown>;
};

export type SignalValue = { ts: number; value: number };

interface CanvasState {
  nodes: Node<CanvasNodeData>[];
  edges: Edge[];
  past: HistoryEntry[];
  future: HistoryEntry[];
  isDirty: boolean;
  lastSaved: Date | null;
  nodeDevices: Map<string, DeviceRow>;

  // Graph mutations (push to history)
  setNodes: (nodes: Node<CanvasNodeData>[]) => void;
  setEdges: (edges: Edge[]) => void;
  onNodesChange: (changes: NodeChange<Node<CanvasNodeData>>[]) => void;
  onEdgesChange: (changes: EdgeChange[]) => void;
  onConnect: (connection: Connection) => void;
  addNode: (deviceTypeId: string, position: { x: number; y: number }) => void;
  updateNodeData: (nodeId: string, data: Partial<CanvasNodeData>) => void;
  replaceDeviceType: (nodeId: string, newDeviceTypeId: string) => void;
  insertAutoCreatedNode: (
    spec: { deviceTypeId: string; parentNodeId: string; label: string },
    gatewayPosition: { x: number; y: number },
    idx: number,
  ) => string;
  createNodesFromPayload: (
    payload: unknown,
    gatewayPosition: { x: number; y: number },
  ) => { gatewayNodeId: string; childNodeIds: string[] };

  // Undo/redo
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;

  // Persistence state
  markSaved: () => void;
  markDirty: () => void;

  // Load from server
  loadConfig: (nodes: Node<CanvasNodeData>[], edges: Edge[]) => void;

  // Device map state
  setNodeDevice: (canvasNodeId: string, device: DeviceRow) => void;
  removeNodeDevice: (canvasNodeId: string) => void;
  bulkSetNodeDevices: (devices: Array<{ canvasNodeId: string; device: DeviceRow }>) => void;

  // Device selectors
  getDeviceByCanvasNodeId: (canvasNodeId: string) => DeviceRow | undefined;
}

function snapshot(state: { nodes: Node<CanvasNodeData>[]; edges: Edge[] }): HistoryEntry {
  return { nodes: [...state.nodes], edges: [...state.edges] };
}

function pushHistory(
  past: HistoryEntry[],
  current: HistoryEntry,
): HistoryEntry[] {
  const next = [...past, current];
  if (next.length > MAX_HISTORY) next.shift();
  return next;
}

export const useCanvasStore = create<CanvasState>((set, get) => ({
  nodes: [],
  edges: [],
  past: [],
  future: [],
  isDirty: false,
  lastSaved: null,
  nodeDevices: new Map(),
  canUndo: false,
  canRedo: false,

  setNodes: (nodes) => {
    const state = get();
    set({
      past: pushHistory(state.past, snapshot(state)),
      future: [],
      nodes,
      isDirty: true,
      canUndo: true,
      canRedo: false,
    });
  },

  setEdges: (edges) => {
    const state = get();
    set({
      past: pushHistory(state.past, snapshot(state)),
      future: [],
      edges,
      isDirty: true,
      canUndo: true,
      canRedo: false,
    });
  },

  onNodesChange: (changes) => {
    const state = get();
    const newNodes = applyNodeChanges(changes, state.nodes) as Node<NodeData>[];
    // Only push to history for structural changes (add/remove), not position drags
    const structural = changes.some((c) => c.type === 'add' || c.type === 'remove');
    if (structural) {
      set({
        past: pushHistory(state.past, snapshot(state)),
        future: [],
        nodes: newNodes,
        isDirty: true,
        canUndo: true,
        canRedo: false,
      });
    } else {
      set({ nodes: newNodes, isDirty: true });
    }
  },

  onEdgesChange: (changes) => {
    const state = get();
    const newEdges = applyEdgeChanges(changes, state.edges);
    const structural = changes.some((c) => c.type === 'add' || c.type === 'remove');
    if (structural) {
      set({
        past: pushHistory(state.past, snapshot(state)),
        future: [],
        edges: newEdges,
        isDirty: true,
        canUndo: true,
        canRedo: false,
      });
    } else {
      set({ edges: newEdges, isDirty: true });
    }
  },

  onConnect: (connection) => {
    const state = get();
    // Bundle awareness: if source handle belongs to a port with bundleSize > 1, thicken edge
    // and record the bundleSize in edge.data so renderers can show "×N" labels later.
    let bundleSize = 1;
    try {
      const sourceNode = state.nodes.find((n) => n.id === connection.source);
      const sourceTypeId = (sourceNode?.data as { deviceTypeId?: string } | undefined)?.deviceTypeId;
      if (sourceTypeId && connection.sourceHandle) {
        const mf = getDeviceType(sourceTypeId);
        // Strip instance suffix '-N' from expanded handle id, e.g. 'rs485-1' could mean either
        // base 'rs485-1' or expanded instance 1 of base 'rs485'. Prefer exact match first.
        const exact = (mf?.ports ?? []).find((p) => p.id === connection.sourceHandle);
        const stripped = connection.sourceHandle.replace(/-\d+$/, '');
        const fallback = exact ?? (mf?.ports ?? []).find((p) => p.id === stripped);
        bundleSize = (fallback as { bundleSize?: number } | undefined)?.bundleSize ?? 1;
      }
    } catch {
      bundleSize = 1;
    }
    const enriched = bundleSize > 1
      ? { ...connection, animated: false, data: { bundleSize }, style: { strokeWidth: Math.min(8, 1 + bundleSize) }, label: `×${bundleSize}`, labelStyle: { fontSize: 10, fontWeight: 600 } }
      : { ...connection, animated: false };
    const newEdges = addEdge(enriched, state.edges);
    set({
      past: pushHistory(state.past, snapshot(state)),
      future: [],
      edges: newEdges,
      isDirty: true,
      canUndo: true,
      canRedo: false,
    });
  },

  addNode: (deviceTypeOrNode, position) => {
    const state = get();
    const node: Node<CanvasNodeData> =
      typeof deviceTypeOrNode === 'string'
        ? (() => {
            assertKnownDeviceType(deviceTypeOrNode);
            const manifest = getDeviceType(deviceTypeOrNode)!;
            const currentVersion = (manifest as { currentVersion?: string }).currentVersion;
            return {
              id: crypto.randomUUID(),
              type: manifest.category,
              position: position!,
              data: {
                ...defaultNodeData(deviceTypeOrNode),
                deviceTypeVersion: currentVersion,
              },
            };
          })()
        : deviceTypeOrNode;
    const newNodes = [...state.nodes, node];
    set({
      past: pushHistory(state.past, snapshot(state)),
      future: [],
      nodes: newNodes,
      isDirty: true,
      canUndo: true,
      canRedo: false,
    });
  },

  updateNodeData: (nodeId, data) => {
    const state = get();
    const newNodes = state.nodes.map((n) =>
      n.id === nodeId ? { ...n, data: { ...n.data, ...data } } : n,
    );
    set({
      past: pushHistory(state.past, snapshot(state)),
      future: [],
      nodes: newNodes,
      isDirty: true,
      canUndo: true,
      canRedo: false,
    });
  },

  replaceDeviceType: (nodeId, newDeviceTypeId) => {
    const state = get();
    assertKnownDeviceType(newDeviceTypeId);
    const manifest = getDeviceType(newDeviceTypeId)!;
    const currentVersion = (manifest as { currentVersion?: string }).currentVersion;
    const newNodes = state.nodes.map((n) =>
      n.id === nodeId
        ? {
            ...n,
            type: manifest.category,
            data: {
              ...n.data,
              deviceTypeId: newDeviceTypeId,
              deviceTypeVersion: currentVersion,
              __orphan: false,
            },
          }
        : n,
    );
    set({
      past: pushHistory(state.past, snapshot(state)),
      future: [],
      nodes: newNodes,
      isDirty: true,
      canUndo: true,
      canRedo: false,
    });
  },

  insertAutoCreatedNode: (spec, gatewayPosition, idx) => {
    const state = get();
    assertKnownDeviceType(spec.deviceTypeId);
    const manifest = getDeviceType(spec.deviceTypeId)!;
    const currentVersion = (manifest as { currentVersion?: string }).currentVersion;
    const canvasNodeId = crypto.randomUUID();
    const node: Node<CanvasNodeData> = {
      id: canvasNodeId,
      type: manifest.category,
      position: {
        x: gatewayPosition.x + 200 + idx * 40,
        y: gatewayPosition.y + 100 + idx * 40,
      },
      data: {
        ...defaultNodeData(spec.deviceTypeId),
        deviceTypeVersion: currentVersion,
        label: spec.label,
      },
    };
    const edge: Edge = {
      id: `${spec.parentNodeId}-${canvasNodeId}`,
      source: spec.parentNodeId,
      target: canvasNodeId,
      animated: false,
    };

    set({
      past: pushHistory(state.past, snapshot(state)),
      future: [],
      nodes: [...state.nodes, node],
      edges: [...state.edges, edge],
      isDirty: true,
      canUndo: true,
      canRedo: false,
    });

    return canvasNodeId;
  },

  createNodesFromPayload: (payload, gatewayPosition) => {
    const state = get();
    const topology = parsePayloadTopology(payload);

    // Build gateway node — orphan when the firmware type is not registered.
    const gatewayNodeId = crypto.randomUUID();
    const gatewayDeviceTypeId = topology.gateway.deviceTypeId;
    const gatewayNode: Node<CanvasNodeData> = gatewayDeviceTypeId
      ? (() => {
          assertKnownDeviceType(gatewayDeviceTypeId);
          const manifest = getDeviceType(gatewayDeviceTypeId)!;
          const currentVersion = (manifest as { currentVersion?: string }).currentVersion;
          return {
            id: gatewayNodeId,
            type: manifest.category,
            position: gatewayPosition,
            data: {
              ...defaultNodeData(gatewayDeviceTypeId),
              deviceTypeVersion: currentVersion,
              label: topology.gateway.label,
            },
          };
        })()
      : {
          id: gatewayNodeId,
          type: 'orphan' as const,
          position: gatewayPosition,
          data: { label: topology.gateway.label, __orphan: true },
        };

    const newNodes: Node<CanvasNodeData>[] = [...state.nodes, gatewayNode];
    const newEdges: Edge[] = [...state.edges];
    const childNodeIds: string[] = [];

    // Children with unknown deviceTypeId are silently skipped (matches the
    // mqtt-bridge behavior of dropping unresolvable ids).
    const knownChildren = topology.children.filter((child) => child.deviceTypeId !== null);
    const childCount = knownChildren.length;

    knownChildren.forEach((child, idx) => {
        assertKnownDeviceType(child.deviceTypeId!);
        const manifest = getDeviceType(child.deviceTypeId!)!;
        const currentVersion = (manifest as { currentVersion?: string }).currentVersion;
        const childNodeId = crypto.randomUUID();

        // Sensors are data-flow sources: place them to the LEFT of the gateway,
        // stacked vertically and centered around the gateway's y position.
        newNodes.push({
          id: childNodeId,
          type: manifest.category,
          position: {
            x: gatewayPosition.x - 250,
            y: gatewayPosition.y + (idx - (childCount - 1) / 2) * 80,
          },
          data: {
            ...defaultNodeData(child.deviceTypeId!),
            deviceTypeVersion: currentVersion,
            label: child.label,
            // Explicit RS-485 ownership so the server resolver doesn't
            // mis-derive parentDeviceKey from edge direction.
            rs485ParentCanvasNodeId: gatewayNodeId,
          },
        });

        // Edge flows in data direction: sensor (source) → gateway (target).
        newEdges.push({
          id: `${childNodeId}-${gatewayNodeId}`,
          source: childNodeId,
          target: gatewayNodeId,
          animated: false,
        });

        childNodeIds.push(childNodeId);
      });

    set({
      past: pushHistory(state.past, snapshot(state)),
      future: [],
      nodes: newNodes,
      edges: newEdges,
      isDirty: true,
      canUndo: true,
      canRedo: false,
    });

    return { gatewayNodeId, childNodeIds };
  },

  undo: () => {
    const { past, nodes, edges, future } = get();
    if (past.length === 0) return;
    const prev = past[past.length - 1]!;
    const newPast = past.slice(0, -1);
    const newFuture = [{ nodes: [...nodes], edges: [...edges] }, ...future];
    set({
      nodes: prev.nodes,
      edges: prev.edges,
      past: newPast,
      future: newFuture,
      isDirty: true,
      canUndo: newPast.length > 0,
      canRedo: true,
    });
  },

  redo: () => {
    const { future, nodes, edges, past } = get();
    if (future.length === 0) return;
    const next = future[0]!;
    const newFuture = future.slice(1);
    const newPast = pushHistory(past, { nodes: [...nodes], edges: [...edges] });
    set({
      nodes: next.nodes,
      edges: next.edges,
      past: newPast,
      future: newFuture,
      isDirty: true,
      canUndo: true,
      canRedo: newFuture.length > 0,
    });
  },

  markSaved: () => set({ isDirty: false, lastSaved: new Date() }),
  markDirty: () => set({ isDirty: true }),

  loadConfig: (nodes, edges) => {
    const hydratedNodes = nodes.map((node) => {
      const deviceTypeId = (node.data as { deviceTypeId?: string } | undefined)?.deviceTypeId;
      if (!deviceTypeId || !getDeviceType(deviceTypeId)) {
        return {
          ...node,
          type: 'orphan',
          data: { ...node.data, __orphan: true },
        };
      }

      const typedData = node.data as { deviceTypeVersion?: string } | undefined;
      if (typedData?.deviceTypeVersion) {
        return node;
      }

      return {
        ...node,
        data: {
          ...node.data,
        },
      };
    });
    // Preserve `lastSaved` if it already exists — loadConfig may be called after a
    // successful save (e.g. on remount with cached query data) and resetting it to
    // null would lie to the user about save state.
    const prevLastSaved = get().lastSaved;
    set({
      nodes: hydratedNodes,
      edges,
      past: [],
      future: [],
      isDirty: false,
      lastSaved: prevLastSaved,
      canUndo: false,
      canRedo: false,
    });
  },

  setNodeDevice: (canvasNodeId, device) => {
    set((state) => {
      const next = new Map(state.nodeDevices);
      next.set(canvasNodeId, device);
      return { nodeDevices: next };
    });
  },

  removeNodeDevice: (canvasNodeId) => {
    set((state) => {
      const next = new Map(state.nodeDevices);
      next.delete(canvasNodeId);
      return { nodeDevices: next };
    });
  },

  bulkSetNodeDevices: (devices) => {
    const next = new Map<string, DeviceRow>();
    for (const row of devices) {
      next.set(row.canvasNodeId, row.device);
    }
    set({ nodeDevices: next });
  },

  getDeviceByCanvasNodeId: (canvasNodeId) => get().nodeDevices.get(canvasNodeId),
}));

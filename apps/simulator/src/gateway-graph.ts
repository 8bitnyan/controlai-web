/**
 * Pure, Prisma-free resolver that derives, for each gateway canvas node,
 * its set of sensor devices from the saved NodeConfig graph.
 *
 * This is the single source of truth for gateway↔sensor membership in the
 * simulator — it replaces the legacy Device.parentDeviceKey approach.
 * See openspec/changes/fix-simulator-gateway-graph-resolution/design.md
 */

import { getDeviceType, isSensorlikeDeviceType } from '@controlai-web/shared-types';
import type { SensorConfig } from './types.js';

// ─── Input types (mirroring the Prisma Json column shapes) ───────────────────

export interface GraphNode {
  id: string;
  data?: {
    deviceTypeId?: string;
    config?: unknown;
  };
}

export interface GraphEdge {
  source?: string;
  target?: string;
}

export interface DeviceLite {
  deviceKey: string;
  canvasNodeId: string;
  deviceTypeId: string;
  config: unknown;
}

// ─── Output type ─────────────────────────────────────────────────────────────

export interface GatewaySensorGroup {
  gatewayCanvasNodeId: string;
  gatewayDeviceKey: string;
  sensors: SensorConfig[];
}

// ─── SensorConfig builder (verbatim port of the legacy manager.ts logic) ─────

const SENSOR_TYPES = new Set(['temperature', 'pressure', 'humidity', 'vibration']);
const PATTERNS = new Set([
  'tilt',
  'vibration',
  'crack-encoder',
  'noise-meter',
  'vibrating-wire',
  'random-walk',
  'random',
  'sine',
]);

function isSensorType(value: unknown): value is SensorConfig['type'] {
  return typeof value === 'string' && SENSOR_TYPES.has(value);
}

function isPattern(value: unknown): value is NonNullable<SensorConfig['pattern']> {
  return typeof value === 'string' && PATTERNS.has(value);
}

/**
 * Build a SensorConfig from a simulation-desired device.
 * Reproduces the existing manager.ts per-child mapping verbatim so MQTT
 * payloads are byte-for-byte unchanged.
 */
export function buildSensorConfig(device: DeviceLite): SensorConfig {
  const signal = ((device.config as Record<string, unknown> | null)?.signal ?? {}) as Record<
    string,
    unknown
  >;
  const manifest = getDeviceType(device.deviceTypeId);
  const defaults = manifest?.defaultSignal;
  const sensorType: SensorConfig['type'] = isSensorType(signal.type) ? signal.type : 'temperature';
  return {
    id: device.canvasNodeId,
    label: device.canvasNodeId,
    unit: typeof signal.unit === 'string' ? signal.unit : (defaults?.units ?? 'raw'),
    type: sensorType,
    pattern: isPattern(signal.pattern) ? signal.pattern : 'random-walk',
    min: typeof signal.min === 'number' ? signal.min : 0,
    max: typeof signal.max === 'number' ? signal.max : 100,
    walkStep: typeof signal.walkStep === 'number' ? signal.walkStep : 1,
    intervalMs:
      typeof signal.intervalMs === 'number' ? signal.intervalMs : (defaults?.rateMs ?? 1000),
    deviceTypeId: device.deviceTypeId,
  };
}

// ─── Main resolver ────────────────────────────────────────────────────────────

/**
 * Given the raw nodes/edges from the latest NodeConfig and a map of
 * simulation-desired devices keyed by canvasNodeId, resolve one
 * GatewaySensorGroup per gateway node found in the graph.
 *
 * Rules:
 *  - A gateway node must have a registered device-type manifest with
 *    category === 'gateway' AND must be present in devicesByCanvasNodeId.
 *  - Adjacency is undirected (either edge direction qualifies).
 *  - A sensor must be sensor-like (isSensorlikeDeviceType) AND present in
 *    devicesByCanvasNodeId.
 *  - A gateway with zero adjacent sensors is still returned (empty sensors[]).
 *  - Sensors are returned in stable order (sorted by canvasNodeId).
 */
export function resolveGatewaySensorGroups(input: {
  nodes: GraphNode[];
  edges: GraphEdge[];
  devicesByCanvasNodeId: Map<string, DeviceLite>;
}): GatewaySensorGroup[] {
  const { nodes, edges, devicesByCanvasNodeId } = input;

  // 1. nodeById map for fast lookup
  const nodeById = new Map<string, GraphNode>();
  for (const node of nodes) {
    if (node.id) {
      nodeById.set(node.id, node);
    }
  }

  // 2. Build undirected adjacency list
  const adj = new Map<string, Set<string>>();
  const addAdj = (a: string, b: string) => {
    if (!adj.has(a)) adj.set(a, new Set());
    if (!adj.has(b)) adj.set(b, new Set());
    adj.get(a)!.add(b);
    adj.get(b)!.add(a);
  };
  for (const edge of edges) {
    if (typeof edge.source === 'string' && typeof edge.target === 'string') {
      addAdj(edge.source, edge.target);
    }
  }

  // 3. Collect gateway nodes
  const gatewayNodes: GraphNode[] = [];
  for (const node of nodes) {
    if (!node.id) continue;
    const typeId = node.data?.deviceTypeId;
    if (!typeId) continue;
    const manifest = getDeviceType(typeId);
    if (!manifest || manifest.category !== 'gateway') continue;
    if (!devicesByCanvasNodeId.has(node.id)) continue; // must be simulation-desired
    gatewayNodes.push(node);
  }

  // 4. For each gateway, resolve sensor membership
  const groups: GatewaySensorGroup[] = [];
  for (const gw of gatewayNodes) {
    const gwDevice = devicesByCanvasNodeId.get(gw.id)!;
    const neighbors = adj.get(gw.id) ?? new Set<string>();

    // Collect adjacent sensor-like nodes that are simulation-desired
    const sensorNodeIds: string[] = [];
    for (const adjId of neighbors) {
      const adjNode = nodeById.get(adjId);
      if (!adjNode) continue;
      const adjTypeId = adjNode.data?.deviceTypeId;
      if (!adjTypeId) continue; // unknown type — excluded
      if (!isSensorlikeDeviceType(adjTypeId)) continue; // gateway or infra — excluded
      if (!devicesByCanvasNodeId.has(adjId)) continue; // not simulation-desired — excluded
      sensorNodeIds.push(adjId);
    }

    // Stable ordering: sort by canvasNodeId
    sensorNodeIds.sort();

    const sensors = sensorNodeIds.map((id) => buildSensorConfig(devicesByCanvasNodeId.get(id)!));

    groups.push({
      gatewayCanvasNodeId: gw.id,
      gatewayDeviceKey: gwDevice.deviceKey,
      sensors,
    });
  }

  return groups;
}

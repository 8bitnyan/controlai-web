import { describe, it, expect } from 'vitest';
import {
  resolveGatewaySensorGroups,
  buildSensorConfig,
  type GraphNode,
  type GraphEdge,
  type DeviceLite,
  type GatewaySensorGroup,
} from '../gateway-graph.js';
import type { SensorConfig } from '../types.js';

// ─── Helpers ─────────────────────────────────────────────────────────────────

function makeDevice(
  canvasNodeId: string,
  deviceTypeId: string,
  overrides?: Partial<DeviceLite>,
): DeviceLite {
  return {
    deviceKey: `dk-${canvasNodeId}`,
    canvasNodeId,
    deviceTypeId,
    config: null,
    ...overrides,
  };
}

function makeDeviceMap(...devices: DeviceLite[]): Map<string, DeviceLite> {
  const m = new Map<string, DeviceLite>();
  for (const d of devices) m.set(d.canvasNodeId, d);
  return m;
}

function node(id: string, deviceTypeId: string): GraphNode {
  return { id, data: { deviceTypeId } };
}

function getGroup(groups: GatewaySensorGroup[], idx: number): GatewaySensorGroup {
  const g = groups[idx];
  if (!g) throw new Error(`No group at index ${idx}`);
  return g;
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe('resolveGatewaySensorGroups', () => {
  it('inverted sensor→gateway topology: resolves gateway + sensors', () => {
    // Canvas draws data-flow edges as sensor → gateway (source→target)
    // so Device.parentDeviceKey would make the gateway a child of the sensor.
    // The resolver must still find the gateway and its sensor.
    const nodes: GraphNode[] = [
      node('gw1', 'core-generic-gateway'),
      node('s1', 'core-generic-sensor'),
      node('s2', 'core-generic-sensor'),
    ];
    const edges: GraphEdge[] = [
      { source: 's1', target: 'gw1' }, // inverted / data-flow direction
      { source: 's2', target: 'gw1' },
    ];
    const deviceMap = makeDeviceMap(
      makeDevice('gw1', 'core-generic-gateway'),
      makeDevice('s1', 'core-generic-sensor'),
      makeDevice('s2', 'core-generic-sensor'),
    );

    const groups = resolveGatewaySensorGroups({ nodes, edges, devicesByCanvasNodeId: deviceMap });

    expect(groups).toHaveLength(1);
    const grp = getGroup(groups, 0);
    expect(grp.gatewayCanvasNodeId).toBe('gw1');
    expect(grp.gatewayDeviceKey).toBe('dk-gw1');
    expect(grp.sensors).toHaveLength(2);
    const sensorIds = grp.sensors.map((s) => s.id).sort();
    expect(sensorIds).toEqual(['s1', 's2']);
  });

  it('gateway forward direction also works (gw→sensor edge)', () => {
    const nodes: GraphNode[] = [
      node('gw1', 'core-generic-gateway'),
      node('s1', 'core-generic-sensor'),
    ];
    const edges: GraphEdge[] = [{ source: 'gw1', target: 's1' }];
    const deviceMap = makeDeviceMap(
      makeDevice('gw1', 'core-generic-gateway'),
      makeDevice('s1', 'core-generic-sensor'),
    );

    const groups = resolveGatewaySensorGroups({ nodes, edges, devicesByCanvasNodeId: deviceMap });

    expect(groups).toHaveLength(1);
    const grp = getGroup(groups, 0);
    expect(grp.sensors).toHaveLength(1);
    expect(grp.sensors[0]?.id).toBe('s1');
  });

  it('infra neighbors (broker, ingest, tsdb, monitoring) are excluded', () => {
    const nodes: GraphNode[] = [
      node('gw1', 'core-generic-gateway'),
      node('s1', 'core-generic-sensor'),
      node('br1', 'core-generic-broker'),
      node('in1', 'core-generic-ingest'),
      node('ts1', 'core-generic-tsdb'),
      node('mon1', 'core-generic-monitoring'),
    ];
    const edges: GraphEdge[] = [
      { source: 's1', target: 'gw1' },
      { source: 'gw1', target: 'br1' },
      { source: 'br1', target: 'in1' },
      { source: 'in1', target: 'ts1' },
      { source: 'ts1', target: 'mon1' },
    ];
    const deviceMap = makeDeviceMap(
      makeDevice('gw1', 'core-generic-gateway'),
      makeDevice('s1', 'core-generic-sensor'),
      makeDevice('br1', 'core-generic-broker'),
      makeDevice('in1', 'core-generic-ingest'),
      makeDevice('ts1', 'core-generic-tsdb'),
      makeDevice('mon1', 'core-generic-monitoring'),
    );

    const groups = resolveGatewaySensorGroups({ nodes, edges, devicesByCanvasNodeId: deviceMap });

    expect(groups).toHaveLength(1);
    const grp = getGroup(groups, 0);
    expect(grp.sensors).toHaveLength(1);
    expect(grp.sensors[0]?.id).toBe('s1');
  });

  it('gateway not at graph root (parentDeviceKey would make it a child) is still found', () => {
    // No parentDeviceKey concept in the resolver — gateway is found by category
    const nodes: GraphNode[] = [
      node('gw1', 'core-generic-gateway'),
      node('s1', 'core-generic-sensor'),
    ];
    const edges: GraphEdge[] = [{ source: 's1', target: 'gw1' }];
    const deviceMap = makeDeviceMap(
      makeDevice('gw1', 'core-generic-gateway'),
      makeDevice('s1', 'core-generic-sensor'),
    );

    const groups = resolveGatewaySensorGroups({ nodes, edges, devicesByCanvasNodeId: deviceMap });

    expect(groups).toHaveLength(1);
    expect(getGroup(groups, 0).gatewayCanvasNodeId).toBe('gw1');
  });

  it('sensor not in devicesByCanvasNodeId (not simulationDesired) is excluded', () => {
    const nodes: GraphNode[] = [
      node('gw1', 'core-generic-gateway'),
      node('s1', 'core-generic-sensor'), // in graph but NOT in deviceMap
      node('s2', 'core-generic-sensor'), // in graph and in deviceMap
    ];
    const edges: GraphEdge[] = [
      { source: 's1', target: 'gw1' },
      { source: 's2', target: 'gw1' },
    ];
    // s1 intentionally omitted from deviceMap
    const deviceMap = makeDeviceMap(
      makeDevice('gw1', 'core-generic-gateway'),
      makeDevice('s2', 'core-generic-sensor'),
    );

    const groups = resolveGatewaySensorGroups({ nodes, edges, devicesByCanvasNodeId: deviceMap });

    expect(groups).toHaveLength(1);
    const grp = getGroup(groups, 0);
    expect(grp.sensors).toHaveLength(1);
    expect(grp.sensors[0]?.id).toBe('s2');
  });

  it('unknown device-type neighbor is excluded', () => {
    const nodes: GraphNode[] = [
      node('gw1', 'core-generic-gateway'),
      node('u1', 'totally-unknown-device-type-xyz'),
      node('s1', 'core-generic-sensor'),
    ];
    const edges: GraphEdge[] = [
      { source: 'u1', target: 'gw1' },
      { source: 's1', target: 'gw1' },
    ];
    const deviceMap = makeDeviceMap(
      makeDevice('gw1', 'core-generic-gateway'),
      makeDevice('u1', 'totally-unknown-device-type-xyz'),
      makeDevice('s1', 'core-generic-sensor'),
    );

    const groups = resolveGatewaySensorGroups({ nodes, edges, devicesByCanvasNodeId: deviceMap });

    expect(groups).toHaveLength(1);
    const sensorIds = getGroup(groups, 0).sensors.map((s) => s.id);
    expect(sensorIds).not.toContain('u1');
    expect(sensorIds).toContain('s1');
  });

  it('sensor adjacent to multiple gateways appears under each', () => {
    const nodes: GraphNode[] = [
      node('gw1', 'core-generic-gateway'),
      node('gw2', 'core-generic-gateway'),
      node('shared', 'core-generic-sensor'),
      node('only1', 'core-generic-sensor'),
    ];
    const edges: GraphEdge[] = [
      { source: 'shared', target: 'gw1' },
      { source: 'shared', target: 'gw2' },
      { source: 'only1', target: 'gw1' },
    ];
    const deviceMap = makeDeviceMap(
      makeDevice('gw1', 'core-generic-gateway'),
      makeDevice('gw2', 'core-generic-gateway'),
      makeDevice('shared', 'core-generic-sensor'),
      makeDevice('only1', 'core-generic-sensor'),
    );

    const groups = resolveGatewaySensorGroups({ nodes, edges, devicesByCanvasNodeId: deviceMap });

    expect(groups).toHaveLength(2);
    const gw1Group = groups.find((g) => g.gatewayCanvasNodeId === 'gw1');
    const gw2Group = groups.find((g) => g.gatewayCanvasNodeId === 'gw2');
    expect(gw1Group).toBeDefined();
    expect(gw2Group).toBeDefined();
    expect(gw1Group!.sensors.map((s) => s.id).sort()).toEqual(['only1', 'shared']);
    expect(gw2Group!.sensors.map((s) => s.id)).toEqual(['shared']);
  });

  it('gateway with zero adjacent sensors still returns a group (empty sensors)', () => {
    const nodes: GraphNode[] = [
      node('gw1', 'core-generic-gateway'),
      // no sensors
    ];
    const edges: GraphEdge[] = [];
    const deviceMap = makeDeviceMap(makeDevice('gw1', 'core-generic-gateway'));

    const groups = resolveGatewaySensorGroups({ nodes, edges, devicesByCanvasNodeId: deviceMap });

    expect(groups).toHaveLength(1);
    expect(getGroup(groups, 0).sensors).toHaveLength(0);
  });

  it('gateway node not in devicesByCanvasNodeId is excluded', () => {
    const nodes: GraphNode[] = [
      node('gw1', 'core-generic-gateway'),
      node('s1', 'core-generic-sensor'),
    ];
    const edges: GraphEdge[] = [{ source: 's1', target: 'gw1' }];
    // gw1 NOT in deviceMap (not simulationDesired)
    const deviceMap = makeDeviceMap(makeDevice('s1', 'core-generic-sensor'));

    const groups = resolveGatewaySensorGroups({ nodes, edges, devicesByCanvasNodeId: deviceMap });

    expect(groups).toHaveLength(0);
  });

  it('returns stable sensor order by canvasNodeId', () => {
    const nodes: GraphNode[] = [
      node('gw1', 'core-generic-gateway'),
      node('z-sensor', 'core-generic-sensor'),
      node('a-sensor', 'core-generic-sensor'),
      node('m-sensor', 'core-generic-sensor'),
    ];
    const edges: GraphEdge[] = [
      { source: 'z-sensor', target: 'gw1' },
      { source: 'a-sensor', target: 'gw1' },
      { source: 'm-sensor', target: 'gw1' },
    ];
    const deviceMap = makeDeviceMap(
      makeDevice('gw1', 'core-generic-gateway'),
      makeDevice('z-sensor', 'core-generic-sensor'),
      makeDevice('a-sensor', 'core-generic-sensor'),
      makeDevice('m-sensor', 'core-generic-sensor'),
    );

    const groups = resolveGatewaySensorGroups({ nodes, edges, devicesByCanvasNodeId: deviceMap });

    expect(getGroup(groups, 0).sensors.map((s) => s.id)).toEqual(['a-sensor', 'm-sensor', 'z-sensor']);
  });

  it('edges with missing source/target are ignored (defensive)', () => {
    const nodes: GraphNode[] = [
      node('gw1', 'core-generic-gateway'),
      node('s1', 'core-generic-sensor'),
    ];
    const edges: GraphEdge[] = [
      { source: 's1' }, // missing target
      { target: 'gw1' }, // missing source
      { source: 's1', target: 'gw1' }, // valid
    ];
    const deviceMap = makeDeviceMap(
      makeDevice('gw1', 'core-generic-gateway'),
      makeDevice('s1', 'core-generic-sensor'),
    );

    const groups = resolveGatewaySensorGroups({ nodes, edges, devicesByCanvasNodeId: deviceMap });

    expect(groups).toHaveLength(1);
    const grp = getGroup(groups, 0);
    expect(grp.sensors).toHaveLength(1);
    expect(grp.sensors[0]?.id).toBe('s1');
  });
});

describe('buildSensorConfig', () => {
  it('maps config.signal fields verbatim to SensorConfig', () => {
    const device: DeviceLite = {
      deviceKey: 'dk-s1',
      canvasNodeId: 'canvas-s1',
      deviceTypeId: 'core-generic-sensor',
      config: {
        signal: {
          type: 'pressure',
          unit: 'bar',
          pattern: 'sine',
          min: 0.5,
          max: 5.5,
          walkStep: 0.1,
          intervalMs: 500,
        },
      },
    };

    const cfg: SensorConfig = buildSensorConfig(device);

    expect(cfg.id).toBe('canvas-s1');
    expect(cfg.label).toBe('canvas-s1');
    expect(cfg.type).toBe('pressure');
    expect(cfg.unit).toBe('bar');
    expect(cfg.pattern).toBe('sine');
    expect(cfg.min).toBe(0.5);
    expect(cfg.max).toBe(5.5);
    expect(cfg.walkStep).toBe(0.1);
    expect(cfg.intervalMs).toBe(500);
    expect(cfg.deviceTypeId).toBe('core-generic-sensor');
  });

  it('falls back to manifest defaultSignal when config.signal is absent', () => {
    const device: DeviceLite = {
      deviceKey: 'dk-s2',
      canvasNodeId: 'canvas-s2',
      deviceTypeId: 'core-generic-sensor',
      config: null,
    };

    const cfg: SensorConfig = buildSensorConfig(device);

    // type defaults to 'temperature'; pattern defaults to 'random-walk'
    expect(cfg.type).toBe('temperature');
    expect(cfg.pattern).toBe('random-walk');
    expect(cfg.id).toBe('canvas-s2');
  });

  it('unknown signal.type defaults to temperature', () => {
    const device: DeviceLite = {
      deviceKey: 'dk-s3',
      canvasNodeId: 'canvas-s3',
      deviceTypeId: 'core-generic-sensor',
      config: { signal: { type: 'not-a-real-type' } },
    };

    const cfg: SensorConfig = buildSensorConfig(device);
    expect(cfg.type).toBe('temperature');
  });

  it('unknown signal.pattern defaults to random-walk', () => {
    const device: DeviceLite = {
      deviceKey: 'dk-s4',
      canvasNodeId: 'canvas-s4',
      deviceTypeId: 'core-generic-sensor',
      config: { signal: { pattern: 'not-a-real-pattern' } },
    };

    const cfg: SensorConfig = buildSensorConfig(device);
    expect(cfg.pattern).toBe('random-walk');
  });
});

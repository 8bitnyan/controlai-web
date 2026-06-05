import { describe, it, expect, beforeEach } from 'vitest';
import { __resetRegistryForTests, registerDeviceType } from '@controlai-web/shared-types';
import { resolveRs485Owner } from '../rs485-ownership';
import type { OwnerResolvable, OwnerResolvableEdge } from '../rs485-ownership';

// ─── Test device-type manifests ───────────────────────────────────────────────

const SENSOR_MANIFEST = {
  id: 'test-sensor',
  displayName: 'Test Sensor',
  manufacturer: 'Test',
  model: 'SEN-1',
  category: 'sensor',
  visual: { iconRef: 'thermometer', accentColor: '#10b981' },
  ports: [],
  defaultSignal: { rateMs: 1000, format: 'json', units: 'value', range: { min: 0, max: 100 } },
  constraints: { minIntervalMs: 100 },
};

const GATEWAY_MANIFEST = {
  id: 'test-gateway',
  displayName: 'Test Gateway',
  manufacturer: 'Test',
  model: 'GW-1',
  category: 'gateway',
  visual: { iconRef: 'router', accentColor: '#3b82f6' },
  ports: [{ id: 'rs485-1', direction: 'in', portType: 'rs485-bus', maxCount: 16, provides: [], accepts: ['rs485-uplink'] }],
  constraints: { minIntervalMs: 100 },
};

const BROKER_MANIFEST = {
  id: 'test-broker',
  displayName: 'Test Broker',
  manufacturer: 'Test',
  model: 'BRK-1',
  category: 'broker',
  visual: { iconRef: 'radio-tower', accentColor: '#f59e0b' },
  ports: [{ id: 'mqtt-1', direction: 'bidir', portType: 'mqtt-topic', maxCount: 1000, provides: ['mqtt-stream'], accepts: ['mqtt-stream'] }],
  constraints: { minIntervalMs: 100 },
};

const INGEST_MANIFEST = {
  id: 'test-ingest',
  displayName: 'Test Ingest',
  manufacturer: 'Test',
  model: 'ING-1',
  category: 'ingest',
  visual: { iconRef: 'database', accentColor: '#8b5cf6' },
  ports: [],
  constraints: { minIntervalMs: 100 },
};

// ─── Helpers ──────────────────────────────────────────────────────────────────

function node(id: string, deviceTypeId: string, extra?: Partial<OwnerResolvable['data']>): OwnerResolvable {
  return { id, data: { deviceTypeId, ...extra } };
}

function edge(source: string, target: string): OwnerResolvableEdge {
  return { source, target };
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe('resolveRs485Owner', () => {
  beforeEach(() => {
    __resetRegistryForTests();
    registerDeviceType(SENSOR_MANIFEST);
    registerDeviceType(GATEWAY_MANIFEST);
    registerDeviceType(BROKER_MANIFEST);
    registerDeviceType(INGEST_MANIFEST);
  });

  it('sensor→gateway edge (correct data-flow direction): owner = gateway', () => {
    const sensor = node('s1', 'test-sensor');
    const gateway = node('gw1', 'test-gateway');
    const nodes = [sensor, gateway];
    const edges = [edge('s1', 'gw1')]; // sensor → gateway (data-flow direction)

    expect(resolveRs485Owner(sensor, nodes, edges)).toBe('gw1');
  });

  it('legacy backward gateway→sensor edge (wrong direction): still resolves owner = gateway', () => {
    const sensor = node('s1', 'test-sensor');
    const gateway = node('gw1', 'test-gateway');
    const nodes = [sensor, gateway];
    const edges = [edge('gw1', 's1')]; // gateway → sensor (legacy/wrong direction)

    expect(resolveRs485Owner(sensor, nodes, edges)).toBe('gw1');
  });

  it('gateway node always returns null (gateways have no RS-485 parent)', () => {
    const gateway = node('gw1', 'test-gateway');
    const broker = node('b1', 'test-broker');
    const nodes = [gateway, broker];
    const edges = [edge('gw1', 'b1')];

    expect(resolveRs485Owner(gateway, nodes, edges)).toBeNull();
  });

  it('broker→ingest edge: both return null (infra nodes)', () => {
    const broker = node('b1', 'test-broker');
    const ingest = node('i1', 'test-ingest');
    const nodes = [broker, ingest];
    const edges = [edge('b1', 'i1')];

    expect(resolveRs485Owner(broker, nodes, edges)).toBeNull();
    expect(resolveRs485Owner(ingest, nodes, edges)).toBeNull();
  });

  it('sensor touching two gateways → null (ambiguous, do not guess)', () => {
    const sensor = node('s1', 'test-sensor');
    const gw1 = node('gw1', 'test-gateway');
    const gw2 = node('gw2', 'test-gateway');
    const nodes = [sensor, gw1, gw2];
    const edges = [edge('s1', 'gw1'), edge('s1', 'gw2')];

    expect(resolveRs485Owner(sensor, nodes, edges)).toBeNull();
  });

  it('sensor with no edges → null', () => {
    const sensor = node('s1', 'test-sensor');
    const nodes = [sensor];
    const edges: OwnerResolvableEdge[] = [];

    expect(resolveRs485Owner(sensor, nodes, edges)).toBeNull();
  });

  it('explicit rs485ParentCanvasNodeId pointing to gateway wins over edge scan', () => {
    const sensor = node('s1', 'test-sensor', { rs485ParentCanvasNodeId: 'gw-explicit' });
    const gwExplicit = node('gw-explicit', 'test-gateway');
    const gwOther = node('gw-other', 'test-gateway');
    const nodes = [sensor, gwExplicit, gwOther];
    // Edge points to a different gateway — explicit override wins
    const edges = [edge('s1', 'gw-other')];

    expect(resolveRs485Owner(sensor, nodes, edges)).toBe('gw-explicit');
  });

  it('explicit rs485ParentCanvasNodeId pointing to a non-gateway node is ignored, falls back to edge scan', () => {
    const sensor = node('s1', 'test-sensor', { rs485ParentCanvasNodeId: 'b1' });
    const broker = node('b1', 'test-broker');
    const gateway = node('gw1', 'test-gateway');
    const nodes = [sensor, broker, gateway];
    const edges = [edge('s1', 'gw1')];

    // Explicit points to broker (not gateway) → ignored → edge scan finds gw1
    expect(resolveRs485Owner(sensor, nodes, edges)).toBe('gw1');
  });

  it('sensor connected to another sensor (not gateway): owner = null', () => {
    const sensor1 = node('s1', 'test-sensor');
    const sensor2 = node('s2', 'test-sensor');
    const nodes = [sensor1, sensor2];
    const edges = [edge('s1', 's2')];

    expect(resolveRs485Owner(sensor1, nodes, edges)).toBeNull();
  });

  it('node with unknown deviceTypeId (no manifest): returns null', () => {
    const unknown = node('u1', 'unknown-type');
    const gateway = node('gw1', 'test-gateway');
    const nodes = [unknown, gateway];
    const edges = [edge('u1', 'gw1')];

    // isSensorlikeDeviceType returns false for unknown → null
    expect(resolveRs485Owner(unknown, nodes, edges)).toBeNull();
  });
});

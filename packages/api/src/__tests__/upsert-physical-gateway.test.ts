import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@controlai-web/shared-types', () => ({
  getDeviceType: vi.fn(),
}));

vi.mock('../lib/simulator-gateway-identity', () => ({
  resolveRootBrokerTarget: vi.fn(),
}));

import { getDeviceType } from '@controlai-web/shared-types';
import { resolveRootBrokerTarget } from '../lib/simulator-gateway-identity';
import { upsertPhysicalGatewayForBoard } from '../lib/upsert-physical-gateway';

const mockGetDeviceType = vi.mocked(getDeviceType);
const mockResolveRootBrokerTarget = vi.mocked(resolveRootBrokerTarget);

// Minimal manifest shape sufficient for the category check; cast avoids
// listing all required DeviceType fields in a unit test fixture.
const GATEWAY_MANIFEST = { id: 'modules-main', category: 'gateway', displayName: 'Modules Main', manufacturer: 'Modules', model: 'MAIN', firmwareTypeIds: [], ports: [], tags: [], defaultSignal: undefined } as unknown as ReturnType<typeof getDeviceType>;
const ROOT_TARGET = { endpointURL: 'mqtts://broker.example.com:8883', tlsServername: 'broker.example.com', controlaiTenantId: 'tenant-123', controlaiSiteId: 'site-abc', mqttCaEnc: 'enc-ca' };

const ROOT_BROKER = {
  id: 'root-broker-1',
  isSystemRoot: true,
  mqttCa: 'enc-ca',
  mqttCert: 'enc-cert',
  mqttKey: 'enc-key',
};

const GW_DEVICE = {
  deviceKey: 'gw-device-1',
  siteId: 'site-group-1',
  canvasNodeId: 'canvas-node-1',
  deviceTypeId: 'modules-main',
};

function makeTx() {
  return {
    broker: { findFirst: vi.fn().mockResolvedValue(ROOT_BROKER) },
    gateway: { upsert: vi.fn().mockResolvedValue({}) },
    $queryRaw: vi.fn().mockResolvedValue([]),
    $transaction: vi.fn(),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockGetDeviceType.mockReturnValue(GATEWAY_MANIFEST as ReturnType<typeof getDeviceType>);
  mockResolveRootBrokerTarget.mockResolvedValue(ROOT_TARGET);
});

describe('upsertPhysicalGatewayForBoard', () => {
  it('upserts a physical Gateway row with normalized hwid and correct fields', async () => {
    const tx = makeTx();
    await upsertPhysicalGatewayForBoard(tx as never, { device: GW_DEVICE, hwid: '2e0042001351353230363438' });

    expect(tx.gateway.upsert).toHaveBeenCalledOnce();
    const call = tx.gateway.upsert.mock.calls[0]![0] as { where: unknown; create: Record<string, unknown>; update: Record<string, unknown> };
    expect(call.where).toEqual({ siteId_canvasNodeId: { siteId: 'site-group-1', canvasNodeId: 'canvas-node-1' } });
    expect(call.create).toMatchObject({
      siteId: 'site-group-1',
      canvasNodeId: 'canvas-node-1',
      deviceKey: 'gw-device-1',
      kind: 'physical',
      mode: 'cbor-modules-cloud',
      endpointURL: 'mqtts://broker.example.com:8883',
      tlsServername: 'broker.example.com',
      groupId: 'tenant-123',
      clientId: '2E0042001351353230363438', // uppercased
      rootCaPemEnc: 'enc-ca',
      clientCertPemEnc: 'enc-cert',
      clientKeyPemEnc: 'enc-key',
      sensors: [],
      desiredState: 'stopped',
      simulationDesired: false,
    });
    expect(call.update).toMatchObject({
      kind: 'physical',
      clientId: '2E0042001351353230363438',
    });
    expect(call.update).not.toHaveProperty('desiredState');
  });

  it('normalizes hwid: trims whitespace and uppercases', async () => {
    const tx = makeTx();
    await upsertPhysicalGatewayForBoard(tx as never, { device: GW_DEVICE, hwid: '  aabbccdd  ' });
    const call = tx.gateway.upsert.mock.calls[0]![0] as { create: Record<string, unknown> };
    expect(call.create.clientId).toBe('AABBCCDD');
  });

  it('is idempotent: always calls upsert (not create then update)', async () => {
    const tx = makeTx();
    await upsertPhysicalGatewayForBoard(tx as never, { device: GW_DEVICE, hwid: 'HWID1' });
    await upsertPhysicalGatewayForBoard(tx as never, { device: GW_DEVICE, hwid: 'HWID1' });
    // Both calls hit upsert — never a separate create/update path
    expect(tx.gateway.upsert).toHaveBeenCalledTimes(2);
  });

  it('skips without throw when device is not a gateway-category type', async () => {
    const tx = makeTx();
    mockGetDeviceType.mockReturnValue({ ...GATEWAY_MANIFEST, category: 'sensor' } as unknown as ReturnType<typeof getDeviceType>);
    await upsertPhysicalGatewayForBoard(tx as never, { device: GW_DEVICE, hwid: 'HWID1' });
    expect(tx.gateway.upsert).not.toHaveBeenCalled();
  });

  it('skips without throw when getDeviceType returns undefined (unknown type)', async () => {
    const tx = makeTx();
    mockGetDeviceType.mockReturnValue(undefined);
    await upsertPhysicalGatewayForBoard(tx as never, { device: GW_DEVICE, hwid: 'HWID1' });
    expect(tx.gateway.upsert).not.toHaveBeenCalled();
  });

  it('skips gracefully when no system root broker exists', async () => {
    const tx = makeTx();
    tx.broker.findFirst.mockResolvedValue(null);
    await upsertPhysicalGatewayForBoard(tx as never, { device: GW_DEVICE, hwid: 'HWID1' });
    expect(tx.gateway.upsert).not.toHaveBeenCalled();
  });

  it('skips gracefully when root broker is missing TLS credentials', async () => {
    const tx = makeTx();
    tx.broker.findFirst.mockResolvedValue({ ...ROOT_BROKER, mqttCert: null });
    await upsertPhysicalGatewayForBoard(tx as never, { device: GW_DEVICE, hwid: 'HWID1' });
    expect(tx.gateway.upsert).not.toHaveBeenCalled();
  });

  it('skips gracefully when root broker chain cannot be resolved', async () => {
    const tx = makeTx();
    mockResolveRootBrokerTarget.mockResolvedValue(null);
    await upsertPhysicalGatewayForBoard(tx as never, { device: GW_DEVICE, hwid: 'HWID1' });
    expect(tx.gateway.upsert).not.toHaveBeenCalled();
  });

  it('update block does NOT include desiredState (preserves runtime state on re-registration)', async () => {
    const tx = makeTx();
    await upsertPhysicalGatewayForBoard(tx as never, { device: GW_DEVICE, hwid: 'HWID1' });
    const call = tx.gateway.upsert.mock.calls[0]![0] as { update: Record<string, unknown> };
    expect(call.update).not.toHaveProperty('desiredState');
  });
});

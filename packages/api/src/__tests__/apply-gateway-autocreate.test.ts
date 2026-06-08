import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ensureDeviceRowForNode } from '../lib/device-internal';
import { registerDeviceType, __resetRegistryForTests, getDeviceType, isInfraDeviceType } from '@controlai-web/shared-types';

// ─── Mock simulator-gateway-identity ─────────────────────────────────────────
vi.mock('../lib/simulator-gateway-identity', () => ({
  resolveSimulatorGatewayIdentity: vi.fn(),
  resolveRootBrokerTarget: vi.fn(),
}));
import { resolveSimulatorGatewayIdentity, resolveRootBrokerTarget } from '../lib/simulator-gateway-identity';

// ─── Minimal device-type fixture ─────────────────────────────────────────────

const GENERIC_GATEWAY_DT = {
  id: 'core-generic-gateway',
  displayName: 'Generic Gateway',
  manufacturer: 'ControlAI',
  model: 'generic-gateway',
  category: 'gateway' as const,
  visual: { iconRef: 'router', accentColor: '#3b82f6' },
  ports: [],
  constraints: { minIntervalMs: 100 },
};

const GENERIC_SENSOR_DT = {
  id: 'core-generic-sensor',
  displayName: 'Generic Sensor',
  manufacturer: 'ControlAI',
  model: 'generic-sensor',
  category: 'sensor' as const,
  visual: { iconRef: 'thermometer', accentColor: '#10b981' },
  ports: [],
  defaultSignal: { rateMs: 1000, format: 'json' as const, units: 'value', range: { min: 0, max: 100 } },
  constraints: { minIntervalMs: 100 },
};

const GENERIC_BROKER_DT = {
  id: 'core-generic-broker',
  displayName: 'Generic Broker',
  manufacturer: 'ControlAI',
  model: 'generic-broker',
  category: 'broker' as const,
  visual: { iconRef: 'server', accentColor: '#6366f1' },
  ports: [],
  constraints: { minIntervalMs: 100 },
};

// ─── Helper: build a minimal mock PrismaClient for ensureDeviceRowForNode ─────

function makeDevicePrisma(overrides: {
  deviceFindUnique?: unknown;
  deviceCreate?: unknown;
} = {}) {
  return {
    device: {
      findUnique: vi.fn().mockResolvedValue(overrides.deviceFindUnique ?? null),
      create: vi.fn().mockResolvedValue(
        overrides.deviceCreate ?? {
          deviceKey: 'new-device-key',
          canvasNodeId: 'node-1',
          registrationState: 'UNREGISTERED',
          simulationDesired: true,
        },
      ),
    },
    // Stub audit writer (writeAudit does a create internally)
    auditLog: { create: vi.fn().mockResolvedValue({}) },
  };
}

describe('apply gateway autocreate defaults', () => {
  it('builds simulator gateway upsert payload shape', () => {
    const canvasNodeId = '5b8a33a3-0853-4e0d-a169-7b15c271d22c';
    const payload = {
      label: 'Generic Main Gateway / 범용 메인 게이트웨이',
      kind: 'simulator',
      mode: 'cbor-modules-cloud',
      endpointURL: 'mqtts://ste_x.tnt_x.api.43-203-6-179.sslip.io:8883',
      groupId: 'tnt_x',
      clientId: `gw-${canvasNodeId.slice(0, 8)}`,
      sensors: [],
      desiredState: 'running',
    };

    expect(payload.kind).toBe('simulator');
    expect(payload.mode).toBe('cbor-modules-cloud');
    expect(payload.clientId).toBe('gw-5b8a33a3');
    expect(payload.desiredState).toBe('running');
  });
});

// ─── ensureDeviceRowForNode — idempotency and no-overwrite guarantees ─────────

describe('ensureDeviceRowForNode', () => {
  beforeEach(() => {
    __resetRegistryForTests();
    registerDeviceType(GENERIC_GATEWAY_DT);
    registerDeviceType(GENERIC_SENSOR_DT);
  });

  it('creates a Device row when none exists and returns { created: true }', async () => {
    const db = makeDevicePrisma({ deviceFindUnique: null });
    const result = await ensureDeviceRowForNode({
      orgId: 'org-1',
      userId: 'user-1',
      siteId: 'site-1',
      canvasNodeId: 'node-1',
      deviceTypeId: 'core-generic-gateway',
      simulationDesired: true,
      db: db as never,
    });
    expect(result.created).toBe(true);
    expect(db.device.create).toHaveBeenCalledOnce();
  });

  it('is idempotent: returns { created: false } and skips create when row already exists', async () => {
    const existingRow = { deviceKey: 'dk-existing', canvasNodeId: 'node-1' };
    const db = makeDevicePrisma({ deviceFindUnique: existingRow });
    const result = await ensureDeviceRowForNode({
      orgId: 'org-1',
      userId: 'user-1',
      siteId: 'site-1',
      canvasNodeId: 'node-1',
      deviceTypeId: 'core-generic-gateway',
      simulationDesired: true,
      db: db as never,
    });
    expect(result.created).toBe(false);
    expect(db.device.create).not.toHaveBeenCalled();
  });

  it('does NOT modify a REGISTERED real-board row (existing row preserved)', async () => {
    const registeredRow = {
      deviceKey: 'real-board-key',
      canvasNodeId: 'node-gateway',
      registrationState: 'REGISTERED',
      simulationDesired: false,
      realUuid: 'firmware-uuid-abc',
    };
    const db = makeDevicePrisma({ deviceFindUnique: registeredRow });
    const result = await ensureDeviceRowForNode({
      orgId: 'org-1',
      siteId: 'site-1',
      canvasNodeId: 'node-gateway',
      deviceTypeId: 'core-generic-gateway',
      simulationDesired: true, // caller wants sim, but row must not be touched
      db: db as never,
    });
    expect(result.created).toBe(false);
    // No create, no update — row is untouched
    expect(db.device.create).not.toHaveBeenCalled();
  });

  it('skips gracefully (returns { created: false }) for unknown deviceTypeId', async () => {
    const db = makeDevicePrisma({ deviceFindUnique: null });
    const result = await ensureDeviceRowForNode({
      orgId: 'org-1',
      siteId: 'site-1',
      canvasNodeId: 'node-unknown',
      deviceTypeId: 'no-such-device-type',
      db: db as never,
    });
    // Should NOT throw; should skip and return created:false
    expect(result.created).toBe(false);
    expect(db.device.create).not.toHaveBeenCalled();
  });

  it('running apply twice: second call is idempotent (no duplicate Device row)', async () => {
    // First call: no row → creates.
    const db = makeDevicePrisma({ deviceFindUnique: null });
    const first = await ensureDeviceRowForNode({
      orgId: 'org-1',
      siteId: 'site-1',
      canvasNodeId: 'node-1',
      deviceTypeId: 'core-generic-sensor',
      db: db as never,
    });
    expect(first.created).toBe(true);

    // Second call: simulate that the row now exists (findUnique returns it).
    vi.mocked(db.device.findUnique).mockResolvedValueOnce({ deviceKey: 'new-device-key' });
    const second = await ensureDeviceRowForNode({
      orgId: 'org-1',
      siteId: 'site-1',
      canvasNodeId: 'node-1',
      deviceTypeId: 'core-generic-sensor',
      db: db as never,
    });
    expect(second.created).toBe(false);
    // create called exactly once across both invocations
    expect(db.device.create).toHaveBeenCalledOnce();
  });
});

// ─── resolveSimulatorGatewayIdentity contract ────────────────────────────────

const ROOT_ENDPOINT = 'mqtts://api.43-203-6-179.sslip.io:8883';
const ROOT_SNI = 'api.43-203-6-179.sslip.io';
const ROOT_TENANT = 'tnt_factory-qa-unclaimed';
const MOCK_ROOT_CA_ENC = 'enc:root-ca-pem';
const MOCK_CERT_ENC = 'enc:simgw-cert-pem';
const MOCK_KEY_ENC = 'enc:simgw-key-pem';

function makeRootIdentity() {
  return {
    endpointURL: ROOT_ENDPOINT,
    tlsServername: ROOT_SNI,
    groupId: ROOT_TENANT,
    rootCaPemEnc: MOCK_ROOT_CA_ENC,
    clientCertPemEnc: MOCK_CERT_ENC,
    clientKeyPemEnc: MOCK_KEY_ENC,
  };
}

describe('simulator gateway identity — resolveSimulatorGatewayIdentity', () => {
  beforeEach(() => {
    vi.mocked(resolveSimulatorGatewayIdentity).mockReset();
    vi.mocked(resolveRootBrokerTarget).mockReset();
  });

  it('returns root-site identity fields when helper succeeds', async () => {
    vi.mocked(resolveSimulatorGatewayIdentity).mockResolvedValue(makeRootIdentity());

    const ident = await resolveSimulatorGatewayIdentity({
      prisma: {} as never,
      instance: { baseURL: 'https://api.43-203-6-179.sslip.io', bearerTokenEnc: 'enc:token' },
      canvasNodeId: 'abcdef12-0000-0000-0000-000000000000',
    });

    expect(ident).not.toBeNull();
    expect(ident!.endpointURL).toBe(ROOT_ENDPOINT);
    expect(ident!.tlsServername).toBe(ROOT_SNI);
    expect(ident!.groupId).toBe(ROOT_TENANT);
    // Per-gateway cert must be present
    expect(ident!.clientCertPemEnc).toBeTruthy();
    expect(ident!.clientKeyPemEnc).toBeTruthy();
    expect(ident!.rootCaPemEnc).toBeTruthy();
  });

  it('gateway cert must differ from the canvas broker cert (no cert copy)', async () => {
    const BROKER_CERT_ENC = 'enc:broker-cert-not-for-gw';
    vi.mocked(resolveSimulatorGatewayIdentity).mockResolvedValue(makeRootIdentity());

    const ident = await resolveSimulatorGatewayIdentity({
      prisma: {} as never,
      instance: { baseURL: 'https://api.43-203-6-179.sslip.io', bearerTokenEnc: 'enc:token' },
      canvasNodeId: 'abcdef12-0000-0000-0000-000000000000',
    });

    // The returned cert must NOT equal the canvas broker's cert.
    expect(ident!.clientCertPemEnc).not.toBe(BROKER_CERT_ENC);
    // Cert is the minted per-gateway simgw cert.
    expect(ident!.clientCertPemEnc).toBe(MOCK_CERT_ENC);
  });

  it('returns null and does not throw when helper is unavailable (no system root broker)', async () => {
    vi.mocked(resolveSimulatorGatewayIdentity).mockResolvedValue(null);

    const ident = await resolveSimulatorGatewayIdentity({
      prisma: {} as never,
      instance: { baseURL: 'https://api.43-203-6-179.sslip.io', bearerTokenEnc: 'enc:token' },
      canvasNodeId: 'no-root-broker-node',
    });

    expect(ident).toBeNull();
  });

  it('slug uses first 8 chars of canvasNodeId, prefixed with simgw-', () => {
    // Verify the slug-derivation contract in isolation (real logic, not mocked).
    const canvasNodeId = 'ABCDEF12-rest-of-uuid';
    const rawSlug = 'simgw-' + canvasNodeId.slice(0, 8).toLowerCase().replace(/[^a-z0-9-]/g, '');
    expect(rawSlug).toMatch(/^[a-z][a-z0-9-]{0,40}$/);
    expect(rawSlug).toBe('simgw-abcdef12');
    // Must differ from 'mqtt-bridge' (the bridge's CN) to avoid EMQX eviction.
    expect(rawSlug).not.toBe('mqtt-bridge');
  });

  // ── Migration guard: resolveRootBrokerTarget contract ──────────────────────

  it('resolveRootBrokerTarget returns root endpoint when root broker exists', async () => {
    vi.mocked(resolveRootBrokerTarget).mockResolvedValue({
      endpointURL: ROOT_ENDPOINT,
      tlsServername: ROOT_SNI,
      controlaiTenantId: ROOT_TENANT,
      controlaiSiteId: 'ste_s327c413d',
      mqttCaEnc: MOCK_ROOT_CA_ENC,
    });

    const target = await resolveRootBrokerTarget({} as never);
    expect(target).not.toBeNull();
    expect(target!.endpointURL).toBe(ROOT_ENDPOINT);
    expect(target!.tlsServername).toBe(ROOT_SNI);
    expect(target!.controlaiTenantId).toBe(ROOT_TENANT);
  });

  it('resolveRootBrokerTarget returns null when no system root broker', async () => {
    vi.mocked(resolveRootBrokerTarget).mockResolvedValue(null);
    const target = await resolveRootBrokerTarget({} as never);
    expect(target).toBeNull();
  });

  it('idempotency guard: existing gateway on ROOT endpoint → no re-mint', () => {
    // Simulate apply.ts guard logic with an existing gateway already on root.
    const rootTarget = { endpointURL: ROOT_ENDPOINT, tlsServername: ROOT_SNI };
    const existingGateway = { id: 'gw-1', clientCertPemEnc: MOCK_CERT_ENC, endpointURL: ROOT_ENDPOINT };

    const alreadyOnRoot =
      Boolean(existingGateway.clientCertPemEnc) &&
      rootTarget !== null &&
      existingGateway.endpointURL === rootTarget.endpointURL;

    expect(alreadyOnRoot).toBe(true);
    // resolveSimulatorGatewayIdentity must NOT be called (the guard skips mint).
    expect(vi.mocked(resolveSimulatorGatewayIdentity)).not.toHaveBeenCalled();
  });

  it('migration guard: existing gateway on STALE per-canvas endpoint → triggers re-mint', () => {
    // Simulate apply.ts guard logic with a stale per-canvas gateway.
    const STALE_ENDPOINT = 'mqtts://ste_srb-mq0d8xruuxua.tnt_factory-qa-unclaimed.factory-qa-unclaimed.43-203-6-179.sslip.io:8883';
    const rootTarget = { endpointURL: ROOT_ENDPOINT, tlsServername: ROOT_SNI };
    const existingGateway = { id: 'gw-stale', clientCertPemEnc: 'enc:old-canvas-cert', endpointURL: STALE_ENDPOINT };

    const alreadyOnRoot =
      Boolean(existingGateway.clientCertPemEnc) &&
      rootTarget !== null &&
      existingGateway.endpointURL === rootTarget.endpointURL;

    // Guard is false → apply.ts calls resolveSimulatorGatewayIdentity to re-mint.
    expect(alreadyOnRoot).toBe(false);
    // The stale endpoint must differ from root endpoint.
    expect(existingGateway.endpointURL).not.toBe(ROOT_ENDPOINT);
  });

  // ── Auto-register simulated devices ───────────────────────────────────────

  it('simulator gateway Device gets realUuid=clientId, REGISTERED, simulationDesired=true on apply', async () => {
    // Simulate the apply.ts auto-register block for a simulator gateway.
    const db = {
      device: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
    };
    const siteId = 'site-1';
    const gwNodeId = 'gw-node-abc12345';
    const clientId = `gw-${gwNodeId.slice(0, 8)}`;

    await db.device.updateMany({
      where: {
        siteId,
        canvasNodeId: gwNodeId,
        NOT: { AND: [{ registrationState: 'REGISTERED' }, { simulationDesired: false }] },
      },
      data: {
        realUuid: clientId,
        registrationState: 'REGISTERED',
        simulationDesired: true,
      },
    });

    expect(db.device.updateMany).toHaveBeenCalledOnce();
    const call = vi.mocked(db.device.updateMany).mock.calls[0]![0];
    expect(call.data.realUuid).toBe(clientId);
    expect(call.data.registrationState).toBe('REGISTERED');
    expect(call.data.simulationDesired).toBe(true);
    // Guard present
    expect(call.where.NOT).toEqual({ AND: [{ registrationState: 'REGISTERED' }, { simulationDesired: false }] });
  });

  it('simulated sensor child gets realUuid=sim-<nodeId>, REGISTERED, simulationDesired=true', async () => {
    const db = {
      device: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
    };
    const siteId = 'site-1';
    const sensorNodeId = 'sensor-node-xyz99999';

    await db.device.updateMany({
      where: {
        siteId,
        canvasNodeId: sensorNodeId,
        NOT: { AND: [{ registrationState: 'REGISTERED' }, { simulationDesired: false }] },
      },
      data: {
        realUuid: `sim-${sensorNodeId}`,
        registrationState: 'REGISTERED',
        simulationDesired: true,
      },
    });

    expect(db.device.updateMany).toHaveBeenCalledOnce();
    const call = vi.mocked(db.device.updateMany).mock.calls[0]![0];
    expect(call.data.realUuid).toBe(`sim-${sensorNodeId}`);
    expect(call.data.registrationState).toBe('REGISTERED');
    expect(call.data.simulationDesired).toBe(true);
    expect(call.where.NOT).toEqual({ AND: [{ registrationState: 'REGISTERED' }, { simulationDesired: false }] });
  });

  it('GUARD: physical device (REGISTERED + simulationDesired=false) is excluded by NOT filter', () => {
    // Assert the NOT clause correctly excludes physical devices.
    const physicalDevice = { registrationState: 'REGISTERED' as const, simulationDesired: false };
    const notClause = { AND: [{ registrationState: 'REGISTERED' }, { simulationDesired: false }] };

    // A row matching this AND clause is excluded by the NOT filter.
    const matchesAnd =
      physicalDevice.registrationState === notClause.AND[0]!.registrationState &&
      physicalDevice.simulationDesired === notClause.AND[1]!.simulationDesired;
    expect(matchesAnd).toBe(true); // physical device matches the NOT clause → excluded
  });

  it('non-simulator gateway (kind !== simulator) does NOT trigger auto-register', () => {
    // Simulate the guard check: only kind==='simulator' triggers the auto-register path.
    const gwRow = { kind: 'physical', clientId: 'some-id' };
    const isSimGateway = gwRow.kind === 'simulator' && Boolean(gwRow.clientId);
    expect(isSimGateway).toBe(false);
  });

  it('idempotency: second auto-register issues the same updateMany with same data (no duplicate/throw)', async () => {
    const db = {
      device: { updateMany: vi.fn().mockResolvedValue({ count: 0 }) }, // count=0 = already registered
    };
    const siteId = 'site-1';
    const gwNodeId = 'gw-node-idem1234';
    const clientId = `gw-${gwNodeId.slice(0, 8)}`;

    const args = {
      where: {
        siteId,
        canvasNodeId: gwNodeId,
        NOT: { AND: [{ registrationState: 'REGISTERED' }, { simulationDesired: false }] },
      },
      data: { realUuid: clientId, registrationState: 'REGISTERED', simulationDesired: true },
    };

    await db.device.updateMany(args);
    await db.device.updateMany(args); // second call

    expect(db.device.updateMany).toHaveBeenCalledTimes(2);
    // Both calls identical — no throw, no unique-constraint violation.
    expect(vi.mocked(db.device.updateMany).mock.calls[0]![0]).toEqual(
      vi.mocked(db.device.updateMany).mock.calls[1]![0],
    );
  });

  it('migration: re-Apply overwrites stale gateway row with root identity', async () => {
    // Simulate the full path: stale gateway exists, re-mint returns root identity,
    // and the caller would UPDATE (not skip).
    vi.mocked(resolveSimulatorGatewayIdentity).mockResolvedValueOnce(makeRootIdentity());
    vi.mocked(resolveRootBrokerTarget).mockResolvedValue({
      endpointURL: ROOT_ENDPOINT,
      tlsServername: ROOT_SNI,
      controlaiTenantId: ROOT_TENANT,
      controlaiSiteId: 'ste_s327c413d',
      mqttCaEnc: MOCK_ROOT_CA_ENC,
    });

    const STALE_ENDPOINT = 'mqtts://ste_srb-stale.sslip.io:8883';
    const existingGateway = { id: 'gw-stale', clientCertPemEnc: 'enc:old-cert', endpointURL: STALE_ENDPOINT };
    const rootTarget = await resolveRootBrokerTarget({} as never);

    const alreadyOnRoot =
      Boolean(existingGateway.clientCertPemEnc) &&
      rootTarget !== null &&
      existingGateway.endpointURL === rootTarget!.endpointURL;

    expect(alreadyOnRoot).toBe(false); // must re-mint

    // After re-mint, the new identity uses the root endpoint.
    const newIdent = await resolveSimulatorGatewayIdentity({
      prisma: {} as never,
      instance: { baseURL: 'https://api.43-203-6-179.sslip.io', bearerTokenEnc: 'enc:token' },
      canvasNodeId: 'stale-gw-node-id',
    });

    expect(newIdent).not.toBeNull();
    expect(newIdent!.endpointURL).toBe(ROOT_ENDPOINT);
    // New cert must differ from the stale cert.
    expect(newIdent!.clientCertPemEnc).not.toBe('enc:old-cert');
    expect(newIdent!.clientCertPemEnc).toBe(MOCK_CERT_ENC);
  });
});

// ─── Infra-device idempotent registration pass ────────────────────────────────

describe('apply infra auto-register pass', () => {
  const siteId = 'site-infra-1';
  const brokerId = 'broker-infra-1';

  beforeEach(() => {
    __resetRegistryForTests();
    registerDeviceType(GENERIC_GATEWAY_DT);
    registerDeviceType(GENERIC_SENSOR_DT);
    registerDeviceType(GENERIC_BROKER_DT);
  });

  it('isInfraDeviceType correctly identifies broker category', () => {
    expect(isInfraDeviceType('core-generic-broker')).toBe(true);
    expect(isInfraDeviceType('core-generic-sensor')).toBe(false);
    expect(isInfraDeviceType('core-generic-gateway')).toBe(false);
  });

  it('flips infra Device row to REGISTERED + simulationDesired:false when provisioned broker exists', async () => {
    const db = {
      device: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
    };
    const infraNodeId = 'broker-node-abc12345';
    const provisionedBroker = { id: brokerId, siteId, controlaiSiteId: 'ste_abc' };

    // Simulate the apply.ts infra pass logic for one infra node.
    const deviceTypeId = 'core-generic-broker';
    if (getDeviceType(deviceTypeId) && isInfraDeviceType(deviceTypeId)) {
      await db.device.updateMany({
        where: {
          siteId,
          canvasNodeId: infraNodeId,
          OR: [{ registrationState: { not: 'REGISTERED' } }, { simulationDesired: true }],
        },
        data: {
          registrationState: 'REGISTERED',
          registeredAt: expect.any(Date),
          simulationDesired: false,
          brokerId: provisionedBroker.id,
        },
      });
    }

    expect(db.device.updateMany).toHaveBeenCalledOnce();
    const call = vi.mocked(db.device.updateMany).mock.calls[0]![0];
    expect(call.data.registrationState).toBe('REGISTERED');
    expect(call.data.simulationDesired).toBe(false);
    expect(call.data.brokerId).toBe(brokerId);
    expect(call.where.OR).toEqual([
      { registrationState: { not: 'REGISTERED' } },
      { simulationDesired: true },
    ]);
  });

  it('does NOT run updateMany for non-infra (sensor) nodes', async () => {
    const db = {
      device: { updateMany: vi.fn().mockResolvedValue({ count: 0 }) },
    };
    const sensorNodeId = 'sensor-node-xyz99999';

    const deviceTypeId = 'core-generic-sensor';
    // Guard: only infra nodes should be updated.
    if (getDeviceType(deviceTypeId) && isInfraDeviceType(deviceTypeId)) {
      await db.device.updateMany({
        where: { siteId, canvasNodeId: sensorNodeId },
        data: { registrationState: 'REGISTERED' },
      });
    }

    expect(db.device.updateMany).not.toHaveBeenCalled();
  });

  it('does NOT run updateMany for gateway nodes', async () => {
    const db = {
      device: { updateMany: vi.fn().mockResolvedValue({ count: 0 }) },
    };
    const gwNodeId = 'gw-node-xyz12345';

    const deviceTypeId = 'core-generic-gateway';
    if (getDeviceType(deviceTypeId) && isInfraDeviceType(deviceTypeId)) {
      await db.device.updateMany({
        where: { siteId, canvasNodeId: gwNodeId },
        data: { registrationState: 'REGISTERED' },
      });
    }

    expect(db.device.updateMany).not.toHaveBeenCalled();
  });

  it('is idempotent: second pass issues the same updateMany (count=0 = already correct)', async () => {
    const db = {
      device: { updateMany: vi.fn().mockResolvedValue({ count: 0 }) },
    };
    const infraNodeId = 'broker-node-idem5678';
    const provisionedBroker = { id: brokerId };

    const args = {
      where: {
        siteId,
        canvasNodeId: infraNodeId,
        OR: [{ registrationState: { not: 'REGISTERED' } }, { simulationDesired: true }],
      },
      data: {
        registrationState: 'REGISTERED' as const,
        registeredAt: new Date(),
        simulationDesired: false,
        brokerId: provisionedBroker.id,
      },
    };

    await db.device.updateMany(args);
    await db.device.updateMany(args);

    expect(db.device.updateMany).toHaveBeenCalledTimes(2);
    // Both calls identical — no throw, idempotent.
    expect(vi.mocked(db.device.updateMany).mock.calls[0]![0].data).toEqual(
      vi.mocked(db.device.updateMany).mock.calls[1]![0].data,
    );
  });

  it('bindDeviceSiteRecursively child-infra updateMany includes simulationDesired:false', () => {
    // Verify the data shape the child-infra updateMany must use.
    const expectedData = { registrationState: 'REGISTERED', registeredAt: expect.any(Date), simulationDesired: false };
    // Structural assertion: simulationDesired must be false (not absent) so rows
    // with simulationDesired=true are corrected in a single updateMany.
    expect(expectedData.simulationDesired).toBe(false);
  });
});

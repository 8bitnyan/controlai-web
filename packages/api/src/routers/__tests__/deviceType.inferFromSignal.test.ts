import { beforeEach, describe, expect, it, vi } from 'vitest';
import { registerDeviceType, __resetRegistryForTests } from '@controlai-web/shared-types';
import { appRouter } from '../../root';
import { firmwareSignatureHash } from '../../lib/firmware-signature';

vi.mock('../../lib/audit-writer', () => ({ writeAudit: vi.fn().mockResolvedValue(undefined) }));

const makeCaller = (prisma: any, isSystemAdmin = true) => {
  const now = new Date();
  return appRouter.createCaller({
    prisma,
    session: {
      session: { id: 's1', createdAt: now, updatedAt: now, userId: 'u1', expiresAt: now, token: 't1' },
      user: { id: 'u1', createdAt: now, updatedAt: now, email: 'a@a.com', emailVerified: true, name: 'u1', isSystemAdmin },
    },
    userId: 'u1',
    req: new Request('http://localhost'),
  } as any);
};

/** Minimal sensor payload — no children → infers category:'sensor' */
const sensorPayload = { type: 'MODULES_INCLINO' };

/** Gateway payload with one child → infers category:'gateway' */
const gatewayPayload = {
  type: 'MODULES_MAIN',
  info: {
    devices: [{ id: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], type: 'MODULES_VM' }],
  },
};

describe('deviceType.inferFromSignal', () => {
  beforeEach(() => vi.clearAllMocks());

  it('unknown sensor firmware → draft prefill with firmwareSigHash, no defaultSignal', async () => {
    const hash = firmwareSignatureHash('MODULES_INCLINO', 'sensor');
    const prisma: any = {
      incomingDevice: { findFirst: vi.fn().mockResolvedValue({ lastPayloadSnippet: sensorPayload }) },
      deviceType: {
        // Both findUnique calls (hash-check + id-collision-check) return null
        findUnique: vi.fn().mockResolvedValue(null),
      },
    };
    const result = await makeCaller(prisma).deviceType.inferFromSignal({ hwid: 'hw-1' });

    expect(result.alreadyExists).toBe(false);
    if (!result.alreadyExists) {
      expect(result.prefill.firmwareSigHash).toBe(hash);
      expect(result.prefill.category).toBe('sensor');
      expect(result.prefill.id).toMatch(/^auto-/);
      // No confidence field
      expect(result).not.toHaveProperty('confidence');
      // No guessed defaultSignal for sensors
      expect(result.prefill).not.toHaveProperty('defaultSignal');
      // Schema-required fields must be present
      expect(result.prefill.displayName).toBeTruthy();
      expect(result.prefill.manufacturer).toBeTruthy();
      expect(result.prefill.model).toBeTruthy();
    }
  });

  it('known firmware (hash hit) → alreadyExists:true + deviceTypeId', async () => {
    const prisma: any = {
      incomingDevice: { findFirst: vi.fn().mockResolvedValue({ lastPayloadSnippet: sensorPayload }) },
      deviceType: {
        // First findUnique (hash check) returns an existing row
        findUnique: vi.fn().mockResolvedValue({ id: 'existing-tilt-type' }),
      },
    };
    const result = await makeCaller(prisma).deviceType.inferFromSignal({ hwid: 'hw-1' });

    expect(result).toEqual({ alreadyExists: true, deviceTypeId: 'existing-tilt-type' });
  });

  it('non-admin caller → FORBIDDEN', async () => {
    const prisma: any = {};
    await expect(
      makeCaller(prisma, false).deviceType.inferFromSignal({ hwid: 'hw-1' }),
    ).rejects.toMatchObject({ message: 'System admin access required' });
  });

  it('no payload for hwid → NOT_FOUND', async () => {
    const prisma: any = {
      incomingDevice: { findFirst: vi.fn().mockResolvedValue(null) },
    };
    await expect(
      makeCaller(prisma).deviceType.inferFromSignal({ hwid: 'unknown-hw' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('gateway payload → infers category:gateway with correct hash', async () => {
    const hash = firmwareSignatureHash('MODULES_MAIN', 'gateway');
    const prisma: any = {
      incomingDevice: { findFirst: vi.fn().mockResolvedValue({ lastPayloadSnippet: gatewayPayload }) },
      deviceType: { findUnique: vi.fn().mockResolvedValue(null) },
    };
    const result = await makeCaller(prisma).deviceType.inferFromSignal({ hwid: 'hw-gw' });

    expect(result.alreadyExists).toBe(false);
    if (!result.alreadyExists) {
      expect(result.prefill.category).toBe('gateway');
      expect(result.prefill.firmwareSigHash).toBe(hash);
    }
  });

  it('childIdHex picks the child node, not the gateway', async () => {
    // Child 0x0102030405060708090A0B0C → hex 0102030405060708090a0b0c
    const childHex = '0102030405060708090a0b0c'.toUpperCase();
    const hash = firmwareSignatureHash('MODULES_VM', 'sensor');
    const prisma: any = {
      incomingDevice: { findFirst: vi.fn().mockResolvedValue({ lastPayloadSnippet: gatewayPayload }) },
      deviceType: { findUnique: vi.fn().mockResolvedValue(null) },
    };
    const result = await makeCaller(prisma).deviceType.inferFromSignal({ hwid: 'hw-gw', childIdHex: childHex });

    expect(result.alreadyExists).toBe(false);
    if (!result.alreadyExists) {
      expect(result.prefill.category).toBe('sensor');
      expect(result.prefill.firmwareSigHash).toBe(hash);
    }
  });

  it('id collision → appends -2 suffix', async () => {
    const prisma: any = {
      incomingDevice: { findFirst: vi.fn().mockResolvedValue({ lastPayloadSnippet: sensorPayload }) },
      deviceType: {
        findUnique: vi.fn()
          .mockResolvedValueOnce(null)                                  // hash check miss
          .mockResolvedValueOnce({ id: 'auto-modules-inclino' }),       // id collision exists
        findMany: vi.fn().mockResolvedValue([{ id: 'auto-modules-inclino' }]),
      },
    };
    const result = await makeCaller(prisma).deviceType.inferFromSignal({ hwid: 'hw-1' });

    expect(result.alreadyExists).toBe(false);
    if (!result.alreadyExists) {
      expect(result.prefill.id).toBe('auto-modules-inclino-2');
    }
  });

  it('id collision with -2 already taken → uses -3', async () => {
    const prisma: any = {
      incomingDevice: { findFirst: vi.fn().mockResolvedValue({ lastPayloadSnippet: sensorPayload }) },
      deviceType: {
        findUnique: vi.fn()
          .mockResolvedValueOnce(null)                                  // hash check miss
          .mockResolvedValueOnce({ id: 'auto-modules-inclino' }),       // id collision exists
        findMany: vi.fn().mockResolvedValue([
          { id: 'auto-modules-inclino' },
          { id: 'auto-modules-inclino-2' },
        ]),
      },
    };
    const result = await makeCaller(prisma).deviceType.inferFromSignal({ hwid: 'hw-1' });

    expect(result.alreadyExists).toBe(false);
    if (!result.alreadyExists) {
      expect(result.prefill.id).toBe('auto-modules-inclino-3');
    }
  });

  it('unknown firmware code → known:false, needsReview:true, source DRAFT', async () => {
    const unknownPayload = { type: 'FOOBAR_UNKNOWN_XYZ' };
    const prisma: any = {
      incomingDevice: { findFirst: vi.fn().mockResolvedValue({ lastPayloadSnippet: unknownPayload }) },
      deviceType: { findUnique: vi.fn().mockResolvedValue(null) },
    };
    const result = await makeCaller(prisma).deviceType.inferFromSignal({ hwid: 'hw-unknown' });

    expect(result.alreadyExists).toBe(false);
    if (!result.alreadyExists) {
      expect(result.known).toBe(false);
      expect(result.needsReview).toBe(true);
      expect(result.prefill.source).toBe('DRAFT');
    }
  });

  it('known firmware code → known:true, needsReview:false, source FIRMWARE_DECLARED', async () => {
    // Register a manifest matching MODULES_INCLINO so it is "known"
    __resetRegistryForTests();
    registerDeviceType({
      id: 'modules-inclino',
      displayName: 'MODULES INCLINO',
      manufacturer: 'MODULES',
      model: 'INCLINO',
      category: 'sensor',
      visual: { iconRef: 'gauge', accentColor: '#888888' },
      ports: [],
      constraints: { minIntervalMs: 100 },
      defaultSignal: { rateMs: 1000, format: 'json', units: 'deg', range: { min: -180, max: 180 } },
      datasheet: { certifications: [] },
      registrationHints: { expectedChildTypeIds: [] },
      firmwareTypeIds: ['MODULES_INCLINO'],
    } as Parameters<typeof registerDeviceType>[0]);

    const prisma: any = {
      incomingDevice: { findFirst: vi.fn().mockResolvedValue({ lastPayloadSnippet: sensorPayload }) },
      deviceType: { findUnique: vi.fn().mockResolvedValue(null) },
    };
    const result = await makeCaller(prisma).deviceType.inferFromSignal({ hwid: 'hw-known' });

    expect(result.alreadyExists).toBe(false);
    if (!result.alreadyExists) {
      expect(result.known).toBe(true);
      expect(result.needsReview).toBe(false);
      expect(result.prefill.source).toBe('FIRMWARE_DECLARED');
    }
  });
});

describe('deviceType.create persists firmwareSigHash via toDeviceTypeColumns', () => {
  beforeEach(() => vi.clearAllMocks());

  it('create with firmwareSigHash on manifest → persisted to DeviceType row', async () => {
    const prisma: any = {
      organizationMember: { findFirst: vi.fn().mockResolvedValue({ orgId: 'o1' }) },
      deviceType: { create: vi.fn().mockResolvedValue({ id: 'auto-tilt' }) },
      deviceTypeVersion: { create: vi.fn().mockResolvedValue({}) },
      $transaction: vi.fn(async (fn: any) => fn(prisma)),
    };
    const manifest = {
      id: 'auto-tilt',
      category: 'sensor',
      displayName: 'Modules Inclino',
      manufacturer: 'Modules',
      model: 'Inclino',
      firmwareSigHash: 'abc123def456abcd',
      ports: [],
      firmwareTypeIds: [],
      datasheet: { certifications: [] },
      visual: { iconRef: 'gauge', accentColor: '#0ea5e9' },
      registrationHints: { expectedChildTypeIds: [] },
      constraints: { minIntervalMs: 100 },
    };

    await makeCaller(prisma).deviceType.create({ manifest });

    expect(prisma.deviceType.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ firmwareSigHash: 'abc123def456abcd' }),
      }),
    );
  });

  it('create without firmwareSigHash → null in DeviceType row', async () => {
    const prisma: any = {
      organizationMember: { findFirst: vi.fn().mockResolvedValue({ orgId: 'o1' }) },
      deviceType: { create: vi.fn().mockResolvedValue({ id: 'manual-dt' }) },
      deviceTypeVersion: { create: vi.fn().mockResolvedValue({}) },
      $transaction: vi.fn(async (fn: any) => fn(prisma)),
    };
    const manifest = {
      id: 'manual-dt',
      category: 'sensor',
      displayName: 'Manual',
      manufacturer: 'M',
      model: 'M2',
      ports: [],
      firmwareTypeIds: [],
      datasheet: { certifications: [] },
      visual: { iconRef: 'gauge', accentColor: '#0ea5e9' },
      registrationHints: { expectedChildTypeIds: [] },
      constraints: { minIntervalMs: 100 },
    };

    await makeCaller(prisma).deviceType.create({ manifest });

    expect(prisma.deviceType.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ firmwareSigHash: null }),
      }),
    );
  });

  it('duplicate firmwareSigHash → unique constraint error propagates from create', async () => {
    const uniqueError = Object.assign(new Error('Unique constraint failed: firmwareSigHash'), { code: 'P2002' });
    const prisma: any = {
      organizationMember: { findFirst: vi.fn().mockResolvedValue({ orgId: 'o1' }) },
      deviceType: { create: vi.fn().mockRejectedValue(uniqueError) },
      deviceTypeVersion: { create: vi.fn().mockResolvedValue({}) },
      $transaction: vi.fn(async (fn: any) => fn(prisma)),
    };
    const manifest = {
      id: 'auto-dup',
      category: 'sensor',
      displayName: 'Dup',
      manufacturer: 'D',
      model: 'X',
      firmwareSigHash: 'abc123def456abcd',
      ports: [],
      firmwareTypeIds: [],
      datasheet: { certifications: [] },
      visual: { iconRef: 'gauge', accentColor: '#0ea5e9' },
      registrationHints: { expectedChildTypeIds: [] },
      constraints: { minIntervalMs: 100 },
    };

    await expect(makeCaller(prisma).deviceType.create({ manifest })).rejects.toThrow();
  });
});

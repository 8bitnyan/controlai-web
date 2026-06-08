/**
 * Unit tests for the provisioning tRPC router.
 *
 * Strategy: mock the provisioning-kernel get/list functions + the broker
 * module's provision/start/stop/status/healthCheck/deprovision methods.
 * The Prisma client is mocked to avoid a live DB connection.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { appRouter } from '../../root';

const ORG_ID = 'cmorg000000000000000000001';
const PROJECT_ID = 'cmproj00000000000000000001';
const BROKER_ID = 'cmbrok00000000000000000001';

// ---------------------------------------------------------------------------
// Mock @controlai-web/provisioning-kernel
// ---------------------------------------------------------------------------
const mockModule = {
  id: 'mqtt/emqx',
  category: 'mqtt',
  implementation: 'emqx',
  displayName: 'EMQX 5.x (MQTT broker)',
  configSchema: { safeParse: vi.fn().mockReturnValue({ success: true, data: {} }), parse: vi.fn().mockReturnValue({}) },
  provision: vi.fn().mockResolvedValue({ ecsServiceName: 'emqx-svc', endpointHost: 'mqtt.example.com', primaryPort: 1883 }),
  start: vi.fn().mockResolvedValue(undefined),
  stop: vi.fn().mockResolvedValue(undefined),
  status: vi.fn().mockResolvedValue({ state: 'running' }),
  healthCheck: vi.fn().mockResolvedValue({ healthy: true, latencyMs: 42 }),
  update: vi.fn().mockResolvedValue({}),
  deprovision: vi.fn().mockResolvedValue(undefined),
};

vi.mock('@controlai-web/provisioning-kernel', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@controlai-web/provisioning-kernel')>();
  return {
    ...actual,
    get: vi.fn((id: string) => {
      if (id === 'mqtt/emqx') return mockModule;
      const err = new Error(`Unknown module: ${id}`);
      (err as Error & { code?: string }).code = 'UNKNOWN_MODULE_ID';
      throw err;
    }),
    list: vi.fn(() => [mockModule]),
  };
});

// Side-effect import — prevented by mock above, but import broker-provisioning to be safe
vi.mock('@controlai-web/broker-provisioning', () => ({}));

// ---------------------------------------------------------------------------
// Mock Prisma
// ---------------------------------------------------------------------------
const fakeRecord = {
  id: BROKER_ID,
  orgId: ORG_ID,
  projectId: PROJECT_ID,
  moduleId: 'mqtt/emqx',
  env: 'prod',
  status: 'RUNNING',
  config: {},
  ecsServiceName: 'emqx-svc',
  ecsTaskArn: 'arn:aws:ecs:us-east-1:123:task/abc',
  endpointHost: 'mqtt.example.com',
  mqttPort: 1883,
  mqttsPort: 8883,
  nlbTargetGroupArn: 'arn:aws:elasticloadbalancing:us-east-1:123:targetgroup/tg/abc',
  secretArn: 'arn:aws:secretsmanager:us-east-1:123:secret:emqx-tls',
  provisionProgress: null,
  lastSeenAt: new Date(),
  createdAt: new Date(),
  updatedAt: new Date(),
};

function makePrisma(role: 'OWNER' | 'ADMIN' | 'MEMBER' = 'OWNER') {
  return {
    organizationMember: { findUnique: vi.fn().mockResolvedValue({ role }) },
    provisionedBroker: {
      findMany: vi.fn().mockResolvedValue([fakeRecord]),
      findUnique: vi.fn().mockResolvedValue(fakeRecord),
      create: vi.fn().mockResolvedValue(fakeRecord),
      update: vi.fn().mockResolvedValue(fakeRecord),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    auditLog: { create: vi.fn().mockResolvedValue({}) },
  };
}

function makeCaller(prisma: ReturnType<typeof makePrisma>, role: 'OWNER' | 'ADMIN' | 'MEMBER' = 'OWNER') {
  const now = new Date();
  const ctx = {
    prisma,
    session: {
      session: { id: 's1', createdAt: now, updatedAt: now, userId: 'u1', expiresAt: now, token: 't1' },
      user: { id: 'u1', createdAt: now, updatedAt: now, email: 'u1@example.com', emailVerified: true, name: 'u1', isSystemAdmin: false },
    },
    userId: 'u1',
    orgId: ORG_ID,
    orgRole: role,
    req: new Request('http://localhost'),
  } as unknown as Parameters<typeof appRouter.createCaller>[0];
  return appRouter.createCaller(ctx);
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

beforeEach(() => {
  vi.clearAllMocks();
});

describe('provisioning.modules.list', () => {
  it('returns registered modules', async () => {
    const caller = makeCaller(makePrisma());
    const result = await caller.provisioning.modules.list({ orgId: ORG_ID });
    expect(Array.isArray(result)).toBe(true);
    expect(result[0]?.id).toBe('mqtt/emqx');
  });

  it('non-member is unauthorized', async () => {
    const prisma = makePrisma();
    prisma.organizationMember.findUnique = vi.fn().mockResolvedValue(null);
    const caller = makeCaller(prisma, 'MEMBER');
    await expect(caller.provisioning.modules.list({ orgId: ORG_ID })).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});

describe('provisioning.broker.list', () => {
  it('returns provisioned brokers for an org', async () => {
    const caller = makeCaller(makePrisma());
    const result = await caller.provisioning.broker.list({ orgId: ORG_ID });
    expect(Array.isArray(result)).toBe(true);
    expect(result[0]?.id).toBe(BROKER_ID);
  });
});

describe('provisioning.broker.provision', () => {
  it('resolves module and returns provision result', async () => {
    const prisma = makePrisma();
    const caller = makeCaller(prisma);
    const result = await caller.provisioning.broker.provision({
      orgId: ORG_ID,
      projectId: PROJECT_ID,
      moduleId: 'mqtt/emqx',
      env: 'prod',
      subdomain: 'acme-prod',
      config: {},
    });
    expect(result).toMatchObject({ ecsServiceName: 'emqx-svc', primaryPort: 1883 });
  });

  it('rejects MEMBER callers', async () => {
    const prisma = makePrisma('MEMBER');
    const caller = makeCaller(prisma, 'MEMBER');
    await expect(
      caller.provisioning.broker.provision({
        orgId: ORG_ID,
        projectId: PROJECT_ID,
        moduleId: 'mqtt/emqx',
        env: 'prod',
        subdomain: 'acme-prod',
        config: {},
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('returns NOT_FOUND for unknown module', async () => {
    const caller = makeCaller(makePrisma());
    await expect(
      caller.provisioning.broker.provision({
        orgId: ORG_ID,
        projectId: PROJECT_ID,
        moduleId: 'unknown/module',
        env: 'prod',
        subdomain: 'acme-prod',
        config: {},
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('provisioning.broker.status', () => {
  it('returns status from module', async () => {
    const caller = makeCaller(makePrisma());
    const result = await caller.provisioning.broker.status({
      orgId: ORG_ID,
      projectId: PROJECT_ID,
      provisionedBrokerId: BROKER_ID,
    });
    expect(result).toMatchObject({ state: 'running' });
  });
});

describe('provisioning.broker.healthCheck', () => {
  it('returns health result from module', async () => {
    const caller = makeCaller(makePrisma());
    const result = await caller.provisioning.broker.healthCheck({
      orgId: ORG_ID,
      projectId: PROJECT_ID,
      provisionedBrokerId: BROKER_ID,
    });
    expect(result).toMatchObject({ healthy: true, latencyMs: 42 });
  });
});

describe('provisioning.broker.start', () => {
  it('calls module.start and returns success', async () => {
    const caller = makeCaller(makePrisma());
    const result = await caller.provisioning.broker.start({
      orgId: ORG_ID,
      projectId: PROJECT_ID,
      provisionedBrokerId: BROKER_ID,
    });
    expect(result).toMatchObject({ success: true });
    expect(mockModule.start).toHaveBeenCalledOnce();
  });
});

describe('provisioning.broker.stop', () => {
  it('calls module.stop and returns success', async () => {
    const caller = makeCaller(makePrisma());
    const result = await caller.provisioning.broker.stop({
      orgId: ORG_ID,
      projectId: PROJECT_ID,
      provisionedBrokerId: BROKER_ID,
    });
    expect(result).toMatchObject({ success: true });
    expect(mockModule.stop).toHaveBeenCalledOnce();
  });
});

describe('provisioning.broker.deprovision', () => {
  it('calls module.deprovision and returns success', async () => {
    const caller = makeCaller(makePrisma());
    const result = await caller.provisioning.broker.deprovision({
      orgId: ORG_ID,
      projectId: PROJECT_ID,
      provisionedBrokerId: BROKER_ID,
    });
    expect(result).toMatchObject({ success: true });
    expect(mockModule.deprovision).toHaveBeenCalledOnce();
  });

  it('returns FORBIDDEN if broker belongs to different org', async () => {
    const prisma = makePrisma();
    prisma.provisionedBroker.findUnique = vi.fn().mockResolvedValue({ ...fakeRecord, orgId: 'other-org' });
    const caller = makeCaller(prisma);
    await expect(
      caller.provisioning.broker.deprovision({
        orgId: ORG_ID,
        projectId: PROJECT_ID,
        provisionedBrokerId: BROKER_ID,
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});

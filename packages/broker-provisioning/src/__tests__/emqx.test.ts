/**
 * EMQX module unit tests.
 *
 * AWS SDK helpers and Prisma are mocked. Tests verify the shape of calls
 * made during provision/start/stop/status/deprovision, not the real AWS API.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { z } from 'zod';

// ---------------------------------------------------------------------------
// Mocks — all vi.mock calls must be at the TOP before any imports
// (Vitest hoists vi.mock to the top of the module automatically)
// ---------------------------------------------------------------------------

vi.mock('@controlai-web/db', () => ({
  prisma: {
    provisionedBroker: {
      // Return a record with an id so provision() can capture recordId
      create: vi.fn().mockResolvedValue({ id: 'broker-rec-001', orgId: 'org-1', projectId: 'proj-1', moduleId: 'mqtt/emqx', env: 'dev', status: 'PROVISIONING' }),
      findUnique: vi.fn(),
      update: vi.fn().mockResolvedValue({}),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
  },
}));

vi.mock('../lib/ecs-helper', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/ecs-helper')>();
  return {
    ...actual,
    registerTaskDef: vi.fn().mockResolvedValue('arn:aws:ecs:us-east-1:123:task-definition/emqx:1'),
    createEcsService: vi.fn().mockResolvedValue(undefined),
    scaleEcsService: vi.fn().mockResolvedValue(undefined),
    deleteEcsService: vi.fn().mockResolvedValue(undefined),
    describeEcsService: vi.fn().mockResolvedValue({ runningCount: 1, desiredCount: 1, lastStatus: 'ACTIVE' }),
    createNlbTargetGroup: vi.fn().mockResolvedValue('arn:aws:elasticloadbalancing:us-east-1:123:targetgroup/tg/abc'),
    deleteNlbTargetGroup: vi.fn().mockResolvedValue(undefined),
    storeTlsSecret: vi.fn().mockResolvedValue('arn:aws:secretsmanager:us-east-1:123:secret:emqx-tls'),
    retrieveTlsSecret: vi.fn().mockResolvedValue({ cert: '', key: 'admin-password-mock', ca: '' }),
    deleteSecret: vi.fn().mockResolvedValue(undefined),
    generateInstanceId: vi.fn().mockReturnValue('emqx-test-abc12345'),
  };
});

vi.mock('../lib/emqx-rest', () => ({
  makeEmqxClient: vi.fn().mockReturnValue({
    isHealthy: vi.fn().mockResolvedValue({ healthy: true, status: 'Node is running', latencyMs: 5 }),
    createUser: vi.fn().mockResolvedValue(undefined),
    deleteUser: vi.fn().mockResolvedValue(undefined),
    createAclRules: vi.fn().mockResolvedValue(undefined),
    deleteAclRules: vi.fn().mockResolvedValue(undefined),
  }),
  EmqxRestClient: vi.fn(),
}));

// ---------------------------------------------------------------------------
// Import module under test (AFTER mocks)
// ---------------------------------------------------------------------------
import MqttEmqxModule from '../modules/mqtt-emqx/index';
import { EmqxConfigSchema } from '../modules/mqtt-emqx/index';
import { scaleEcsService, deleteEcsService, describeEcsService, deleteNlbTargetGroup, deleteSecret } from '../lib/ecs-helper';
import { prisma } from '@controlai-web/db';

// ---------------------------------------------------------------------------
// Test fixtures
// ---------------------------------------------------------------------------

const BASE_RECORD = {
  id: 'broker-rec-001',
  orgId: 'org-1',
  projectId: 'proj-1',
  moduleId: 'mqtt/emqx',
  env: 'dev',
  status: 'RUNNING',
  config: {},
  ecsServiceName: 'emqx-broker-test',
  ecsTaskArn: 'arn:aws:ecs:us-east-1:123:task/abc',
  endpointHost: 'mqtt.example.com',
  mqttPort: 1883,
  mqttsPort: 8883,
  nlbTargetGroupArn: 'arn:aws:elasticloadbalancing:us-east-1:123:targetgroup/tg/abc',
  secretArn: 'arn:aws:secretsmanager:us-east-1:123:secret:emqx-tls',
  provisionProgress: null,
  lastSeenAt: null,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const mockSecrets = {
  get: async () => 'secret',
  put: async () => 'arn:aws:secretsmanager:us-east-1:123:secret:test',
  delete: async () => {},
};

const mockCtx = {
  orgId: 'org-1',
  projectId: 'proj-1',
  env: 'dev' as const,
  subdomain: 'test-subdomain',
  secrets: mockSecrets,
};

const mockRef = { id: 'broker-rec-001' };

beforeEach(() => {
  vi.mocked(prisma.provisionedBroker.findUnique).mockResolvedValue(BASE_RECORD as never);
  vi.mocked(scaleEcsService).mockResolvedValue(undefined);
  vi.mocked(deleteEcsService).mockResolvedValue(undefined);
  vi.mocked(deleteNlbTargetGroup).mockResolvedValue(undefined);
  vi.mocked(deleteSecret).mockResolvedValue(undefined);
  vi.mocked(describeEcsService).mockResolvedValue({ runningCount: 1, desiredCount: 1, lastStatus: 'ACTIVE' });
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('mqtt/emqx module properties', () => {
  it('has correct id, category, implementation', () => {
    expect(MqttEmqxModule.id).toBe('mqtt/emqx');
    expect(MqttEmqxModule.category).toBe('mqtt');
    expect(MqttEmqxModule.implementation).toBe('emqx');
    expect(MqttEmqxModule.displayName).toBeTruthy();
  });

  it('has a Zod configSchema', () => {
    expect(MqttEmqxModule.configSchema).toBeInstanceOf(z.ZodType);
  });
});

describe('EmqxConfigSchema', () => {
  it('defaults imageTag to 5.10 and tlsEnabled to true', () => {
    const result = EmqxConfigSchema.parse({});
    expect(result.imageTag).toBe('5.10');
    expect(result.tlsEnabled).toBe(true);
  });

  it('accepts HIGH throughputTier', () => {
    const result = EmqxConfigSchema.parse({ throughputTier: 'HIGH' });
    expect(result.throughputTier).toBe('HIGH');
  });

  it('rejects unknown throughputTier', () => {
    expect(EmqxConfigSchema.safeParse({ throughputTier: 'EXTREME' }).success).toBe(false);
  });
});

describe('mqtt/emqx provision()', () => {
  it('returns ProvisionResult with ECS handles + endpoint', async () => {
    const result = await MqttEmqxModule.provision(mockCtx, EmqxConfigSchema.parse({ tlsEnabled: false }));
    expect(result.primaryPort).toBe(1883);
    expect(result.ecsServiceName).toBeTruthy();
    expect(typeof result.endpointHost).toBe('string');
  });

  it('returns recordId so callers can reference the persisted ProvisionedBroker', async () => {
    const result = await MqttEmqxModule.provision(mockCtx, EmqxConfigSchema.parse({ tlsEnabled: false }));
    // recordId must be the ProvisionedBroker.id returned from create()
    expect(result.recordId).toBe('broker-rec-001');
  });

  it('returns tlsPort when TLS is enabled', async () => {
    const result = await MqttEmqxModule.provision(
      mockCtx,
      EmqxConfigSchema.parse({ tlsEnabled: true }),
    );
    expect(result.tlsPort).toBe(8883);
  });

  it('does NOT return tlsPort when TLS is disabled', async () => {
    const result = await MqttEmqxModule.provision(
      mockCtx,
      EmqxConfigSchema.parse({ tlsEnabled: false }),
    );
    expect(result.tlsPort).toBeUndefined();
  });
});

describe('mqtt/emqx start()', () => {
  it('scales ECS service to 1', async () => {
    await MqttEmqxModule.start(mockCtx, mockRef);
    expect(scaleEcsService).toHaveBeenCalledWith(
      expect.anything(),
      'emqx-broker-test',
      1,
    );
  });
});

describe('mqtt/emqx stop()', () => {
  it('scales ECS service to 0', async () => {
    await MqttEmqxModule.stop(mockCtx, mockRef);
    expect(scaleEcsService).toHaveBeenCalledWith(
      expect.anything(),
      'emqx-broker-test',
      0,
    );
  });
});

describe('mqtt/emqx status()', () => {
  it('returns running state when service has runningCount > 0', async () => {
    const result = await MqttEmqxModule.status(mockCtx, mockRef);
    expect(result.state).toBe('running');
  });

  it('returns stopped state when STOPPED in DB', async () => {
    vi.mocked(describeEcsService).mockResolvedValueOnce({ runningCount: 0, desiredCount: 0, lastStatus: 'ACTIVE' });
    vi.mocked(prisma.provisionedBroker.findUnique).mockResolvedValueOnce({ ...BASE_RECORD, status: 'STOPPED' } as never);
    const result = await MqttEmqxModule.status(mockCtx, mockRef);
    expect(result.state).toBe('stopped');
  });

  it('returns unknown when ECS service is not found', async () => {
    vi.mocked(describeEcsService).mockResolvedValueOnce(null);
    const result = await MqttEmqxModule.status(mockCtx, mockRef);
    expect(result.state).toBe('unknown');
  });
});

describe('mqtt/emqx healthCheck()', () => {
  it('returns healthy when EMQX /status responds positively', async () => {
    const result = await MqttEmqxModule.healthCheck(mockCtx, mockRef);
    expect(result.healthy).toBe(true);
    expect(typeof result.latencyMs).toBe('number');
  });
});

describe('mqtt/emqx deprovision()', () => {
  it('deletes ECS service, NLB TG, and secret', async () => {
    await MqttEmqxModule.deprovision(mockCtx, mockRef);
    expect(deleteEcsService).toHaveBeenCalledWith(expect.anything(), 'emqx-broker-test');
    expect(deleteNlbTargetGroup).toHaveBeenCalledWith(
      expect.anything(),
      'arn:aws:elasticloadbalancing:us-east-1:123:targetgroup/tg/abc',
    );
    expect(deleteSecret).toHaveBeenCalledWith(
      expect.anything(),
      'arn:aws:secretsmanager:us-east-1:123:secret:emqx-tls',
    );
  });

  it('updates ProvisionedBroker status to DELETED', async () => {
    await MqttEmqxModule.deprovision(mockCtx, mockRef);
    expect(prisma.provisionedBroker.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: 'DELETED' }) }),
    );
  });
});

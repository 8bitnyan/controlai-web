/**
 * Unit tests for the provisioning tRPC router.
 *
 * All module provisioning calls and Prisma queries are mocked.
 * Tests verify routing, permission guards, input validation, and audit writes.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

// ---------------------------------------------------------------------------
// Mock the broker-provisioning side-effect import so no real AWS calls happen
// ---------------------------------------------------------------------------
vi.mock('@controlai-web/broker-provisioning', () => ({}));

// Mock the kernel registry
vi.mock('@controlai-web/provisioning-kernel', () => {
  const mockEmqxModule = {
    id: 'mqtt/emqx',
    category: 'mqtt',
    implementation: 'emqx',
    displayName: 'EMQX 5.x (MQTT broker)',
    configSchema: {
      safeParse: vi.fn().mockReturnValue({ success: true, data: { imageTag: '5.10', tlsEnabled: true } }),
      parse: vi.fn().mockReturnValue({ imageTag: '5.10', tlsEnabled: true }),
    },
    provision: vi.fn().mockResolvedValue({
      recordId: 'broker-rec-001',
      ecsServiceName: 'emqx-svc',
      ecsTaskArn: 'arn:aws:ecs:us-east-1:123:task-definition/emqx:1',
      endpointHost: 'mqtt.example.com',
      primaryPort: 1883,
      tlsPort: 8883,
      nlbTargetGroupArn: 'arn:aws:elasticloadbalancing:us-east-1:123:targetgroup/tg/abc',
      secretArn: 'arn:aws:secretsmanager:us-east-1:123:secret:tls',
    }),
    start: vi.fn().mockResolvedValue(undefined),
    stop: vi.fn().mockResolvedValue(undefined),
    status: vi.fn().mockResolvedValue({ state: 'running', message: 'running=1 desired=1' }),
    healthCheck: vi.fn().mockResolvedValue({ healthy: true, latencyMs: 5 }),
    update: vi.fn().mockResolvedValue({ ecsServiceName: 'emqx-svc', primaryPort: 1883 }),
    deprovision: vi.fn().mockResolvedValue(undefined),
  };

  return {
    get: vi.fn().mockImplementation((id: string) => {
      if (id === 'mqtt/emqx') return mockEmqxModule;
      const err = new Error(`Unknown module: ${id}`);
      (err as Error & { code?: string }).code = 'UNKNOWN_MODULE_ID';
      throw err;
    }),
    list: vi.fn().mockReturnValue([mockEmqxModule]),
  };
});

import { appRouter } from '../../root';
import { get as getModule, list as listModules } from '@controlai-web/provisioning-kernel';

// ---------------------------------------------------------------------------
// Test fixtures
// ---------------------------------------------------------------------------

const ORG_ID = 'org-provisioning-test-001';
const PROJECT_ID = 'proj-001';
const BROKER_ID = 'broker-rec-001';
const now = new Date();

const CANVAS_NODE_ID = 'canvas-node-broker-001';
const SITE_GROUP_ID = 'site-grp-001';

const BASE_BROKER_RECORD = {
  id: BROKER_ID,
  orgId: ORG_ID,
  projectId: PROJECT_ID,
  moduleId: 'mqtt/emqx',
  env: 'prod',
  status: 'RUNNING',
  canvasNodeId: null,
  config: { imageTag: '5.10', tlsEnabled: true },
  ecsServiceName: 'emqx-svc',
  ecsTaskArn: 'arn:aws:ecs:us-east-1:123:task-definition/emqx:1',
  endpointHost: 'mqtt.example.com',
  mqttPort: 1883,
  mqttsPort: 8883,
  nlbTargetGroupArn: 'arn:aws:elasticloadbalancing:us-east-1:123:targetgroup/tg/abc',
  secretArn: 'arn:aws:secretsmanager:us-east-1:123:secret:tls',
  provisionProgress: null,
  lastSeenAt: null,
  createdAt: now,
  updatedAt: now,
};

function makePrisma() {
  return {
    organizationMember: {
      findUnique: vi.fn().mockResolvedValue({ role: 'OWNER' }),
    },
    provisionedBroker: {
      findMany: vi.fn().mockResolvedValue([BASE_BROKER_RECORD]),
      // findUnique returns the full record; used by provision (recordId lookup), get, start, stop, etc.
      findUnique: vi.fn().mockResolvedValue(BASE_BROKER_RECORD),
      update: vi.fn().mockImplementation(({ data }: { data: Record<string, unknown> }) =>
        Promise.resolve({ ...BASE_BROKER_RECORD, ...data }),
      ),
    },
    site: {
      findUnique: vi.fn().mockResolvedValue({
        projectId: PROJECT_ID,
        project: { orgId: ORG_ID },
      }),
    },
    auditLog: {
      create: vi.fn().mockResolvedValue({}),
    },
  };
}

function makeCallerAs(prisma: ReturnType<typeof makePrisma>, role = 'OWNER') {
  prisma.organizationMember.findUnique.mockResolvedValue({ role });
  const ctx = {
    prisma,
    session: {
      session: { id: 's1', createdAt: now, updatedAt: now, userId: 'u1', expiresAt: now, token: 't1' },
      user: { id: 'u1', createdAt: now, updatedAt: now, email: 'u1@example.com', emailVerified: true, name: 'u1' },
    },
    userId: 'u1',
    orgId: null,
    orgRole: null,
    req: new Request('http://localhost'),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any;
  return appRouter.createCaller(ctx);
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('provisioning.modules.list', () => {
  it('returns the registered module catalog', async () => {
    const prisma = makePrisma();
    const caller = makeCallerAs(prisma);
    const result = await caller.provisioning.modules.list({ orgId: ORG_ID });
    expect(listModules).toHaveBeenCalled();
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      id: 'mqtt/emqx',
      category: 'mqtt',
      implementation: 'emqx',
      displayName: 'EMQX 5.x (MQTT broker)',
    });
  });

  it('includes configSchema in the result', async () => {
    const prisma = makePrisma();
    const caller = makeCallerAs(prisma);
    const result = await caller.provisioning.modules.list({ orgId: ORG_ID });
    expect(result[0]?.configSchema).toBeDefined();
  });
});

describe('provisioning.broker.list', () => {
  it('returns provisioned brokers for an org', async () => {
    const prisma = makePrisma();
    const caller = makeCallerAs(prisma);
    const result = await caller.provisioning.broker.list({ orgId: ORG_ID });
    expect(prisma.provisionedBroker.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ orgId: ORG_ID }) }),
    );
    expect(result).toHaveLength(1);
    expect(result[0]?.id).toBe(BROKER_ID);
  });

  it('filters by projectId when provided', async () => {
    const prisma = makePrisma();
    const caller = makeCallerAs(prisma);
    await caller.provisioning.broker.list({ orgId: ORG_ID, projectId: PROJECT_ID });
    expect(prisma.provisionedBroker.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ orgId: ORG_ID, projectId: PROJECT_ID }),
      }),
    );
  });

  it('filters by canvasNodeId when provided', async () => {
    const prisma = makePrisma();
    const caller = makeCallerAs(prisma);
    await caller.provisioning.broker.list({
      orgId: ORG_ID,
      projectId: PROJECT_ID,
      canvasNodeId: CANVAS_NODE_ID,
    });
    expect(prisma.provisionedBroker.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          orgId: ORG_ID,
          projectId: PROJECT_ID,
          canvasNodeId: CANVAS_NODE_ID,
        }),
      }),
    );
  });

  it('omits canvasNodeId from where clause when not provided', async () => {
    const prisma = makePrisma();
    const caller = makeCallerAs(prisma);
    await caller.provisioning.broker.list({ orgId: ORG_ID });
    const callArg = prisma.provisionedBroker.findMany.mock.calls[0]?.[0] as
      | { where?: Record<string, unknown> }
      | undefined;
    expect(callArg?.where).not.toHaveProperty('canvasNodeId');
  });
});

describe('provisioning.resolveProjectIdFromSite', () => {
  it('resolves projectId for a valid siteGroupId', async () => {
    const prisma = makePrisma();
    const caller = makeCallerAs(prisma);
    const result = await caller.provisioning.resolveProjectIdFromSite({
      orgId: ORG_ID,
      siteGroupId: SITE_GROUP_ID,
    });
    expect(prisma.site.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: SITE_GROUP_ID } }),
    );
    expect(result).toMatchObject({ projectId: PROJECT_ID });
  });

  it('rejects with FORBIDDEN when site belongs to a different org', async () => {
    const prisma = makePrisma();
    prisma.site.findUnique.mockResolvedValueOnce({
      projectId: PROJECT_ID,
      project: { orgId: 'other-org' },
    });
    const caller = makeCallerAs(prisma);
    await expect(
      caller.provisioning.resolveProjectIdFromSite({
        orgId: ORG_ID,
        siteGroupId: SITE_GROUP_ID,
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('rejects with FORBIDDEN when site does not exist', async () => {
    const prisma = makePrisma();
    prisma.site.findUnique.mockResolvedValueOnce(null);
    const caller = makeCallerAs(prisma);
    await expect(
      caller.provisioning.resolveProjectIdFromSite({
        orgId: ORG_ID,
        siteGroupId: SITE_GROUP_ID,
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});

describe('provisioning.broker.provision', () => {
  it('resolves the module and calls provision()', async () => {
    const prisma = makePrisma();
    const caller = makeCallerAs(prisma);
    const result = await caller.provisioning.broker.provision({
      orgId: ORG_ID,
      projectId: PROJECT_ID,
      moduleId: 'mqtt/emqx',
      env: 'prod',
      subdomain: 'acme-prod',
      config: {},
    });
    expect(getModule).toHaveBeenCalledWith('mqtt/emqx');
    // Spec: "a ProvisionedBroker record is returned or referenced"
    // The endpoint wraps the result: { handles: ProvisionResult, provisionedBroker: record }
    expect(result).toMatchObject({
      handles: expect.objectContaining({ primaryPort: 1883, endpointHost: 'mqtt.example.com', recordId: BROKER_ID }),
      provisionedBroker: expect.objectContaining({ id: BROKER_ID, orgId: ORG_ID }),
    });
  });

  it('returns the ProvisionedBroker record so callers can use the ID for lifecycle operations', async () => {
    const prisma = makePrisma();
    const caller = makeCallerAs(prisma);
    const result = await caller.provisioning.broker.provision({
      orgId: ORG_ID,
      projectId: PROJECT_ID,
      moduleId: 'mqtt/emqx',
      env: 'prod',
      subdomain: 'acme-prod',
      config: {},
    });
    // Caller captures provisionedBroker.id and uses it for subsequent start/stop/deprovision
    const provisionedBrokerId = result.provisionedBroker?.id;
    expect(provisionedBrokerId).toBe(BROKER_ID);
    // Verify the ID can be passed directly to start — round-trip usable
    const startResult = await caller.provisioning.broker.start({
      orgId: ORG_ID,
      projectId: PROJECT_ID,
      provisionedBrokerId: provisionedBrokerId!,
    });
    expect(startResult).toEqual({ success: true });
  });

  it('rejects with BAD_REQUEST when configSchema validation fails', async () => {
    const prisma = makePrisma();
    const caller = makeCallerAs(prisma);
    const mod = (getModule as ReturnType<typeof vi.fn>)('mqtt/emqx');
    vi.mocked(mod.configSchema.safeParse).mockReturnValueOnce({
      success: false,
      error: { message: 'invalid throughputTier' },
    });
    await expect(
      caller.provisioning.broker.provision({
        orgId: ORG_ID,
        projectId: PROJECT_ID,
        moduleId: 'mqtt/emqx',
        env: 'prod',
        subdomain: 'acme-prod',
        config: { throughputTier: 'INVALID' },
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('rejects with NOT_FOUND for unknown moduleId', async () => {
    const prisma = makePrisma();
    const caller = makeCallerAs(prisma);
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

  it('writes an audit log on success', async () => {
    const prisma = makePrisma();
    const caller = makeCallerAs(prisma);
    await caller.provisioning.broker.provision({
      orgId: ORG_ID,
      projectId: PROJECT_ID,
      moduleId: 'mqtt/emqx',
      env: 'prod',
      subdomain: 'acme-prod',
      config: {},
    });
    // Audit write is fire-and-forget; allow it to settle
    await new Promise((r) => setTimeout(r, 10));
    expect(prisma.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: 'provisioning.broker.provision' }),
      }),
    );
  });

  it('requires OWNER or ADMIN (MEMBER role is rejected)', async () => {
    const prisma = makePrisma();
    const caller = makeCallerAs(prisma, 'MEMBER');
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

  it('persists canvasNodeId on the ProvisionedBroker record when provided', async () => {
    const prisma = makePrisma();
    const caller = makeCallerAs(prisma);
    const result = await caller.provisioning.broker.provision({
      orgId: ORG_ID,
      projectId: PROJECT_ID,
      moduleId: 'mqtt/emqx',
      env: 'prod',
      subdomain: 'acme-prod',
      config: {},
      canvasNodeId: CANVAS_NODE_ID,
    });
    // The router should call update() to persist the canvasNodeId
    expect(prisma.provisionedBroker.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: BROKER_ID },
        data: expect.objectContaining({ canvasNodeId: CANVAS_NODE_ID }),
      }),
    );
    // The returned record reflects the canvasNodeId via the subsequent findUnique
    expect(result.provisionedBroker).not.toBeNull();
  });

  it('does NOT call update() when canvasNodeId is omitted (API-only provision)', async () => {
    const prisma = makePrisma();
    const caller = makeCallerAs(prisma);
    await caller.provisioning.broker.provision({
      orgId: ORG_ID,
      projectId: PROJECT_ID,
      moduleId: 'mqtt/emqx',
      env: 'prod',
      subdomain: 'acme-prod',
      config: {},
      // canvasNodeId intentionally omitted
    });
    expect(prisma.provisionedBroker.update).not.toHaveBeenCalled();
  });

  it('includes canvasNodeId in the audit log metadata when provided', async () => {
    const prisma = makePrisma();
    const caller = makeCallerAs(prisma);
    await caller.provisioning.broker.provision({
      orgId: ORG_ID,
      projectId: PROJECT_ID,
      moduleId: 'mqtt/emqx',
      env: 'prod',
      subdomain: 'acme-prod',
      config: {},
      canvasNodeId: CANVAS_NODE_ID,
    });
    await new Promise((r) => setTimeout(r, 10));
    expect(prisma.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: 'provisioning.broker.provision',
          metadata: expect.objectContaining({ canvasNodeId: CANVAS_NODE_ID }),
        }),
      }),
    );
  });
});

describe('provisioning.broker.get', () => {
  it('returns the ProvisionedBroker record by ID', async () => {
    const prisma = makePrisma();
    const caller = makeCallerAs(prisma);
    const result = await caller.provisioning.broker.get({
      orgId: ORG_ID,
      projectId: PROJECT_ID,
      provisionedBrokerId: BROKER_ID,
    });
    expect(prisma.provisionedBroker.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: BROKER_ID } }),
    );
    expect(result).toMatchObject({ id: BROKER_ID, orgId: ORG_ID, moduleId: 'mqtt/emqx' });
  });

  it('returns endpointHost, mqttPort, and mqttsPort so callers can connect', async () => {
    const prisma = makePrisma();
    const caller = makeCallerAs(prisma);
    const result = await caller.provisioning.broker.get({
      orgId: ORG_ID,
      projectId: PROJECT_ID,
      provisionedBrokerId: BROKER_ID,
    });
    expect(result.endpointHost).toBe('mqtt.example.com');
    expect(result.mqttPort).toBe(1883);
    expect(result.mqttsPort).toBe(8883);
  });

  it('rejects with FORBIDDEN when broker belongs to a different org', async () => {
    const prisma = makePrisma();
    prisma.provisionedBroker.findUnique.mockResolvedValueOnce({
      ...BASE_BROKER_RECORD,
      orgId: 'other-org',
    });
    const caller = makeCallerAs(prisma);
    await expect(
      caller.provisioning.broker.get({
        orgId: ORG_ID,
        projectId: PROJECT_ID,
        provisionedBrokerId: BROKER_ID,
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});

describe('provisioning.broker.start', () => {
  it('calls module.start() and returns success', async () => {
    const prisma = makePrisma();
    const caller = makeCallerAs(prisma);
    const result = await caller.provisioning.broker.start({
      orgId: ORG_ID,
      projectId: PROJECT_ID,
      provisionedBrokerId: BROKER_ID,
    });
    const mod = (getModule as ReturnType<typeof vi.fn>)('mqtt/emqx');
    expect(mod.start).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: ORG_ID }),
      expect.objectContaining({ id: BROKER_ID }),
    );
    expect(result).toEqual({ success: true });
  });

  it('rejects with FORBIDDEN when broker belongs to a different org', async () => {
    const prisma = makePrisma();
    prisma.provisionedBroker.findUnique.mockResolvedValueOnce({
      ...BASE_BROKER_RECORD,
      orgId: 'other-org',
    });
    const caller = makeCallerAs(prisma);
    await expect(
      caller.provisioning.broker.start({
        orgId: ORG_ID,
        projectId: PROJECT_ID,
        provisionedBrokerId: BROKER_ID,
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});

describe('provisioning.broker.stop', () => {
  it('calls module.stop() and returns success', async () => {
    const prisma = makePrisma();
    const caller = makeCallerAs(prisma);
    const result = await caller.provisioning.broker.stop({
      orgId: ORG_ID,
      projectId: PROJECT_ID,
      provisionedBrokerId: BROKER_ID,
    });
    const mod = (getModule as ReturnType<typeof vi.fn>)('mqtt/emqx');
    expect(mod.stop).toHaveBeenCalled();
    expect(result).toEqual({ success: true });
  });
});

describe('provisioning.broker.status', () => {
  it('returns the module status result', async () => {
    const prisma = makePrisma();
    const caller = makeCallerAs(prisma);
    const result = await caller.provisioning.broker.status({
      orgId: ORG_ID,
      projectId: PROJECT_ID,
      provisionedBrokerId: BROKER_ID,
    });
    expect(result).toMatchObject({ state: 'running' });
  });
});

describe('provisioning.broker.healthCheck', () => {
  it('returns the module health result', async () => {
    const prisma = makePrisma();
    const caller = makeCallerAs(prisma);
    const result = await caller.provisioning.broker.healthCheck({
      orgId: ORG_ID,
      projectId: PROJECT_ID,
      provisionedBrokerId: BROKER_ID,
    });
    expect(result).toMatchObject({ healthy: true });
  });
});

describe('provisioning.broker.update', () => {
  it('validates config schema before calling module.update()', async () => {
    const prisma = makePrisma();
    const caller = makeCallerAs(prisma);
    const mod = (getModule as ReturnType<typeof vi.fn>)('mqtt/emqx');
    vi.mocked(mod.configSchema.safeParse).mockReturnValueOnce({
      success: false,
      error: { message: 'invalid' },
    });
    await expect(
      caller.provisioning.broker.update({
        orgId: ORG_ID,
        projectId: PROJECT_ID,
        provisionedBrokerId: BROKER_ID,
        config: { bad: true },
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('calls module.update() on valid config and returns result', async () => {
    const prisma = makePrisma();
    const caller = makeCallerAs(prisma);
    const result = await caller.provisioning.broker.update({
      orgId: ORG_ID,
      projectId: PROJECT_ID,
      provisionedBrokerId: BROKER_ID,
      config: { imageTag: '5.10' },
    });
    const mod = (getModule as ReturnType<typeof vi.fn>)('mqtt/emqx');
    expect(mod.update).toHaveBeenCalled();
    expect(result).toMatchObject({ ecsServiceName: 'emqx-svc' });
  });
});

describe('provisioning.broker.deprovision', () => {
  it('calls module.deprovision() and returns success', async () => {
    const prisma = makePrisma();
    const caller = makeCallerAs(prisma);
    const result = await caller.provisioning.broker.deprovision({
      orgId: ORG_ID,
      projectId: PROJECT_ID,
      provisionedBrokerId: BROKER_ID,
    });
    const mod = (getModule as ReturnType<typeof vi.fn>)('mqtt/emqx');
    expect(mod.deprovision).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: ORG_ID }),
      expect.objectContaining({ id: BROKER_ID }),
    );
    expect(result).toEqual({ success: true });
  });

  it('writes an audit log on success', async () => {
    const prisma = makePrisma();
    const caller = makeCallerAs(prisma);
    await caller.provisioning.broker.deprovision({
      orgId: ORG_ID,
      projectId: PROJECT_ID,
      provisionedBrokerId: BROKER_ID,
    });
    await new Promise((r) => setTimeout(r, 10));
    expect(prisma.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: 'provisioning.broker.deprovision' }),
      }),
    );
  });

  it('rejects with FORBIDDEN for non-owner/admin', async () => {
    const prisma = makePrisma();
    const caller = makeCallerAs(prisma, 'MEMBER');
    await expect(
      caller.provisioning.broker.deprovision({
        orgId: ORG_ID,
        projectId: PROJECT_ID,
        provisionedBrokerId: BROKER_ID,
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});

// ---------------------------------------------------------------------------
// Full broker lifecycle round-trip
// ---------------------------------------------------------------------------

describe('full broker lifecycle round-trip', () => {
  it('provision → get → start → stop → status → healthCheck → deprovision all use the same recordId', async () => {
    const prisma = makePrisma();
    const caller = makeCallerAs(prisma);
    const mod = (getModule as ReturnType<typeof vi.fn>)('mqtt/emqx');

    // Step 1: Provision — captures recordId
    const provisionResult = await caller.provisioning.broker.provision({
      orgId: ORG_ID,
      projectId: PROJECT_ID,
      moduleId: 'mqtt/emqx',
      env: 'prod',
      subdomain: 'acme-prod',
      config: {},
    });
    const recordId = provisionResult.provisionedBroker?.id;
    expect(recordId).toBe(BROKER_ID);

    // Step 2: Get — inspect record by returned ID
    const getResult = await caller.provisioning.broker.get({
      orgId: ORG_ID,
      projectId: PROJECT_ID,
      provisionedBrokerId: recordId!,
    });
    expect(getResult.id).toBe(BROKER_ID);
    expect(getResult.endpointHost).toBe('mqtt.example.com');

    // Step 3: Start
    const startResult = await caller.provisioning.broker.start({
      orgId: ORG_ID,
      projectId: PROJECT_ID,
      provisionedBrokerId: recordId!,
    });
    expect(startResult.success).toBe(true);
    expect(mod.start).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: ORG_ID }),
      expect.objectContaining({ id: recordId }),
    );

    // Step 4: HealthCheck after start
    const healthResult = await caller.provisioning.broker.healthCheck({
      orgId: ORG_ID,
      projectId: PROJECT_ID,
      provisionedBrokerId: recordId!,
    });
    expect(healthResult.healthy).toBe(true);
    expect(mod.healthCheck).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: ORG_ID }),
      expect.objectContaining({ id: recordId }),
    );

    // Step 5: Status
    const statusResult = await caller.provisioning.broker.status({
      orgId: ORG_ID,
      projectId: PROJECT_ID,
      provisionedBrokerId: recordId!,
    });
    expect(statusResult.state).toBe('running');

    // Step 6: Stop
    const stopResult = await caller.provisioning.broker.stop({
      orgId: ORG_ID,
      projectId: PROJECT_ID,
      provisionedBrokerId: recordId!,
    });
    expect(stopResult.success).toBe(true);
    expect(mod.stop).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: ORG_ID }),
      expect.objectContaining({ id: recordId }),
    );

    // Step 7: Deprovision
    const deprovisionResult = await caller.provisioning.broker.deprovision({
      orgId: ORG_ID,
      projectId: PROJECT_ID,
      provisionedBrokerId: recordId!,
    });
    expect(deprovisionResult.success).toBe(true);
    expect(mod.deprovision).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: ORG_ID }),
      expect.objectContaining({ id: recordId }),
    );
  });

  it('update() operates on the same broker record (ID is stable across update)', async () => {
    const prisma = makePrisma();
    const caller = makeCallerAs(prisma);
    const mod = (getModule as ReturnType<typeof vi.fn>)('mqtt/emqx');

    // update() should call module.update with the same broker ref
    const updateResult = await caller.provisioning.broker.update({
      orgId: ORG_ID,
      projectId: PROJECT_ID,
      provisionedBrokerId: BROKER_ID,
      config: { imageTag: '5.11', tlsEnabled: true },
    });

    // Verify the module was called with the correct ref ID
    expect(mod.update).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: ORG_ID }),
      expect.objectContaining({ id: BROKER_ID }), // same ID — record is stable
      expect.anything(),
    );
    // Return value is the updated ProvisionResult (not a new broker ID)
    expect(updateResult).toMatchObject({ ecsServiceName: 'emqx-svc' });
  });

  it('healthCheck can be called immediately after provision (before explicit start)', async () => {
    const prisma = makePrisma();
    const caller = makeCallerAs(prisma);

    // Simulate calling healthCheck with the recordId from provision, without calling start first
    const healthResult = await caller.provisioning.broker.healthCheck({
      orgId: ORG_ID,
      projectId: PROJECT_ID,
      provisionedBrokerId: BROKER_ID,
    });
    expect(healthResult.healthy).toBe(true);
    // Latency should be reported
    expect(typeof healthResult.latencyMs).toBe('number');
  });
});

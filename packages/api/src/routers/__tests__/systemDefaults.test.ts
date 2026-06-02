import { beforeEach, describe, expect, it, vi } from 'vitest';
import { appRouter } from '../../root';
import { BrokerKind, IngestDirection, RetentionPeriod, ThroughputTier } from '@controlai-web/shared-types';

vi.mock('../../lib/daemon-client', () => ({ callDaemon: vi.fn() }));
vi.mock('../../lib/crypto', () => ({ encryptToken: vi.fn((v: string) => `enc:${v}`), decryptToken: vi.fn((v: string) => `dec:${v}`) }));
vi.mock('../../lib/resolve-instance-for-org', () => ({ resolveInstanceForOrg: vi.fn() }));

import { callDaemon } from '../../lib/daemon-client';
import { resolveInstanceForOrg } from '../../lib/resolve-instance-for-org';

function makeCaller(prisma: any) {
  const now = new Date();
  return appRouter.createCaller({
    prisma,
    session: {
      session: { id: 's1', createdAt: now, updatedAt: now, userId: 'u1', expiresAt: now, token: 't1' },
      user: { id: 'u1', createdAt: now, updatedAt: now, email: 'u1@example.com', emailVerified: true, name: 'u1' },
    },
    userId: 'u1',
    req: new Request('http://localhost'),
  } as any);
}

describe('systemDefaults router', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(resolveInstanceForOrg).mockResolvedValue({ id: 'i1' } as any);
  });

  it('get returns fallback when no root exists', async () => {
    const prisma = { broker: { findFirst: vi.fn().mockResolvedValue(null) } };
    const caller = makeCaller(prisma);
    await expect(caller.systemDefaults.get()).resolves.toMatchObject({
      brokerKind: 'MOSQUITTO',
      ingestDirection: 'BI',
      throughputTier: 'MID',
      retentionPeriod: 'D1',
      name: 'System Root Broker',
      mqttCert: null,
    });
  });

  it('get returns existing root row details', async () => {
    const prisma = {
      $queryRaw: vi.fn().mockResolvedValue([]),
      broker: {
        findFirst: vi.fn().mockResolvedValue({ id: 'root1' }),
        findUnique: vi.fn().mockResolvedValue({
          brokerKind: 'MOSQUITTO',
          ingestDirection: 'BI',
          throughputTier: 'MID',
          retentionPeriod: 'D1',
          name: 'Root',
          mqttCert: 'cert',
          mqttKey: 'key',
          tlsServername: 'srv',
          controlaiTenantId: 'tenant',
          controlaiSiteId: 'site',
        }),
      },
    };
    const caller = makeCaller(prisma);
    await expect(caller.systemDefaults.get()).resolves.toMatchObject({ name: 'Root', mqttCert: 'cert' });
  });

  it('update rejects non-admin org', async () => {
    const prisma = {
      organization: { findFirst: vi.fn().mockResolvedValue({ id: 'o1', isSystemAdmin: false }) },
    };
    const caller = makeCaller(prisma);
    await expect(
      caller.systemDefaults.update({
        brokerKind: BrokerKind.MOSQUITTO,
        ingestDirection: IngestDirection.BI,
        throughputTier: ThroughputTier.MID,
        retentionPeriod: RetentionPeriod.ONE_DAY,
        name: 'X',
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN', message: '이 기능은 관리자 조직만 접근할 수 있습니다.' });
  });

  it('update succeeds for admin and does not mutate identity fields', async () => {
    const prisma = {
      organization: { findFirst: vi.fn().mockResolvedValue({ id: 'o1', isSystemAdmin: true }) },
      broker: {
        findFirst: vi.fn().mockResolvedValue({ id: 'root1' }),
        update: vi.fn().mockResolvedValue({ id: 'root1' }),
      },
    };
    const caller = makeCaller(prisma);
    await caller.systemDefaults.update({
      brokerKind: BrokerKind.MOSQUITTO,
      ingestDirection: IngestDirection.BI,
      throughputTier: ThroughputTier.MID,
      retentionPeriod: RetentionPeriod.ONE_DAY,
      name: 'Updated',
    });
    expect(prisma.broker.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          brokerKind: BrokerKind.MOSQUITTO,
          ingestDirection: IngestDirection.BI,
          throughputTier: ThroughputTier.MID,
          retentionPeriod: RetentionPeriod.ONE_DAY,
          name: 'Updated',
        },
      }),
    );
  });

  it('bootstrap is idempotent', async () => {
    const prisma = {
      organization: { findFirst: vi.fn().mockResolvedValue({ id: 'o1', isSystemAdmin: true }) },
      broker: { findFirst: vi.fn().mockResolvedValue({ id: 'root1' }) },
    };
    const caller = makeCaller(prisma);
    await expect(caller.systemDefaults.bootstrap()).resolves.toEqual({ brokerId: 'root1', bootstrapped: false });
    await expect(caller.systemDefaults.bootstrap()).resolves.toEqual({ brokerId: 'root1', bootstrapped: false });
  });

  it('getBoardProvisioningTemplate rejects non-admin org', async () => {
    const prisma = { organization: { findFirst: vi.fn().mockResolvedValue({ id: 'o1', isSystemAdmin: false }) } };
    const caller = makeCaller(prisma);
    await expect(caller.systemDefaults.getBoardProvisioningTemplate()).rejects.toMatchObject({
      code: 'FORBIDDEN',
      message: '이 기능은 관리자 조직만 접근할 수 있습니다.',
    });
  });

  it('getBoardProvisioningTemplate returns not-ready when bridge cert missing', async () => {
    const prisma = {
      organization: { findFirst: vi.fn().mockResolvedValue({ id: 'o1', isSystemAdmin: true }) },
      broker: {
        findFirst: vi.fn().mockResolvedValue({
          id: 'root1', tlsServername: 'x', controlaiTenantId: 't', controlaiSiteId: 's', mqttCert: null, mqttKey: null,
        }),
      },
    };
    const caller = makeCaller(prisma);
    await expect(caller.systemDefaults.getBoardProvisioningTemplate()).resolves.toEqual({ ready: false, reason: 'Bridge cert not yet minted' });
  });

  it('getBoardProvisioningTemplate returns ready bundle', async () => {
    vi.mocked(callDaemon).mockResolvedValue({ ca_pem: 'ca' } as any);
    const prisma = {
      organization: { findFirst: vi.fn().mockResolvedValue({ id: 'o1', isSystemAdmin: true }) },
      broker: {
        findFirst: vi.fn().mockResolvedValue({
          id: 'root1', tlsServername: 'srv.example', controlaiTenantId: 'tenant-1', controlaiSiteId: 'site-1', mqttCert: 'cert', mqttKey: 'key',
        }),
      },
    };
    const caller = makeCaller(prisma);
    const out = await caller.systemDefaults.getBoardProvisioningTemplate();
    expect(out).toMatchObject({ ready: true, endpointURL: 'mqtts://srv.example:8883', groupId: 'tenant-1', caPem: 'ca' });
    expect((out as any).fingerprint).toHaveLength(8);
  });

  it('rotateBoardCert updates broker and writes audit log', async () => {
    vi.mocked(callDaemon)
      .mockResolvedValueOnce({ cert_pem: 'new-cert', key_pem: 'new-key' } as any)
      .mockResolvedValueOnce({ ca_pem: 'new-ca' } as any);
    const prisma = {
      organization: { findFirst: vi.fn().mockResolvedValue({ id: 'o1', isSystemAdmin: true }) },
      broker: {
        findFirst: vi
          .fn()
          .mockResolvedValueOnce({ id: 'root1', controlaiTenantId: 'tenant-1', controlaiSiteId: 'site-1' })
          .mockResolvedValueOnce({
            id: 'root1', tlsServername: 'srv.example', controlaiTenantId: 'tenant-1', controlaiSiteId: 'site-1', mqttCert: 'new-cert', mqttKey: 'new-key',
          }),
        update: vi.fn().mockResolvedValue({ id: 'root1' }),
      },
      auditLog: { create: vi.fn().mockResolvedValue({ id: 'a1' }) },
    };
    const caller = makeCaller(prisma);
    const out = await caller.systemDefaults.rotateBoardCert();
    expect(prisma.broker.update).toHaveBeenCalled();
    expect(prisma.auditLog.create).toHaveBeenCalledWith({ data: { orgId: 'o1', userId: 'u1', action: 'admin.systemDefaults.rotateBoardCert' } });
    expect(out).toMatchObject({ ready: true, endpointURL: 'mqtts://srv.example:8883' });
  });
});

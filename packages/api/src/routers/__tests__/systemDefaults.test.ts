import { beforeEach, describe, expect, it, vi } from 'vitest';
import { appRouter } from '../../root';
import { BrokerKind, IngestDirection, RetentionPeriod, ThroughputTier } from '@controlai-web/shared-types';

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
  beforeEach(() => vi.clearAllMocks());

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
});

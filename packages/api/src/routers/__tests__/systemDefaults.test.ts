import { beforeEach, describe, expect, it, vi } from 'vitest';
import { appRouter } from '../../root';
import { BrokerKind, IngestDirection, RetentionPeriod, ThroughputTier } from '@controlai-web/shared-types';

// Use importActual so DaemonError stays as the real class (required by
// fetchDaemonSiteStatus which is called inside rotateBoardCert).
vi.mock('../../lib/daemon-client', async () => {
  const actual = await vi.importActual<typeof import('../../lib/daemon-client')>('../../lib/daemon-client');
  return { ...actual, callDaemon: vi.fn() };
});
vi.mock('../../lib/crypto', () => ({ encryptToken: vi.fn((v: string) => `enc:${v}`), decryptToken: vi.fn((v: string) => `dec:${v}`) }));
vi.mock('../../lib/resolve-instance-for-org', () => ({ resolveInstanceForOrg: vi.fn() }));

import { callDaemon } from '../../lib/daemon-client';
import { resolveInstanceForOrg } from '../../lib/resolve-instance-for-org';

/** Sites array representing an active daemon site for tenant-1/site-1. */
const ACTIVE_SITES_RESPONSE = [{ id: 'site-1', status: 'active' }];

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

  it('rotateBoardCert writes cert + key + CA atomically and audits', async () => {
    // Reset the queue so any unconsumed mocks from prior tests don't interfere.
    vi.mocked(callDaemon).mockReset();
    // Call order: 1) fetchDaemonSiteStatus, 2) mint, 3) fetchOrMintCa (safety,
    // may be skipped if board-cert-cache is warm from setCachedCa).
    vi.mocked(callDaemon)
      .mockResolvedValueOnce(ACTIVE_SITES_RESPONSE as never)
      .mockResolvedValueOnce({ cert_pem: 'new-cert', key_pem: 'new-key', ca_pem: 'new-ca' } as never)
      .mockResolvedValueOnce({ ca_pem: 'new-ca' } as never); // safety for cold cache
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

    // Broker must be updated atomically with cert + key + CA in one call.
    expect(prisma.broker.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          mqttCert: 'enc:new-cert',
          mqttKey: 'enc:new-key',
          mqttCa: 'enc:new-ca',
        }),
      }),
    );
    expect(prisma.auditLog.create).toHaveBeenCalledWith({
      data: { orgId: 'o1', userId: 'u1', action: 'admin.systemDefaults.rotateBoardCert' },
    });
    expect(out).toMatchObject({ ready: true, endpointURL: 'mqtts://srv.example:8883' });
  });

  it('rotateBoardCert throws PRECONDITION_FAILED when daemon site is orphaned and does not write to broker', async () => {
    vi.mocked(callDaemon).mockReset();
    // fetchDaemonSiteStatus returns orphaned — mint should never be called.
    vi.mocked(callDaemon).mockResolvedValueOnce([{ id: 'site-1', status: 'orphaned' }] as never);
    const brokerUpdate = vi.fn();
    const prisma = {
      organization: { findFirst: vi.fn().mockResolvedValue({ id: 'o1', isSystemAdmin: true }) },
      broker: {
        findFirst: vi.fn().mockResolvedValueOnce({ id: 'root1', controlaiTenantId: 'tenant-1', controlaiSiteId: 'site-1' }),
        update: brokerUpdate,
      },
    };
    const caller = makeCaller(prisma);

    await expect(caller.systemDefaults.rotateBoardCert()).rejects.toMatchObject({
      code: 'PRECONDITION_FAILED',
    });
    // The mint callDaemon must NOT have been called (only 1 call: site status).
    expect(vi.mocked(callDaemon)).toHaveBeenCalledTimes(1);
    // Broker must not be written.
    expect(brokerUpdate).not.toHaveBeenCalled();
  });

  it('rotateBoardCert throws INTERNAL_SERVER_ERROR when mint omits ca_pem and does not write partial identity', async () => {
    vi.mocked(callDaemon).mockReset();
    vi.mocked(callDaemon)
      .mockResolvedValueOnce(ACTIVE_SITES_RESPONSE as never) // fetchDaemonSiteStatus
      .mockResolvedValueOnce({ cert_pem: 'cert', key_pem: 'key' } as never); // mint — no ca_pem
    const brokerUpdate = vi.fn();
    const prisma = {
      organization: { findFirst: vi.fn().mockResolvedValue({ id: 'o1', isSystemAdmin: true }) },
      broker: {
        findFirst: vi.fn().mockResolvedValueOnce({ id: 'root1', controlaiTenantId: 'tenant-1', controlaiSiteId: 'site-1' }),
        update: brokerUpdate,
      },
    };
    const caller = makeCaller(prisma);

    await expect(caller.systemDefaults.rotateBoardCert()).rejects.toMatchObject({
      code: 'INTERNAL_SERVER_ERROR',
      message: expect.stringContaining('ca_pem'),
    });
    // broker.update must NOT have been called — no partial identity written.
    expect(brokerUpdate).not.toHaveBeenCalled();
  });
});

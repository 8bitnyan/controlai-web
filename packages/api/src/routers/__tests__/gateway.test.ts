import { describe, expect, it, vi } from 'vitest';
import { gatewayRouter } from '../gateway';
import { callDaemon } from '../../lib/daemon-client';
import { resolveInstanceForOrg } from '../../lib/resolve-instance-for-org';

vi.mock('../../lib/daemon-client', async () => {
  const actual = await vi.importActual<typeof import('../../lib/daemon-client')>('../../lib/daemon-client');
  return { ...actual, callDaemon: vi.fn() };
});

vi.mock('../../lib/resolve-instance-for-org', () => ({
  resolveInstanceForOrg: vi.fn(),
}));

describe('gateway resolver swap', () => {
  it('detectBrokerEndpoint throws PRECONDITION_FAILED when no resolved instance', async () => {
    vi.mocked(resolveInstanceForOrg).mockResolvedValueOnce(null as never);
    const caller = gatewayRouter.createCaller({
      prisma: {
        organizationMember: { findUnique: vi.fn().mockResolvedValue({ userId: 'user1', orgId: 'org1' }) },
        broker: {
          findFirst: vi.fn().mockResolvedValue({ controlaiTenantId: 't1', controlaiSiteId: 's1' }),
        },
      },
      orgId: 'org1',
      userId: 'user1',
      session: { user: { id: 'user1' } },
    } as never);

    await expect(caller.detectBrokerEndpoint({ orgId: 'ckaaaaaaaaaaaaaaaaaaaaaaa', siteGroupId: 'ckbbbbbbbbbbbbbbbbbbbbbbb' })).rejects.toMatchObject({
      code: 'PRECONDITION_FAILED',
    });
  });

  it('detectBrokerEndpoint uses resolved admin instance', async () => {
    vi.mocked(resolveInstanceForOrg).mockResolvedValue({ baseURL: 'https://admin.example.com', bearerTokenEnc: 'enc' } as never);
    vi.mocked(callDaemon).mockResolvedValueOnce({ domain: 'daemon.local' } as never);
    const caller = gatewayRouter.createCaller({
      prisma: {
        organizationMember: { findUnique: vi.fn().mockResolvedValue({ userId: 'user1', orgId: 'org1' }) },
        broker: {
          findFirst: vi.fn().mockResolvedValue({ controlaiTenantId: 't1', controlaiSiteId: 's1' }),
        },
      },
      orgId: 'org1',
      userId: 'user1',
      session: { user: { id: 'user1' } },
    } as never);

    const out = await caller.detectBrokerEndpoint({ orgId: 'ckaaaaaaaaaaaaaaaaaaaaaaa', siteGroupId: 'ckbbbbbbbbbbbbbbbbbbbbbbb' });
    expect(out.brokerHost).toBe('admin.example.com');
  });
});

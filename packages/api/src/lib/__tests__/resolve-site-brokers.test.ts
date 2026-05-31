import { describe, expect, it, vi } from 'vitest';
import { resolveSiteBrokers } from '../resolve-site-brokers';
import * as resolveChainModule from '../resolve-broker-chain';

describe('resolveSiteBrokers', () => {
  it('returns resolved brokers when site has own brokers', async () => {
    vi.spyOn(resolveChainModule, 'resolveBrokerChainCached').mockResolvedValue({ id: 'b1' } as any);
    const prisma = {
      broker: { findMany: vi.fn().mockResolvedValue([{ id: 'b1' }]) },
      site: { findUnique: vi.fn() },
    } as any;
    const out = await resolveSiteBrokers('s1', prisma);
    expect(out).toHaveLength(1);
    expect(prisma.site.findUnique).not.toHaveBeenCalled();
  });

  it('walks up to parent site when current has no brokers', async () => {
    vi.spyOn(resolveChainModule, 'resolveBrokerChainCached').mockResolvedValue({ id: 'parent-b' } as any);
    const prisma = {
      broker: {
        findMany: vi
          .fn()
          .mockResolvedValueOnce([])
          .mockResolvedValueOnce([{ id: 'parent-b' }]),
      },
      site: {
        findUnique: vi.fn().mockResolvedValue({ parentSiteId: 'parent-site' }),
      },
    } as any;
    const out = await resolveSiteBrokers('child-site', prisma);
    expect(out[0]?.id).toBe('parent-b');
  });

  it('returns empty when chain has no brokers', async () => {
    const prisma = {
      broker: { findMany: vi.fn().mockResolvedValue([]) },
      site: { findUnique: vi.fn().mockResolvedValue({ parentSiteId: null }) },
    } as any;
    await expect(resolveSiteBrokers('site-empty', prisma)).resolves.toEqual([]);
  });
});

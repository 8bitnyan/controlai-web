import type { PrismaClient } from '@controlai-web/db';
import type { ResolvedBroker } from '@controlai-web/shared-types';
import { resolveBrokerChainCached } from './resolve-broker-chain';

export async function resolveSiteBrokers(
  siteId: string,
  prisma: PrismaClient,
  depth = 0,
): Promise<ResolvedBroker[]> {
  if (depth > 5) return [];

  const brokers = await prisma.broker.findMany({ where: { siteId } });
  if (brokers.length > 0) {
    const resolved = await Promise.all(brokers.map((broker) => resolveBrokerChainCached(broker.id, prisma)));
    return resolved.filter((row: ResolvedBroker | null): row is ResolvedBroker => row !== null);
  }

  const site = await prisma.site.findUnique({ where: { id: siteId }, select: { parentSiteId: true } });
  if (!site?.parentSiteId) return [];

  return resolveSiteBrokers(site.parentSiteId, prisma, depth + 1);
}

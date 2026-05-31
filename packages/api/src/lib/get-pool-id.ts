import type { PrismaClient } from '@controlai-web/db';
import { resolveBrokerChain } from './resolve-broker-chain';

export type PrismaLike = Pick<PrismaClient, '$queryRaw'>;

export async function getPoolId(brokerId: string, prisma: PrismaLike): Promise<string | null> {
  const result = await resolveBrokerChain(brokerId, prisma as PrismaClient);
  return result?.identitySourceBrokerId ?? null;
}

import type { PrismaClient } from '@controlai-web/db';

export type PrismaLike = Pick<PrismaClient, 'broker'>;

export async function descendantsOfPool(poolId: string, prisma: PrismaLike): Promise<string[]> {
  const visited = new Set<string>([poolId]);
  const ordered = [poolId];
  let currentLevel = [poolId];

  while (currentLevel.length > 0) {
    const children = await prisma.broker.findMany({
      where: { parentBrokerId: { in: currentLevel } },
      select: { id: true },
    });

    const nextLevel: string[] = [];
    for (const child of children) {
      if (visited.has(child.id)) continue;
      visited.add(child.id);
      ordered.push(child.id);
      nextLevel.push(child.id);
    }

    currentLevel = nextLevel;
  }

  return ordered;
}

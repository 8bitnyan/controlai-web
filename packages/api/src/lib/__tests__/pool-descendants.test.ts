import { describe, expect, it, vi } from 'vitest';
import { descendantsOfPool } from '../pool-descendants';

function makePrisma(levels: Array<Array<{ id: string }>>) {
  const findMany = vi.fn();
  for (const level of levels) findMany.mockResolvedValueOnce(level);
  findMany.mockResolvedValue([]);
  return { broker: { findMany } };
}

describe('descendantsOfPool', () => {
  it('returns only pool id when no children', async () => {
    const prisma = makePrisma([[]]);
    await expect(descendantsOfPool('root', prisma as never)).resolves.toEqual(['root']);
  });

  it('returns root with two leaves', async () => {
    const prisma = makePrisma([[{ id: 'leaf1' }, { id: 'leaf2' }], []]);
    const ids = await descendantsOfPool('root', prisma as never);
    expect(new Set(ids)).toEqual(new Set(['root', 'leaf1', 'leaf2']));
  });

  it('returns deep tree ids (set equality)', async () => {
    const prisma = makePrisma([[{ id: 'a' }, { id: 'b' }], [{ id: 'c' }], []]);
    const ids = await descendantsOfPool('root', prisma as never);
    expect(new Set(ids)).toEqual(new Set(['root', 'a', 'b', 'c']));
  });
});

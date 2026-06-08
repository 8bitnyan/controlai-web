import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bootstrapSystemRootBroker } from '../bootstrap-system-root-broker';

function makePrisma() {
  const tx = {
    broker: { findFirst: vi.fn(), create: vi.fn() },
    project: { findFirst: vi.fn(), create: vi.fn() },
    controlaiInstance: { findFirst: vi.fn() },
    site: { findFirst: vi.fn(), create: vi.fn() },
    gateway: { updateMany: vi.fn().mockResolvedValue({ count: 0 }) },
  };
  const prisma = {
    broker: { findFirst: vi.fn() },
    $transaction: vi.fn(async (fn: (txn: typeof tx) => Promise<unknown>) => fn(tx)),
  };
  return { prisma, tx };
}

describe('bootstrapSystemRootBroker', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('is idempotent when root already exists', async () => {
    const { prisma, tx } = makePrisma();
    prisma.broker.findFirst.mockResolvedValue({ id: 'root-existing' });

    const result = await bootstrapSystemRootBroker(prisma as unknown as Parameters<typeof bootstrapSystemRootBroker>[0], 'org1');

    expect(result).toEqual({ brokerId: 'root-existing', bootstrapped: false });
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(tx.broker.create).not.toHaveBeenCalled();
  });

  it('returns null and warns when no ControlaiInstance exists', async () => {
    const { prisma, tx } = makePrisma();
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    prisma.broker.findFirst.mockResolvedValue(null);
    tx.broker.findFirst.mockResolvedValue(null);
    tx.project.findFirst.mockResolvedValue(null);
    tx.controlaiInstance.findFirst.mockResolvedValue(null);

    const result = await bootstrapSystemRootBroker(prisma as unknown as Parameters<typeof bootstrapSystemRootBroker>[0], 'org1');

    expect(result).toEqual({ brokerId: null, bootstrapped: false });
    expect(warnSpy).toHaveBeenCalledOnce();
    expect(tx.project.create).not.toHaveBeenCalled();
    expect(tx.site.create).not.toHaveBeenCalled();
    expect(tx.broker.create).not.toHaveBeenCalled();
  });

  it('creates placeholder project/site and system root broker on happy path', async () => {
    const { prisma, tx } = makePrisma();

    prisma.broker.findFirst.mockResolvedValue(null);
    tx.broker.findFirst.mockResolvedValue(null);
    tx.project.findFirst.mockResolvedValue(null);
    tx.controlaiInstance.findFirst.mockResolvedValue({ id: 'inst1' });
    tx.project.create.mockResolvedValue({ id: 'proj1', instanceId: 'inst1' });
    tx.site.findFirst.mockResolvedValue(null);
    tx.site.create.mockResolvedValue({ id: 'site1' });
    tx.broker.create.mockResolvedValue({ id: 'broker1' });

    const result = await bootstrapSystemRootBroker(prisma as unknown as Parameters<typeof bootstrapSystemRootBroker>[0], 'org1');

    expect(result).toEqual({ brokerId: 'broker1', bootstrapped: true });
    expect(tx.project.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          orgId: 'org1',
          instanceId: 'inst1',
          name: 'System Defaults',
        }),
      }),
    );
    expect(tx.site.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          projectId: 'proj1',
          name: 'System Defaults',
        }),
      }),
    );
    expect(tx.broker.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          siteId: 'site1',
          name: 'System Root Broker',
          isSystemRoot: true,
          isDefault: false,
          parentBrokerId: null,
          brokerKind: 'MOSQUITTO',
          ingestDirection: 'BI',
          throughputTier: 'MID',
          retentionPeriod: 'D1',
        }),
      }),
    );
  });
});

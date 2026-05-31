import { describe, expect, it, vi } from 'vitest';
import { getPoolId } from '../get-pool-id';

type BrokerChainRow = {
  id: string;
  siteId: string;
  parentBrokerId: string | null;
  name: string;
  brokerKind: string | null;
  ingestDirection: string | null;
  throughputTier: string | null;
  retentionPeriod: string | null;
  controlaiTenantId: string | null;
  controlaiSiteId: string | null;
  mqttCert: string | null;
  mqttKey: string | null;
  tlsServername: string | null;
  isDefault: boolean;
  isSystemRoot: boolean;
  canvasNodeId: string | null;
  baseURL: string | null;
  depth: number;
};

function row(partial: Partial<BrokerChainRow>): BrokerChainRow {
  return {
    id: 'leaf',
    siteId: 'site',
    parentBrokerId: null,
    name: 'broker',
    brokerKind: 'MOSQUITTO',
    ingestDirection: 'BI',
    throughputTier: 'MID',
    retentionPeriod: 'D1',
    controlaiTenantId: null,
    controlaiSiteId: null,
    mqttCert: null,
    mqttKey: null,
    tlsServername: null,
    isDefault: false,
    isSystemRoot: false,
    canvasNodeId: null,
    baseURL: 'https://example.com',
    depth: 0,
    ...partial,
  };
}

function makePrisma(chain: BrokerChainRow[]) {
  return { $queryRaw: vi.fn().mockResolvedValue(chain) };
}

describe('getPoolId', () => {
  it('returns root id for leaf with parent chain', async () => {
    const prisma = makePrisma([
      row({ id: 'leaf', depth: 0, parentBrokerId: 'root' }),
      row({ id: 'root', depth: 1, mqttCert: 'cert', mqttKey: 'key', tlsServername: 'tls', controlaiTenantId: 't', controlaiSiteId: 's' }),
    ]);
    await expect(getPoolId('leaf', prisma as never)).resolves.toBe('root');
  });

  it('returns own id for root broker', async () => {
    const prisma = makePrisma([row({ id: 'root', mqttCert: 'cert', mqttKey: 'key', tlsServername: 'tls', controlaiTenantId: 't', controlaiSiteId: 's' })]);
    await expect(getPoolId('root', prisma as never)).resolves.toBe('root');
  });

  it('returns own id for system-root fallback', async () => {
    const prisma = makePrisma([row({ id: 'sys-root', isSystemRoot: true })]);
    await expect(getPoolId('sys-root', prisma as never)).resolves.toBe('sys-root');
  });

  it('returns null for missing broker id', async () => {
    const prisma = makePrisma([]);
    await expect(getPoolId('missing', prisma as never)).resolves.toBeNull();
  });
});

import { describe, expect, it, vi } from 'vitest';
import { resolveBrokerChain } from '../resolve-broker-chain';

function makePrisma(rows: unknown[]) {
  return {
    $queryRaw: vi.fn().mockResolvedValue(rows),
  } as any;
}

describe('resolveBrokerChain', () => {
  it('resolves a root-only broker', async () => {
    const prisma = makePrisma([
      {
        id: 'b1', siteId: 's1', parentBrokerId: null, name: 'root', brokerKind: 'MOSQUITTO', ingestDirection: 'BI', throughputTier: 'MID', retentionPeriod: '1d',
        controlaiTenantId: 't1', controlaiSiteId: 'cs1', mqttCert: 'cert', mqttKey: 'key', tlsServername: 'srv', isDefault: true, isSystemRoot: true, baseURL: 'https://daemon.example.com', depth: 0,
      },
    ]);
    const out = await resolveBrokerChain('b1', prisma);
    expect(out?.id).toBe('b1');
    expect(out?.endpoint).toBe('mqtts://daemon.example.com:8883');
    expect(out?.mqttCert).toBe('cert');
  });

  it('resolves leaf identity from parent root', async () => {
    const prisma = makePrisma([
      {
        id: 'leaf', siteId: 's2', parentBrokerId: 'root', name: 'leaf', brokerKind: 'EMQX', ingestDirection: 'UNI', throughputTier: 'LOW', retentionPeriod: '1h',
        controlaiTenantId: null, controlaiSiteId: null, mqttCert: null, mqttKey: null, tlsServername: null, isDefault: true, isSystemRoot: false, baseURL: null, depth: 0,
      },
      {
        id: 'root', siteId: 's1', parentBrokerId: null, name: 'root', brokerKind: 'MOSQUITTO', ingestDirection: 'BI', throughputTier: 'HIGH', retentionPeriod: '7d',
        controlaiTenantId: 'tenant', controlaiSiteId: 'site', mqttCert: 'cert', mqttKey: 'key', tlsServername: 'srv', isDefault: false, isSystemRoot: true, baseURL: 'https://controlai.io/', depth: 1,
      },
    ]);
    const out = await resolveBrokerChain('leaf', prisma);
    expect(out?.id).toBe('leaf');
    expect(out?.brokerKind).toBe('EMQX');
    expect(out?.mqttKey).toBe('key');
    expect(out?.endpoint).toBe('mqtts://controlai.io:8883');
  });

  it('returns broker shape with null identity when chain is unprovisioned', async () => {
    const prisma = makePrisma([
      {
        id: 'x', siteId: 's1', parentBrokerId: 'x', name: 'loop', brokerKind: 'MOSQUITTO', ingestDirection: 'BI', throughputTier: 'MID', retentionPeriod: '1d',
        controlaiTenantId: null, controlaiSiteId: null, mqttCert: null, mqttKey: null, tlsServername: null, isDefault: false, isSystemRoot: false, baseURL: null, depth: 0,
      },
    ]);
    const out = await resolveBrokerChain('x', prisma);
    expect(out).not.toBeNull();
    expect(out?.endpoint).toBeNull();
    expect(out?.mqttCert).toBeNull();
    expect(out?.hasMqttCert).toBe(false);
  });

  it('returns null when broker does not exist', async () => {
    const prisma = makePrisma([]);
    await expect(resolveBrokerChain('missing', prisma)).resolves.toBeNull();
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';

const { findUniqueMock, resolveBrokerChainMock, getPoolIdMock, decryptTokenMock } = vi.hoisted(() => ({
  findUniqueMock: vi.fn(),
  resolveBrokerChainMock: vi.fn(),
  getPoolIdMock: vi.fn(),
  decryptTokenMock: vi.fn(),
}));

vi.mock('@controlai-web/db', () => ({
  prisma: {
    broker: {
      findUnique: findUniqueMock,
    },
  },
}));

vi.mock('@controlai-web/api/lib/resolve-broker-chain', () => ({
  resolveBrokerChain: resolveBrokerChainMock,
}));

vi.mock('@controlai-web/api/lib/get-pool-id', () => ({
  getPoolId: getPoolIdMock,
}));

vi.mock('../crypto', () => ({
  decryptToken: decryptTokenMock,
}));

import { clearBrokerCache, getBrokerConfig } from '../broker-registry';

describe('broker-registry', () => {
  beforeEach(async () => {
    vi.useRealTimers();
    vi.clearAllMocks();
    await clearBrokerCache();
    decryptTokenMock.mockReturnValue('token');
    getPoolIdMock.mockImplementation(async (brokerId: string) => `pool-${brokerId}`);
    findUniqueMock.mockResolvedValue({
      site: { project: { instance: { baseURL: 'https://daemon.example', bearerTokenEnc: 'enc' } } },
    });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ca_pem: 'CA' }) }));
  });

  it('leaf broker returns MQTT URL + cert from root chain resolution', async () => {
    resolveBrokerChainMock.mockResolvedValue({
      endpoint: 'mqtts://root.example:8883',
      controlaiTenantId: 'tenant-root',
      mqttCert: 'root-cert',
      mqttKey: 'root-key',
      tlsServername: 'root-sni',
    });

    const config = await getBrokerConfig('leaf-broker');

    expect(config).toMatchObject({
      url: 'mqtts://root.example:8883',
      host: 'root.example',
      port: 8883,
      servername: 'root-sni',
      clientCert: 'root-cert',
      clientKey: 'root-key',
      caCert: 'CA',
    });
  });

  it('root broker returns own values', async () => {
    resolveBrokerChainMock.mockResolvedValue({
      endpoint: 'mqtts://self.example:8883',
      controlaiTenantId: 'tenant-self',
      mqttCert: 'self-cert',
      mqttKey: 'self-key',
      tlsServername: 'self-sni',
    });

    const config = await getBrokerConfig('root-broker');
    expect(config?.url).toBe('mqtts://self.example:8883');
    expect(config?.clientCert).toBe('self-cert');
  });

  it('two leaf siteIds sharing a poolId use one broker cache entry', async () => {
    getPoolIdMock.mockImplementation(async (brokerId: string) => {
      if (brokerId === 'leaf-a' || brokerId === 'leaf-b') return 'pool-shared';
      return `pool-${brokerId}`;
    });
    resolveBrokerChainMock.mockResolvedValue({
      endpoint: 'mqtts://shared.example:8883', controlaiTenantId: 't1', mqttCert: 'c1', mqttKey: 'k1', tlsServername: 's1',
    });

    await getBrokerConfig('leaf-a');
    await getBrokerConfig('leaf-b');

    expect(getPoolIdMock).toHaveBeenCalledTimes(2);
    expect(resolveBrokerChainMock).toHaveBeenCalledTimes(1);
  });

  it('getBrokerConfig(leafSiteId) resolves broker chain once on repeat cache hit', async () => {
    resolveBrokerChainMock.mockResolvedValue({
      endpoint: 'mqtts://x.example:8883', controlaiTenantId: 't1', mqttCert: 'c1', mqttKey: 'k1', tlsServername: 's1',
    });
    await getBrokerConfig('a');
    await getBrokerConfig('a');
    expect(resolveBrokerChainMock).toHaveBeenCalledTimes(1);
  });

  it('clearBrokerCache(leafSiteId) resolves poolId and invalidates pool entry', async () => {
    getPoolIdMock.mockImplementation(async (brokerId: string) => {
      if (brokerId === 'leaf-a' || brokerId === 'leaf-b') return 'pool-shared';
      return `pool-${brokerId}`;
    });
    resolveBrokerChainMock.mockResolvedValue({
      endpoint: 'mqtts://x.example:8883', controlaiTenantId: 't1', mqttCert: 'c1', mqttKey: 'k1', tlsServername: 's1',
    });

    await getBrokerConfig('leaf-a');
    await getBrokerConfig('leaf-b');
    expect(resolveBrokerChainMock).toHaveBeenCalledTimes(1);

    await clearBrokerCache('leaf-a');
    await getBrokerConfig('leaf-b');
    expect(resolveBrokerChainMock).toHaveBeenCalledTimes(2);
  });

  it('clearBrokerCache() invalidates all entries', async () => {
    resolveBrokerChainMock.mockResolvedValue({
      endpoint: 'mqtts://x.example:8883', controlaiTenantId: 't1', mqttCert: 'c1', mqttKey: 'k1', tlsServername: 's1',
    });
    await getBrokerConfig('a');
    await getBrokerConfig('b');
    expect(resolveBrokerChainMock).toHaveBeenCalledTimes(2);

    await clearBrokerCache();
    await getBrokerConfig('a');
    await getBrokerConfig('b');
    expect(resolveBrokerChainMock).toHaveBeenCalledTimes(4);
  });

});

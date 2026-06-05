import { prisma } from '@controlai-web/db';
import { resolveBrokerChain } from '@controlai-web/api/lib/resolve-broker-chain';
import { getPoolId } from '@controlai-web/api/lib/get-pool-id';
import { LRUCache } from 'lru-cache';
import type { BrokerConfig } from './mqtt-manager';
import { decryptToken } from './crypto';

const brokerConfigCache = new LRUCache<string, { value: BrokerConfig; cachedAt: number }>({
  max: 256,
  ttl: 15_000,
});

export async function clearBrokerCache(brokerId?: string): Promise<void> {
  if (brokerId) {
    const poolId = await getPoolId(brokerId, prisma);
    if (poolId) {
      brokerConfigCache.delete(poolId);
    }
    return;
  }

  brokerConfigCache.clear();
}

/**
 * Looks up the MQTT broker config for a site from Postgres.
 * Returns null if the site has no mTLS cert (not yet provisioned).
 */
export async function getBrokerConfig(siteId: string): Promise<BrokerConfig | null> {
  const poolId = await getPoolId(siteId, prisma);
  if (!poolId) return null;

  const cached = brokerConfigCache.get(poolId);
  if (cached) return cached.value;

  const resolved = await resolveBrokerChain(siteId, prisma);

  if (!resolved) return null;
  if (
    !resolved.endpoint ||
    !resolved.mqttCert ||
    !resolved.mqttKey ||
    !resolved.tlsServername ||
    !resolved.controlaiTenantId
  ) {
    return null;
  }

  // Fail-closed: if the broker has no persisted CA we cannot establish a
  // verified mTLS connection.  Returning null skips this pool and logs a clear
  // message instead of silently connecting with rejectUnauthorized:false.
  if (!resolved.mqttCa) {
    console.warn(
      `[broker-registry] pool ${poolId} has no persisted CA (mqttCa is null); skipping — re-mint credentials via Apply or rotateBoardCert to populate`,
    );
    return null;
  }

  const brokerUrl = resolved.endpoint;
  const host = new URL(brokerUrl).hostname;
  const mqttPort = 8883;

  // `Broker.mqttCert` / `Broker.mqttKey` / `Broker.mqttCa` are stored
  // AES-256-GCM encrypted (encryptToken). mqtt.js needs raw PEM.
  let clientCertPem: string;
  let clientKeyPem: string;
  let caCert: string;
  try {
    clientCertPem = decryptToken(resolved.mqttCert);
    clientKeyPem = decryptToken(resolved.mqttKey);
    caCert = decryptToken(resolved.mqttCa);
  } catch (err) {
    console.warn(
      `[broker-registry] credential decryption failed for pool ${poolId} (${err instanceof Error ? err.message : String(err)})`,
    );
    return null;
  }

  const config: BrokerConfig = {
    url: brokerUrl,
    host,
    port: mqttPort,
    servername: resolved.tlsServername,
    caCert,
    clientCert: clientCertPem,
    clientKey: clientKeyPem,
  };

  brokerConfigCache.set(poolId, { value: config, cachedAt: Date.now() });
  return config;
}

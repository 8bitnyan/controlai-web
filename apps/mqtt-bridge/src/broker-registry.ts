import { prisma } from '@controlai-web/db';
import { resolveBrokerChain } from '@controlai-web/api/lib/resolve-broker-chain';
import { getPoolId } from '@controlai-web/api/lib/get-pool-id';
import { LRUCache } from 'lru-cache';
import type { BrokerConfig } from './mqtt-manager';
import { decryptToken } from './crypto';

const tenantCaCache = new Map<string, string>();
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
  if (!resolved.endpoint || !resolved.mqttCert || !resolved.mqttKey || !resolved.tlsServername || !resolved.controlaiTenantId) {
    return null;
  }

  const brokerUrl = resolved.endpoint;
  const host = new URL(brokerUrl).hostname;
  const mqttPort = 8883;

  const broker = await prisma.broker.findUnique({
    where: { id: siteId },
    include: {
      site: {
        include: {
          project: {
            include: { instance: true },
          },
        },
      },
    },
  });
  if (!broker) return null;

  const instance = broker.site.project.instance;
  const baseURL = instance.baseURL.replace(/\/$/, '');

  let caCert = tenantCaCache.get(resolved.controlaiTenantId);
  if (!caCert) {
    try {
      const token = decryptToken(instance.bearerTokenEnc);
      const caResp = await fetch(`${baseURL}/v1/tenants/${resolved.controlaiTenantId}/pki/ca`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (caResp.ok) {
        const caJson = (await caResp.json()) as { ca_pem?: string };
        if (caJson.ca_pem) {
          caCert = caJson.ca_pem;
          tenantCaCache.set(resolved.controlaiTenantId, caJson.ca_pem);
        }
      } else {
        console.warn(
          `[broker-registry] daemon /pki/ca returned ${caResp.status} for tenant ${resolved.controlaiTenantId}; falling back to rejectUnauthorized:false`,
        );
      }
    } catch (err) {
      console.warn(
        `[broker-registry] CA fetch failed for tenant ${resolved.controlaiTenantId} (${err instanceof Error ? err.message : String(err)}); falling back to rejectUnauthorized:false`,
      );
    }
  }

  // `Broker.mqttCert` / `Broker.mqttKey` are stored AES-256-GCM encrypted
  // (see systemDefaults.rotateBoardCert → encryptToken). mqtt.js needs raw
  // PEM, so decrypt here before handing them off.
  let clientCertPem: string;
  let clientKeyPem: string;
  try {
    clientCertPem = decryptToken(resolved.mqttCert);
    clientKeyPem = decryptToken(resolved.mqttKey);
  } catch (err) {
    console.warn(
      `[broker-registry] cert decryption failed for pool ${poolId} (${err instanceof Error ? err.message : String(err)})`,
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

/**
 * Shared in-memory CA cache for board provisioning cert operations.
 *
 * The daemon has no standalone CA endpoint — the `ca_pem` only ships inside
 * cert-mint responses. We cache per (tenantId, siteId) so at most one throwaway
 * cert per process is minted to populate the cache. Rotation also refreshes it.
 */
import type { ControlaiInstance } from '@controlai-web/db';
import { callDaemon } from './daemon-client';

const caCache = new Map<string, string>();

function caCacheKey(tenantId: string, siteId: string): string {
  return `${tenantId}::${siteId}`;
}

/**
 * Retrieve the CA PEM for a daemon tenant/site pair.
 * Uses an in-memory cache; on a miss, mints a throwaway cert to get the `ca_pem`
 * that accompanies mint responses. Returns null if unreachable or unresolvable.
 */
export async function fetchOrMintCa(
  instance: Pick<ControlaiInstance, 'baseURL' | 'bearerTokenEnc'>,
  tenantId: string,
  siteId: string,
): Promise<string | null> {
  const key = caCacheKey(tenantId, siteId);
  const cached = caCache.get(key);
  if (cached) return cached;
  try {
    const minted = await callDaemon<{ ca_pem?: string }>(
      instance,
      `/v1/tenants/${tenantId}/sites/${siteId}/pki/certs`,
      { method: 'POST', body: JSON.stringify({ gateway: 'admin-ca-probe' }) },
    );
    if (typeof minted?.ca_pem === 'string' && minted.ca_pem.length > 0) {
      caCache.set(key, minted.ca_pem);
      return minted.ca_pem;
    }
  } catch (err) {
    console.warn('[boardCertCache] CA probe mint failed', {
      tenantId,
      siteId,
      err: err instanceof Error ? err.message : String(err),
    });
  }
  return null;
}

/** Explicitly populate the CA cache entry (called after cert rotation). */
export function setCachedCa(tenantId: string, siteId: string, caPem: string): void {
  caCache.set(caCacheKey(tenantId, siteId), caPem);
}

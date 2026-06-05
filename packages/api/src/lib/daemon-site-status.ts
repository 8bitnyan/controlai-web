/**
 * Daemon site-status guard.
 *
 * Before binding a broker to a daemon site (or minting a cert for one) callers
 * MUST verify the site is active.  An `orphaned` or missing site means the
 * broker listener no longer exists — connecting with a cert from that site's CA
 * will produce `unknown_ca` (TLS alert 48) at handshake time.
 */
import { callDaemon, DaemonError } from './daemon-client';
import type { ControlaiInstance } from '@controlai-web/db';

export type DaemonSiteStatus = 'active' | 'orphaned' | 'missing' | 'unknown';

interface DaemonSiteRaw {
  ID?: string;
  id?: string;
  Status?: string;
  status?: string;
}

/**
 * Returns the status of a specific daemon site within a tenant.
 *
 * `GET /v1/tenants/{tenantId}/sites` is used to enumerate sites.  If the site
 * is not present in the list, `'missing'` is returned.  If the daemon call
 * fails for any reason, `'unknown'` is returned so callers can decide whether
 * to treat it as fatal or advisory.
 */
export async function fetchDaemonSiteStatus(
  instance: Pick<ControlaiInstance, 'baseURL' | 'bearerTokenEnc'>,
  tenantId: string,
  siteId: string,
): Promise<DaemonSiteStatus> {
  try {
    const sites = await callDaemon<DaemonSiteRaw[]>(
      instance,
      `/v1/tenants/${tenantId}/sites`,
    );
    if (!Array.isArray(sites)) return 'unknown';

    const match = sites.find((s) => (s.ID ?? s.id ?? '') === siteId);
    if (!match) return 'missing';

    const status = (match.Status ?? match.status ?? '').toLowerCase();
    if (status === 'active') return 'active';
    if (status === 'orphaned') return 'orphaned';
    // Any other non-empty status is still not 'active'
    return status.length > 0 ? 'orphaned' : 'unknown';
  } catch (err) {
    if (err instanceof DaemonError) {
      // 404 on /sites means the tenant itself doesn't exist — treat as missing
      if (err.statusCode === 404) return 'missing';
    }
    return 'unknown';
  }
}

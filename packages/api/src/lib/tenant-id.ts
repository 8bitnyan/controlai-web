/**
 * Daemon tenant-id helpers.
 *
 * The daemon stores tenant IDs with a `tnt_` prefix (e.g. `tnt_factory-qa-unclaimed`).
 * The daemon also accepts bare IDs on its HTTP paths, but we standardize on the
 * prefixed form for all storage and daemon calls so there is a single canonical shape.
 */

/**
 * Returns the canonical (prefixed) form of a daemon tenant ID.
 *
 * Both `factory-qa-unclaimed` and `tnt_factory-qa-unclaimed` are accepted by the
 * daemon, but we always use the `tnt_`-prefixed form internally so IDs are
 * unambiguous in logs and DB rows.
 */
export function canonicalizeDaemonTenantId(id: string): string {
  return id.startsWith('tnt_') ? id : `tnt_${id}`;
}

/**
 * Builds the TLS SNI / servername string for an MQTT broker connection.
 *
 * The format is `${siteId}.${tenantId}.${tenantDomain}` where `tenantDomain`
 * is the daemon-issued domain for the tenant (e.g.
 * `factory-qa-unclaimed.43-203-6-179.sslip.io`).  This produces strings like:
 *
 *   `ste_s327c413d-6598-4a46-8743-96c73d599f8d.tnt_factory-qa-unclaimed.factory-qa-unclaimed.43-203-6-179.sslip.io`
 *
 * The result deliberately contains both the prefixed tenant id (`tnt_…`) AND the
 * bare tenant name that begins `tenantDomain`.  This is NOT a bug — the live
 * broker's server-cert CN is literally in this format, and deduplication would
 * break the TLS handshake.
 */
export function buildTlsServername(
  siteId: string,
  tenantId: string,
  tenantDomain: string,
): string {
  return `${siteId}.${canonicalizeDaemonTenantId(tenantId)}.${tenantDomain}`;
}

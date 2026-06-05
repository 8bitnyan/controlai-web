import { describe, expect, it } from 'vitest';
import { canonicalizeDaemonTenantId, buildTlsServername } from '../tenant-id';

describe('canonicalizeDaemonTenantId', () => {
  it('adds tnt_ prefix to bare tenant ids', () => {
    expect(canonicalizeDaemonTenantId('factory-qa-unclaimed')).toBe('tnt_factory-qa-unclaimed');
  });

  it('leaves already-prefixed ids unchanged', () => {
    expect(canonicalizeDaemonTenantId('tnt_factory-qa-unclaimed')).toBe('tnt_factory-qa-unclaimed');
  });

  it('leaves other prefixed ids unchanged', () => {
    expect(canonicalizeDaemonTenantId('tnt_acme')).toBe('tnt_acme');
  });
});

describe('buildTlsServername', () => {
  const SITE = 'ste_s327c413d-6598-4a46-8743-96c73d599f8d';
  const TENANT_PREFIXED = 'tnt_factory-qa-unclaimed';
  const TENANT_BARE = 'factory-qa-unclaimed';
  const DOMAIN = 'factory-qa-unclaimed.43-203-6-179.sslip.io';

  // Regression guard: the exact SNI must match the live broker server-cert CN.
  it('produces the exact SNI that matches the live broker server-cert CN', () => {
    expect(buildTlsServername(SITE, TENANT_PREFIXED, DOMAIN)).toBe(
      'ste_s327c413d-6598-4a46-8743-96c73d599f8d.tnt_factory-qa-unclaimed.factory-qa-unclaimed.43-203-6-179.sslip.io',
    );
  });

  it('canonicalizes a bare tenant id in the middle segment', () => {
    expect(buildTlsServername(SITE, TENANT_BARE, DOMAIN)).toBe(
      'ste_s327c413d-6598-4a46-8743-96c73d599f8d.tnt_factory-qa-unclaimed.factory-qa-unclaimed.43-203-6-179.sslip.io',
    );
  });

  it('does not deduplicate the tenant name that appears in tenantDomain', () => {
    // The result MUST contain both `tnt_factory-qa-unclaimed` (middle) and
    // `factory-qa-unclaimed` (start of domain).  Deduplication would break TLS.
    const result = buildTlsServername(SITE, TENANT_PREFIXED, DOMAIN);
    expect(result).toContain('.tnt_factory-qa-unclaimed.factory-qa-unclaimed.');
  });
});

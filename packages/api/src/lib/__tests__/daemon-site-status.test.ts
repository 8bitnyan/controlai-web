import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DaemonError, callDaemon } from '../daemon-client';
import { fetchDaemonSiteStatus } from '../daemon-site-status';

// Keep DaemonError as the real class so instanceof checks inside
// fetchDaemonSiteStatus work correctly.
vi.mock('../daemon-client', async () => {
  const actual = await vi.importActual<typeof import('../daemon-client')>('../daemon-client');
  return { ...actual, callDaemon: vi.fn() };
});

const MOCK_INSTANCE = { baseURL: 'https://daemon.example.com', bearerTokenEnc: 'enc' };
const TENANT_ID = 'tnt_test-org';
const SITE_ID = 'ste_active-site';

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('fetchDaemonSiteStatus', () => {
  it("returns 'active' when the daemon lists the site with Status 'active'", async () => {
    vi.mocked(callDaemon).mockResolvedValueOnce([
      { id: SITE_ID, status: 'active' },
    ] as never);

    const result = await fetchDaemonSiteStatus(MOCK_INSTANCE, TENANT_ID, SITE_ID);

    expect(result).toBe('active');
    expect(vi.mocked(callDaemon)).toHaveBeenCalledWith(
      MOCK_INSTANCE,
      `/v1/tenants/${TENANT_ID}/sites`,
    );
  });

  it("returns 'active' when the daemon uses capitalised 'Status' field", async () => {
    vi.mocked(callDaemon).mockResolvedValueOnce([
      { ID: SITE_ID, Status: 'Active' },
    ] as never);

    const result = await fetchDaemonSiteStatus(MOCK_INSTANCE, TENANT_ID, SITE_ID);

    // Status comparison is lower-cased, so 'Active' becomes 'active'
    expect(result).toBe('active');
  });

  it("returns 'orphaned' when the daemon lists the site with status 'orphaned'", async () => {
    vi.mocked(callDaemon).mockResolvedValueOnce([
      { id: SITE_ID, status: 'orphaned' },
      { id: 'ste_other', status: 'active' },
    ] as never);

    const result = await fetchDaemonSiteStatus(MOCK_INSTANCE, TENANT_ID, SITE_ID);

    expect(result).toBe('orphaned');
  });

  it("returns 'missing' when the site id is not present in the returned list", async () => {
    vi.mocked(callDaemon).mockResolvedValueOnce([
      { id: 'ste_some-other-site', status: 'active' },
    ] as never);

    const result = await fetchDaemonSiteStatus(MOCK_INSTANCE, TENANT_ID, SITE_ID);

    expect(result).toBe('missing');
  });

  it("returns 'missing' when the daemon returns an empty list", async () => {
    vi.mocked(callDaemon).mockResolvedValueOnce([] as never);

    const result = await fetchDaemonSiteStatus(MOCK_INSTANCE, TENANT_ID, SITE_ID);

    expect(result).toBe('missing');
  });

  it("returns 'missing' when callDaemon throws a 404 DaemonError", async () => {
    vi.mocked(callDaemon).mockRejectedValueOnce(
      new DaemonError(404, 'tenant not found', `${MOCK_INSTANCE.baseURL}/v1/tenants/${TENANT_ID}/sites`),
    );

    const result = await fetchDaemonSiteStatus(MOCK_INSTANCE, TENANT_ID, SITE_ID);

    expect(result).toBe('missing');
  });

  it("returns 'unknown' when callDaemon throws a non-404 DaemonError", async () => {
    vi.mocked(callDaemon).mockRejectedValueOnce(
      new DaemonError(503, 'service unavailable', `${MOCK_INSTANCE.baseURL}/v1/tenants/${TENANT_ID}/sites`),
    );

    const result = await fetchDaemonSiteStatus(MOCK_INSTANCE, TENANT_ID, SITE_ID);

    expect(result).toBe('unknown');
  });

  it("returns 'unknown' when callDaemon throws a generic network error", async () => {
    vi.mocked(callDaemon).mockRejectedValueOnce(new Error('socket hang up'));

    const result = await fetchDaemonSiteStatus(MOCK_INSTANCE, TENANT_ID, SITE_ID);

    expect(result).toBe('unknown');
  });

  it("returns 'unknown' when the daemon returns a non-array body", async () => {
    vi.mocked(callDaemon).mockResolvedValueOnce({ unexpected: 'object' } as never);

    const result = await fetchDaemonSiteStatus(MOCK_INSTANCE, TENANT_ID, SITE_ID);

    expect(result).toBe('unknown');
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DaemonError, callDaemon } from '../daemon-client';
import { executeOp } from '../apply-executor';
import type { Op } from '@controlai-web/shared-types';

// Preserve real DaemonError so instanceof checks inside executeOp work correctly.
vi.mock('../daemon-client', async () => {
  const actual = await vi.importActual<typeof import('../daemon-client')>('../daemon-client');
  return { ...actual, callDaemon: vi.fn() };
});

const MOCK_INSTANCE = { baseURL: 'https://daemon.example.com', bearerTokenEnc: 'enc' };

const createSiteOp: Op = {
  id: 'op-1',
  type: 'createSite',
  description: 'Create daemon site (broker: mosquitto)',
  method: 'POST',
  path: '/v1/tenants/tnt_test/sites',
  body: { slug: 's9877d1c0', broker: 'mosquitto' },
};

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('executeOp — createSite 409 handling', () => {
  it('active collision: returns idempotent success with existing siteId, no DELETE or recreate', async () => {
    const existingSiteId = 'ste_s9877d1c0-active';

    vi.mocked(callDaemon)
      // 1. Initial createSite POST → 409
      .mockRejectedValueOnce(
        new DaemonError(
          409,
          JSON.stringify({ id: existingSiteId }),
          `${MOCK_INSTANCE.baseURL}/v1/tenants/tnt_test/sites`,
        ),
      )
      // 2. GET existing site → active
      .mockResolvedValueOnce({ id: existingSiteId, Status: 'active' } as never);

    const { result, siteId } = await executeOp(createSiteOp, MOCK_INSTANCE);

    expect(result.status).toBe('success');
    expect(siteId).toBe(existingSiteId);

    const calls = vi.mocked(callDaemon).mock.calls;
    // Only 2 calls: initial POST + GET; no DELETE, no recreate
    expect(calls).toHaveLength(2);
    expect(calls[1]?.[2]).toMatchObject({ method: 'GET' });
    expect(calls.some((c) => c[2] && (c[2] as { method: string }).method === 'DELETE')).toBe(false);
  });

  it('orphaned collision: fails fast with remediation message, no DELETE, no recreate', async () => {
    const orphanedSiteId = 'ste_s9877d1c0-orphaned';

    vi.mocked(callDaemon)
      // 1. Initial createSite POST → 409
      .mockRejectedValueOnce(
        new DaemonError(
          409,
          JSON.stringify({ error: `site "${orphanedSiteId}" already exists` }),
          `${MOCK_INSTANCE.baseURL}/v1/tenants/tnt_test/sites`,
        ),
      )
      // 2. GET existing site → orphaned
      .mockResolvedValueOnce({ ID: orphanedSiteId, Status: 'orphaned' } as never);

    const { result } = await executeOp(createSiteOp, MOCK_INSTANCE);

    expect(result.status).toBe('failed');
    expect(result.errorDetail).toMatch(/non-active daemon site/);
    expect(result.errorDetail).toMatch(/remediat/i);

    const calls = vi.mocked(callDaemon).mock.calls;
    // Only 2 calls: initial POST + GET; no DELETE, no recreate
    expect(calls).toHaveLength(2);
    expect(calls.some((c) => c[2] && (c[2] as { method: string }).method === 'DELETE')).toBe(false);
    expect(calls.filter((c) => c[2] && (c[2] as { method: string }).method === 'POST')).toHaveLength(1);
  });

  it('GET returns 404 (stale 409): skips DELETE, recreates via POST once, returns new siteId as success', async () => {
    const staleId = 'ste_s9877d1c0-stale';
    const newSiteId = 'ste_s9877d1c0-new';

    vi.mocked(callDaemon)
      // 1. Initial createSite POST → 409
      .mockRejectedValueOnce(
        new DaemonError(
          409,
          JSON.stringify({ error: `site "${staleId}" already exists` }),
          `${MOCK_INSTANCE.baseURL}/v1/tenants/tnt_test/sites`,
        ),
      )
      // 2. GET → 404 (site doesn't actually exist)
      .mockRejectedValueOnce(
        new DaemonError(404, 'not found', `${MOCK_INSTANCE.baseURL}/v1/tenants/tnt_test/sites/${staleId}`),
      )
      // 3. Recreate POST → new site
      .mockResolvedValueOnce({ id: newSiteId, Status: 'active' } as never);

    const { result, siteId } = await executeOp(createSiteOp, MOCK_INSTANCE);

    expect(result.status).toBe('success');
    expect(siteId).toBe(newSiteId);

    const calls = vi.mocked(callDaemon).mock.calls;
    // 3 calls: initial POST, GET (404), recreate POST; no DELETE
    expect(calls).toHaveLength(3);
    expect(calls[1]?.[2]).toMatchObject({ method: 'GET' });
    expect(calls[2]?.[2]).toMatchObject({ method: 'POST' });
    expect(calls.some((c) => c[2] && (c[2] as { method: string }).method === 'DELETE')).toBe(false);
  });
});

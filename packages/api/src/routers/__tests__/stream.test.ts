import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { decodeJwt } from 'jose';
import { appRouter } from '../../root';

// The stream router reads STREAM_JWT_SECRET and MQTT_BRIDGE_PUBLIC_URL via
// per-request helpers (process.env.*), so setting them before each test call
// is sufficient — no module reload required.

const ORG_ID = 'cmorg000000000000000000001';
const SITE_ID = 'cmsitegroup0000000000000001';
const JWT_SECRET = 'test-stream-secret-32-bytes-long!!';

function makePrisma() {
  return {
    organizationMember: { findUnique: vi.fn().mockResolvedValue({ role: 'OWNER' }) },
    site: { findFirst: vi.fn().mockResolvedValue({ id: SITE_ID }) },
  } as any;
}

function makeCaller(prisma: ReturnType<typeof makePrisma>) {
  const now = new Date();
  return appRouter.createCaller({
    prisma,
    session: {
      session: { id: 's', createdAt: now, updatedAt: now, userId: 'u', expiresAt: now, token: 't' },
      user: { id: 'u', createdAt: now, updatedAt: now, email: 'u@x.com', emailVerified: true, name: 'u' },
    },
    req: new Request('http://localhost'),
  } as any);
}

describe('stream router', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.STREAM_JWT_SECRET = JWT_SECRET;
    delete process.env.MQTT_BRIDGE_PUBLIC_URL;
  });

  afterEach(() => {
    delete process.env.STREAM_JWT_SECRET;
    delete process.env.MQTT_BRIDGE_PUBLIC_URL;
  });

  describe('siteGroupToken', () => {
    it('with MQTT_BRIDGE_PUBLIC_URL set: streamUrl points to bridge and JWT contains both siteId and siteGroupId', async () => {
      process.env.MQTT_BRIDGE_PUBLIC_URL = 'http://bridge.test';
      const p = makePrisma();
      const result = await makeCaller(p).stream.siteGroupToken({ orgId: ORG_ID, siteGroupId: SITE_ID });

      expect(result.streamUrl).toBe(`http://bridge.test/sites/${SITE_ID}/stream`);

      const claims = decodeJwt(result.token);
      expect(claims.siteId).toBe(SITE_ID);
      expect(claims.siteGroupId).toBe(SITE_ID);
      expect(claims.kind).toBe('siteGroupInbound');
    });

    it('without MQTT_BRIDGE_PUBLIC_URL: streamUrl falls back to simulator /sitegroups/…/inbound', async () => {
      // MQTT_BRIDGE_PUBLIC_URL already deleted in beforeEach
      const p = makePrisma();
      const result = await makeCaller(p).stream.siteGroupToken({ orgId: ORG_ID, siteGroupId: SITE_ID });

      expect(result.streamUrl).toContain('/sitegroups/');
      expect(result.streamUrl).toContain('/inbound');
      expect(result.streamUrl).not.toContain('/sites/');

      const claims = decodeJwt(result.token);
      expect(claims.siteId).toBe(SITE_ID);
      expect(claims.siteGroupId).toBe(SITE_ID);
    });
  });

  describe('siteToken', () => {
    it('with MQTT_BRIDGE_PUBLIC_URL set: streamUrl points to bridge', async () => {
      process.env.MQTT_BRIDGE_PUBLIC_URL = 'http://bridge.test';
      const p = makePrisma();
      const result = await makeCaller(p).stream.siteToken({ orgId: ORG_ID, siteId: SITE_ID });

      expect(result.streamUrl).toBe(`http://bridge.test/sites/${SITE_ID}/stream`);

      const claims = decodeJwt(result.token);
      expect(claims.siteId).toBe(SITE_ID);
      expect(claims.siteGroupId).toBe(SITE_ID);
    });

    it('without MQTT_BRIDGE_PUBLIC_URL: streamUrl falls back to simulator', async () => {
      const p = makePrisma();
      const result = await makeCaller(p).stream.siteToken({ orgId: ORG_ID, siteId: SITE_ID });

      expect(result.streamUrl).toContain('/sitegroups/');
      expect(result.streamUrl).toContain('/inbound');
    });
  });
});

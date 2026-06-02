import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  _resetS3ClientForTest,
  buildFloorPlanObjectKey,
  getS3Client,
  headObject,
  presignPutObject,
  publicUrlFor,
} from '../s3';

// ── Module mocks ────────────────────────────────────────────────────────────

vi.mock('@aws-sdk/client-s3', () => {
  const S3Client = vi.fn().mockImplementation(() => ({
    send: vi.fn().mockResolvedValue({ ContentLength: 1024 }),
  }));
  const PutObjectCommand = vi.fn();
  const HeadObjectCommand = vi.fn();
  return { S3Client, PutObjectCommand, HeadObjectCommand };
});

vi.mock('@aws-sdk/s3-request-presigner', () => ({
  getSignedUrl: vi.fn().mockResolvedValue('https://s3.example.com/presigned'),
}));

// ── Helpers ─────────────────────────────────────────────────────────────────

const BASE_ENV = {
  S3_REGION: 'us-east-1',
  S3_ACCESS_KEY_ID: 'test-key',
  S3_SECRET_ACCESS_KEY: 'test-secret',
  S3_BUCKET_NAME: 'test-bucket',
  S3_PUBLIC_BASE_URL: 'https://cdn.example.com',
};

function setEnv(overrides: Partial<typeof BASE_ENV> & Record<string, string | undefined> = {}) {
  const merged = { ...BASE_ENV, ...overrides };
  for (const [k, v] of Object.entries(merged)) {
    if (v === undefined) {
      delete process.env[k];
    } else {
      process.env[k] = v;
    }
  }
}

function clearEnvKeys() {
  for (const k of Object.keys(BASE_ENV)) {
    delete process.env[k];
  }
}

// ── Tests ────────────────────────────────────────────────────────────────────

describe('buildFloorPlanObjectKey', () => {
  it('produces the correct staging path shape for png', () => {
    const key = buildFloorPlanObjectKey({ orgId: 'org1', siteId: 'site1', extension: 'png' });
    expect(key).toMatch(/^uploads\/staging\/orgs\/org1\/sites\/site1\/[0-9a-f-]{36}\.png$/);
  });

  it('accepts jpeg extension', () => {
    const key = buildFloorPlanObjectKey({ orgId: 'org1', siteId: 'site1', extension: 'jpeg' });
    expect(key).toMatch(/\.jpeg$/);
  });

  it('accepts jpg extension', () => {
    const key = buildFloorPlanObjectKey({ orgId: 'org1', siteId: 'site1', extension: 'jpg' });
    expect(key).toMatch(/\.jpg$/);
  });

  it('rejects disallowed extensions', () => {
    expect(() =>
      buildFloorPlanObjectKey({ orgId: 'org1', siteId: 'site1', extension: 'gif' }),
    ).toThrow(/Invalid extension/);
  });

  it('generates a unique key on each call', () => {
    const a = buildFloorPlanObjectKey({ orgId: 'org1', siteId: 'site1', extension: 'png' });
    const b = buildFloorPlanObjectKey({ orgId: 'org1', siteId: 'site1', extension: 'png' });
    expect(a).not.toBe(b);
  });
});

describe('getS3Client + env validation', () => {
  beforeEach(() => {
    _resetS3ClientForTest();
    clearEnvKeys();
  });

  afterEach(() => {
    _resetS3ClientForTest();
    clearEnvKeys();
  });

  it('throws when S3_REGION is absent', () => {
    // env cleared in beforeEach — client cache reset — calling directly throws
    expect(() => getS3Client()).toThrow('S3_REGION environment variable is required');
  });

  it('constructs client successfully when S3_REGION is present', async () => {
    setEnv();
    const { getS3Client } = await import('../s3');
    expect(() => getS3Client()).not.toThrow();
  });
});

describe('presignPutObject', () => {
  beforeEach(() => {
    _resetS3ClientForTest();
    setEnv();
  });

  afterEach(() => {
    _resetS3ClientForTest();
    clearEnvKeys();
  });

  it('returns a presigned URL string', async () => {
    const url = await presignPutObject({
      objectKey: 'uploads/staging/orgs/o/sites/s/abc.png',
      contentType: 'image/png',
      contentLength: 4096,
      expiresIn: 60,
    });
    expect(url).toBe('https://s3.example.com/presigned');
  });

  it('clamps expiresIn > 300 to 300', async () => {
    const { getSignedUrl } = await import('@aws-sdk/s3-request-presigner');
    const mockGetSignedUrl = vi.mocked(getSignedUrl);
    mockGetSignedUrl.mockClear();

    await presignPutObject({
      objectKey: 'uploads/staging/orgs/o/sites/s/abc.png',
      contentType: 'image/png',
      contentLength: 4096,
      expiresIn: 9999,
    });

    expect(mockGetSignedUrl).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.objectContaining({ expiresIn: 300 }),
    );
  });

  it('passes expiresIn <= 300 unchanged', async () => {
    const { getSignedUrl } = await import('@aws-sdk/s3-request-presigner');
    const mockGetSignedUrl = vi.mocked(getSignedUrl);
    mockGetSignedUrl.mockClear();

    await presignPutObject({
      objectKey: 'uploads/staging/orgs/o/sites/s/abc.png',
      contentType: 'image/png',
      contentLength: 4096,
      expiresIn: 180,
    });

    expect(mockGetSignedUrl).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.objectContaining({ expiresIn: 180 }),
    );
  });
});

describe('headObject', () => {
  beforeEach(() => {
    _resetS3ClientForTest();
    setEnv();
  });

  afterEach(() => {
    _resetS3ClientForTest();
    clearEnvKeys();
  });

  it('returns metadata on success', async () => {
    const result = await headObject('uploads/staging/orgs/o/sites/s/abc.png');
    expect(result).toBeDefined();
  });

  it('returns null on NotFound', async () => {
    const { S3Client } = await import('@aws-sdk/client-s3');
    const mockSend = vi.fn().mockRejectedValue(Object.assign(new Error('Not Found'), { name: 'NotFound' }));
    vi.mocked(S3Client).mockImplementationOnce(() => ({ send: mockSend }) as never);
    _resetS3ClientForTest();

    const result = await headObject('nonexistent/key');
    expect(result).toBeNull();
  });

  it('re-throws non-404 errors', async () => {
    const { S3Client } = await import('@aws-sdk/client-s3');
    const networkError = Object.assign(new Error('Network timeout'), { name: 'NetworkError' });
    vi.mocked(S3Client).mockImplementationOnce(() => ({
      send: vi.fn().mockRejectedValue(networkError),
    }) as never);
    _resetS3ClientForTest();

    await expect(headObject('some/key')).rejects.toThrow('Network timeout');
  });
});

describe('publicUrlFor', () => {
  afterEach(() => {
    clearEnvKeys();
  });

  it('constructs URL with base + key', () => {
    setEnv();
    expect(publicUrlFor('floorplans/org1/site1/uuid.png')).toBe(
      'https://cdn.example.com/floorplans/org1/site1/uuid.png',
    );
  });

  it('normalises trailing slash on base URL', () => {
    setEnv({ S3_PUBLIC_BASE_URL: 'https://cdn.example.com/' });
    expect(publicUrlFor('floorplans/a.png')).toBe('https://cdn.example.com/floorplans/a.png');
  });

  it('throws when S3_PUBLIC_BASE_URL is absent', () => {
    setEnv({ S3_PUBLIC_BASE_URL: undefined });
    expect(() => publicUrlFor('anything')).toThrow('S3_PUBLIC_BASE_URL environment variable is required');
  });
});

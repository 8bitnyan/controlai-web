/**
 * AWS S3 presigned-URL helpers for floor plan image storage.
 *
 * All public functions are thin wrappers so unit tests can vi.mock() this module
 * without requiring a real AWS account.
 *
 * Required env vars (server-side only):
 *   S3_BUCKET, S3_REGION, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, S3_PUBLIC_BASE_URL
 */

import {
  S3Client,
  HeadObjectCommand,
  type HeadObjectCommandOutput,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { PutObjectCommand } from '@aws-sdk/client-s3';

let _client: S3Client | null = null;

export function getS3Client(): S3Client {
  if (!_client) {
    const region = process.env.S3_REGION;
    const accessKeyId = process.env.S3_ACCESS_KEY_ID;
    const secretAccessKey = process.env.S3_SECRET_ACCESS_KEY;

    if (!region || !accessKeyId || !secretAccessKey) {
      throw new Error(
        'S3 credentials not configured. Set S3_REGION, S3_ACCESS_KEY_ID, and S3_SECRET_ACCESS_KEY.',
      );
    }

    _client = new S3Client({
      region,
      credentials: { accessKeyId, secretAccessKey },
    });
  }
  return _client;
}

/** Reset the cached client (useful in tests). */
export function resetS3Client(): void {
  _client = null;
}

export interface PresignedUploadResult {
  uploadUrl: string;
  objectKey: string;
  expiresInSeconds: number;
}

/**
 * Generate a presigned PUT URL for a floor plan image.
 * The object key is scoped to `orgs/<orgId>/sites/<siteId>/floor-plans/<uuid>.<ext>`.
 */
export async function generatePresignedUploadUrl(params: {
  orgId: string;
  siteId: string;
  contentType: 'image/png' | 'image/jpeg';
  expiresInSeconds?: number;
}): Promise<PresignedUploadResult> {
  const bucket = process.env.S3_BUCKET;
  if (!bucket) throw new Error('S3_BUCKET is not configured');

  const ext = params.contentType === 'image/png' ? 'png' : 'jpg';
  const uuid = crypto.randomUUID();
  const objectKey = `orgs/${params.orgId}/sites/${params.siteId}/floor-plans/${uuid}.${ext}`;
  const ttl = params.expiresInSeconds ?? 300;

  const command = new PutObjectCommand({
    Bucket: bucket,
    Key: objectKey,
    ContentType: params.contentType,
  });

  const uploadUrl = await getSignedUrl(getS3Client(), command, { expiresIn: ttl });

  return { uploadUrl, objectKey, expiresInSeconds: ttl };
}

/**
 * HEAD-check that an object actually exists in the bucket.
 * Returns true on success, false on 404, throws on other errors.
 */
export async function headObject(objectKey: string): Promise<boolean> {
  const bucket = process.env.S3_BUCKET;
  if (!bucket) throw new Error('S3_BUCKET is not configured');

  try {
    const command = new HeadObjectCommand({ Bucket: bucket, Key: objectKey });
    await getS3Client().send(command);
    return true;
  } catch (err: unknown) {
    const e = err as { name?: string; $metadata?: { httpStatusCode?: number } };
    if (e.name === 'NotFound' || e.$metadata?.httpStatusCode === 404) {
      return false;
    }
    throw err;
  }
}

/**
 * Compute the public URL for an object.
 * Uses `S3_PUBLIC_BASE_URL` so the bucket ACL can be either public-read or CDN-fronted.
 */
export function getPublicUrl(objectKey: string): string {
  const base = process.env.S3_PUBLIC_BASE_URL?.replace(/\/$/, '');
  if (!base) throw new Error('S3_PUBLIC_BASE_URL is not configured');
  return `${base}/${objectKey}`;
}

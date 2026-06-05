/**
 * S3 storage abstraction for floor-plan image uploads.
 *
 * Provides presigned PUT URLs (staging area) and public URL generation
 * (after confirmation move). All AWS credentials are loaded lazily from
 * environment variables so module import is safe in test environments.
 */
import {
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

const VALID_EXTENSIONS = new Set(['png', 'jpg', 'jpeg']);
const MAX_PRESIGN_TTL_SECONDS = 300;

let _s3Client: S3Client | null = null;

/**
 * Lazily constructs and memoizes an S3Client from environment variables.
 * Uses explicit credentials when access key env vars are present, otherwise
 * falls back to the default AWS credential chain (e.g. IAM roles).
 * Throws if S3_REGION is not set.
 */
export function getS3Client(): S3Client {
  if (_s3Client) return _s3Client;

  const region = process.env.S3_REGION;
  if (!region) {
    throw new Error('S3_REGION environment variable is required');
  }

  const accessKeyId = process.env.S3_ACCESS_KEY_ID;
  const secretAccessKey = process.env.S3_SECRET_ACCESS_KEY;

  _s3Client = new S3Client(
    accessKeyId && secretAccessKey
      ? { region, credentials: { accessKeyId, secretAccessKey } }
      : { region },
  );

  return _s3Client;
}

/** Exposed for testing: reset cached client so env changes take effect. */
export function _resetS3ClientForTest(): void {
  _s3Client = null;
}

export interface BuildObjectKeyInput {
  orgId: string;
  siteId: string;
  /** Must be 'png', 'jpg', or 'jpeg'. */
  extension: string;
}

/**
 * Generates a unique staging object key.
 * Format: `uploads/staging/orgs/<orgId>/sites/<siteId>/<uuid>.<extension>`
 */
export function buildFloorPlanObjectKey({
  orgId,
  siteId,
  extension,
}: BuildObjectKeyInput): string {
  const ext = extension.toLowerCase();
  if (!VALID_EXTENSIONS.has(ext)) {
    throw new Error(
      `Invalid extension "${extension}". Allowed: ${[...VALID_EXTENSIONS].join(', ')}`,
    );
  }
  return `uploads/staging/orgs/${orgId}/sites/${siteId}/${crypto.randomUUID()}.${ext}`;
}

export interface BuildBuildingObjectKeyInput {
  orgId: string;
  buildingId: string;
  /** Must be 'png', 'jpg', or 'jpeg'. */
  extension: string;
}

/**
 * Generates a unique staging object key for a building image.
 * Format: `uploads/staging/orgs/<orgId>/buildings/<buildingId>/<uuid>.<extension>`
 */
export function buildBuildingObjectKey({
  orgId,
  buildingId,
  extension,
}: BuildBuildingObjectKeyInput): string {
  const ext = extension.toLowerCase();
  if (!VALID_EXTENSIONS.has(ext)) {
    throw new Error(
      `Invalid extension "${extension}". Allowed: ${[...VALID_EXTENSIONS].join(', ')}`,
    );
  }
  return `uploads/staging/orgs/${orgId}/buildings/${buildingId}/${crypto.randomUUID()}.${ext}`;
}

export interface PresignPutObjectInput {
  objectKey: string;
  contentType: string;
  contentLength: number;
  /** Desired TTL in seconds. Clamped to ${MAX_PRESIGN_TTL_SECONDS}s max. */
  expiresIn: number;
}

/**
 * Returns a presigned PUT URL for uploading directly to S3.
 * `expiresIn` is clamped to 300 seconds maximum.
 */
export async function presignPutObject({
  objectKey,
  contentType,
  contentLength,
  expiresIn,
}: PresignPutObjectInput): Promise<string> {
  const bucket = process.env.S3_BUCKET_NAME;
  if (!bucket) {
    throw new Error('S3_BUCKET_NAME environment variable is required');
  }

  const clampedTtl = Math.min(expiresIn, MAX_PRESIGN_TTL_SECONDS);

  const command = new PutObjectCommand({
    Bucket: bucket,
    Key: objectKey,
    ContentType: contentType,
    ContentLength: contentLength,
  });

  return getSignedUrl(getS3Client(), command, { expiresIn: clampedTtl });
}

/**
 * Returns S3 object metadata, or `null` if the object does not exist (404).
 * All other errors are re-thrown.
 */
export async function headObject(
  objectKey: string,
): Promise<Record<string, unknown> | null> {
  const bucket = process.env.S3_BUCKET_NAME;
  if (!bucket) {
    throw new Error('S3_BUCKET_NAME environment variable is required');
  }

  try {
    const command = new HeadObjectCommand({ Bucket: bucket, Key: objectKey });
    const result = await getS3Client().send(command);
    return result as unknown as Record<string, unknown>;
  } catch (err) {
    const code =
      err instanceof Error && 'name' in err ? (err as { name: string }).name : '';
    if (code === 'NotFound' || code === 'NoSuchKey') return null;
    throw err;
  }
}

/**
 * Constructs a public URL for an object using the configured base URL.
 * Throws if S3_PUBLIC_BASE_URL is not set.
 */
export function publicUrlFor(objectKey: string): string {
  const base = process.env.S3_PUBLIC_BASE_URL;
  if (!base) {
    throw new Error('S3_PUBLIC_BASE_URL environment variable is required');
  }
  return `${base.replace(/\/$/, '')}/${objectKey}`;
}

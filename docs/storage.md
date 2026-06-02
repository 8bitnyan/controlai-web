# Floor Plan Image Storage

## Overview

Floor plan images are stored in AWS S3 (or any S3-compatible store like Cloudflare R2).
The upload flow is a **presigned-URL two-step**:

1. Browser → `trpc.floorPlan.requestUpload` → server issues a presigned PUT URL (5 min TTL).
2. Browser issues `PUT <uploadUrl>` directly to S3 with the file bytes — the Next.js server never proxies the file.
3. Browser → `trpc.floorPlan.confirmUpload` → server HEAD-checks the object, then creates the `FloorPlan` database row with `imageUrl` set to the public object URL.

This keeps large file bytes off the Next.js server / edge and avoids serverless timeout issues.

---

## Bucket Layout

```
orgs/<orgId>/sites/<siteId>/floor-plans/<uuid>.<ext>
```

Example:

```
orgs/clx1234/sites/clx5678/floor-plans/3e4a8f2b-1234-4abc-8765-abcdef123456.png
```

The `confirmUpload` procedure validates that the submitted `objectKey` starts with the caller's
`orgs/<orgId>/sites/<siteId>/floor-plans/` prefix — cross-site or cross-org object keys are
rejected with `BAD_REQUEST: object key site mismatch`.

---

## Orphan Cleanup

An S3 lifecycle rule should be configured to automatically expire objects in a staging prefix
when the browser completes step 2 (PUT) but never calls `confirmUpload`. The recommended rule:

```
Prefix: orgs/
Tag: UploadStatus = staging   (set by requestUpload via object metadata)
Expiry: 24 hours
```

> Note: the current presigned URL implementation does not yet tag the object. A future
> improvement is to add `x-amz-meta-upload-status: staging` via the presigned URL's
> additional signed headers, then the lifecycle rule can be scoped by tag.
> In the meantime, a time-based prefix filter is sufficient:

```json
{
  "Rules": [
    {
      "ID": "expire-orphaned-floor-plan-uploads",
      "Status": "Enabled",
      "Filter": { "Prefix": "orgs/" },
      "Expiration": { "Days": 1 }
    }
  ]
}
```

---

## Required Environment Variables

| Variable | Required | Description |
|---|---|---|
| `S3_BUCKET` | Yes | S3 bucket name |
| `S3_REGION` | Yes | AWS region (e.g. `ap-northeast-2`) |
| `S3_ACCESS_KEY_ID` | Yes | IAM key with `s3:PutObject` + `s3:HeadObject` |
| `S3_SECRET_ACCESS_KEY` | Yes | IAM secret |
| `S3_PUBLIC_BASE_URL` | Yes | Public base URL for objects (used to build `imageUrl`) |

Set these in `apps/web/.env.local` (never commit real credentials). See `.env.example` for the
commented template.

---

## IAM Policy (Minimum)

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": [
        "s3:PutObject",
        "s3:HeadObject"
      ],
      "Resource": "arn:aws:s3:::YOUR_BUCKET_NAME/orgs/*"
    }
  ]
}
```

---

## Switching to Cloudflare R2

R2 exposes the same S3 API. To switch:

1. Create an R2 bucket in the Cloudflare dashboard.
2. Create an R2 API token with `Object Read & Write` on the bucket.
3. Set:
   - `S3_BUCKET` = bucket name
   - `S3_REGION` = `auto`
   - `S3_ACCESS_KEY_ID` = R2 access key ID
   - `S3_SECRET_ACCESS_KEY` = R2 secret
   - `S3_PUBLIC_BASE_URL` = `https://<account_id>.r2.cloudflarestorage.com/<bucket>` (or your custom R2 public domain)

The `packages/api/src/lib/storage/s3.ts` module reads these env vars and passes them to
`@aws-sdk/client-s3` — no code changes needed.

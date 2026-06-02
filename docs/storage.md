# S3 Storage

ControlAI Web uses Amazon S3 for floor-plan image storage.

## Environment Variables

| Variable | Required | Description |
|---|---|---|
| `S3_BUCKET_NAME` | Yes | Bucket for floor-plan images (staging + permanent) |
| `S3_REGION` | Yes | AWS region of the bucket |
| `S3_ACCESS_KEY_ID` | Yes* | IAM access key — prefer IAM role in production |
| `S3_SECRET_ACCESS_KEY` | Yes* | IAM secret key — prefer IAM role in production |
| `S3_PUBLIC_BASE_URL` | Yes | Public base URL (CDN/S3 host) used to build `imageUrl` from an object key |

\* Not needed when running on ECS/EC2 with an attached IAM instance role that grants the required S3 permissions.

## IAM Permissions

The IAM principal needs the following actions on the bucket:

```json
{
  "Effect": "Allow",
  "Action": ["s3:PutObject", "s3:GetObject", "s3:DeleteObject"],
  "Resource": "arn:aws:s3:::${S3_BUCKET_NAME}/*"
}
```

## Object Layout

```
uploads/staging/<orgId>/<uuid>.<ext>   ← pre-signed PUT target (24 h TTL)
floorplans/<orgId>/<floorPlanId>.<ext> ← permanent objects after confirm
```

## Lifecycle Rule — `uploads/staging/`

Configure an S3 lifecycle rule on the bucket to automatically delete objects
under the `uploads/staging/` prefix after **24 hours**. This prevents
orphaned objects from accumulating when a client uploads a file but never
calls the confirm endpoint.

Example lifecycle rule (AWS Console / Terraform):

```json
{
  "ID": "expire-staging-uploads",
  "Filter": { "Prefix": "uploads/staging/" },
  "Status": "Enabled",
  "Expiration": { "Days": 1 }
}
```

## Pre-signed URL Flow

1. Client calls `floorPlan.requestUpload` tRPC mutation with `siteId`,
   `contentType`, and `sizeBytes`.
2. API generates a pre-signed `PutObject` URL (expires in **3 600 seconds**)
   and returns `{ uploadUrl, objectKey, expiresInSeconds }`.
3. Client PUTs the file directly to S3 — the API server is never in the
   upload data path.
4. Client calls `floorPlan.confirmUpload` with the `objectKey` and image
   metadata. API moves the object from `uploads/staging/` to
   `floorplans/<orgId>/` and creates the `FloorPlan` DB record.

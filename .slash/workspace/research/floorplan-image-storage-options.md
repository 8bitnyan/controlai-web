# Research: Floor Plan Image Storage Options for controlai-web

**Date:** 2026-06-01
**Context:** Next.js 15 (App Router) + Neon Postgres (serverless Prisma) + existing AWS SDK (`@aws-sdk/client-ecs`) + AWS CDK in monorepo.
**Use case:** User-uploaded floor plan / blueprint images (PNG, JPG, up to ~20MB), served to authenticated users, optional future public-read mode.

---

## Comparison Table

| Criteria | **AWS S3** | **Cloudflare R2** | **Vercel Blob** | **UploadThing** | **Supabase Storage** | **MinIO (self-hosted)** |
|---|---|---|---|---|---|---|
| **Setup effort** | Medium — need IAM user, S3 bucket, CORS policy | Medium — create R2 token, bucket, set endpoint | Low — `npx @vercel/blob` + env var, 1-click store in dashboard | Low — install package, define file router, dashboard setup | Low — create bucket in Supabase dashboard, install `@supabase/ssr` | High — Docker compose, persistent volume, reverse proxy |
| **AWS SDK reuse** | **Direct** — already have `@aws-sdk/client-ecs`; add `@aws-sdk/client-s3` + `@aws-sdk/s3-request-presigner` | **Direct** — same S3 SDK, just change endpoint URL to `https://<ACCOUNT>.r2.cloudflarestorage.com` | None needed — uses `@vercel/blob` package | None needed — uses `uploadthing` package | None needed — uses `@supabase/ssr` + `@supabase/supabase-js` | **Direct** — same S3 SDK, endpoint = MinIO URL |
| **Cost at small scale** | ~$0.023/GB storage + ~$0.09/GB egress. Free tier: 5GB (12mo). | **$0.015/GB storage, $0 egress.** Free tier: 10GB forever + 1M Class A ops. | $0.023/GB storage, $0.05/GB transfer. Free: 1GB storage, 10GB transfer. | Free: 2GB storage, 1GB bandwidth. $10/mo = 100GB, $25/mo = 250GB. | Free: 1GB storage, 5GB bandwidth. $25/mo = 100GB storage, 250GB bandwidth. | Infra cost only (VPS ~$5-20/mo). Storage = disk cost. |
| **Presigned URL flow** | Mature — `getSignedUrl(client, command, {expiresIn})`. Fully documented. | Identical to S3 — same `getSignedUrl` API, just different endpoint. | Uses own `put()` with `access: 'private'` — client uploads via `@vercel/blob` generateClientToken. | Automatic — SDK handles presigned URLs + callbacks. No manual URL generation. | Built-in `createSignedUploadUrl()` via Supabase SDK or RLS-protected uploads. | Same as S3 — `getSignedUrl` works identically. |
| **Image transformation** | Via AWS CloudFront + Lambda@Edge, or S3-Triggered Sharp. DIY. | Via Cloudflare Images (separate product, extra cost) or Workers. | Via Vercel Image Optimization (`next/image` built-in). | None built-in — rely on `next/image` on your own domain. | None built-in — rely on `next/image` with remotePatterns config. | DIY via Sharp on the server or `next/image`. |
| **Next.js Image component** | Requires `remotePatterns` config for S3 bucket URL. `sharp` on server. | Requires `remotePatterns` for R2 public URL or custom domain. | **Native** — automatically integrated, no remotePatterns needed for Blob URLs. | Must use `remotePatterns` for UploadThing CDN URLs. | Must use `remotePatterns` for Supabase storage URL. | Must use `remotePatterns` for MinIO endpoint. |
| **Regional latency** | Choose S3 region close to users (e.g., us-east-1). Global via CloudFront. | Cloudflare's global network — edge-cached, low latency worldwide. | Vercel's global cache — Fast Data Transfer from edge regions. | UploadThing CDN via Mux/Catalyst — global delivery. | Supabase regions (us-east-1, eu-west-1, etc.) — no edge cache for storage by default. | Depends on where you host — single region unless you add CDN. |
| **Vendor lock-in** | Medium — S3 API is standard, migration to R2/MinIO is endpoint change. | Low — S3-compatible API, can migrate to S3/MinIO easily. | **High** — proprietary API (`@vercel/blob`), must rewrite to migrate. | **High** — proprietary SDK, file router abstraction, storage on UploadThing infra. | **Medium** — Supabase SDK is open-source but storage URL tied to Supabase project. | **None** — S3 API, full control, can migrate to any S3 provider. |
| **Auth integration** | Presigned URLs + IAM policies. Must track user<->file mapping in DB. | Same as S3 via presigned URLs. | Token-based: `generateClientToken()` with optional expiry. | Middleware-based: auth check before upload allowed. | RLS policies on storage bucket + DB. Natural if already using Supabase Auth. | Presigned URLs + any auth. DB tracks user<->file. |
| **Public-read mode** | Bucket policy with `s3:GetObject` for `Principal: "*"`. | Public bucket setting or custom domain + Cloudflare cache. | Set `access: 'public'` on put. URL is publicly accessible. | Mark files as public. Separate API for private files ($25/mo plan). | Bucket set to public via RLS policy `true`. | Bucket policy + network exposure. |
| **Max file size** | 5GB via single PUT (more via multipart). | ~5GB per upload (limits depend on plan). | 4.5MB via server upload; client uploads support up to ~5GB. | Configurable per file route (e.g., `maxFileSize: "32MB"`). | Free: 50MB. Pro: up to 500GB. | Configurable. |
| **Open-source / self-host path** | Proprietary. Full egress fees at scale. | Proprietary but S3-compatible. Zero egress. | Proprietary. Must rewrite to migrate off. | Open-source SDK, but storage is on their infra. | Open-source (AGPLv3). Can self-host entire Supabase stack. | **Fully open-source** (AGPLv3, repo now archived/enterprise). |

---

## Detailed Analysis

### 1. AWS S3 (+ presigned URLs)

**Why it fits:** You already have `@aws-sdk/client-ecs` and `aws-cdk` in the repo. Adding `@aws-sdk/client-s3` and `@aws-sdk/s3-request-presigner` is minimal overhead. The Neon guide for S3+Postgres is a ready-made reference.

**Setup effort:** Medium. You need to:
- Create an S3 bucket via CDK or console
- Set CORS policy (allow PUT from your domain)
- Create IAM user with restricted `s3:PutObject` / `s3:GetObject` permissions
- Wire env vars

**Cost:** ~$0.023/GB/month for storage. At 20MB x 1000 floor plans = ~20GB = ~$0.46/mo storage. Egress at $0.09/GB — serving a 1MB optimized image 10,000 times = $0.90. **Egress dominates at scale.**

**Presigned URL flow:**
```
Server: GET /api/upload-url?fileName=...&contentType=...
        → getSignedUrl(new PutObjectCommand({Bucket, Key, ContentType}), {expiresIn: 3600})
        → return { signedUrl, publicUrl }
Client: PUT signedUrl with file body
Server: POST /api/confirm-upload { key, userId }
        → INSERT INTO floor_plan_images (user_id, s3_key, url)
```

**Image transformation:** No built-in transform. Must use `next/image` with `remotePatterns` pointing to S3 (or CloudFront). For floor plans, Sharp-based resizing via a Vercel function or Lambda is DIY.

**Verdict:** The "safe default" — proven, well-documented, but egress costs sting at scale and you need to bundle your own transformation pipeline.

---

### 2. Cloudflare R2

**Why it fits:** Same S3 SDK as option 1, just different endpoint. **Zero egress fees** is the killer feature for image-serving apps. If you're serving many floor plan images to users, the bandwidth savings vs S3 are ~$0.09/GB saved.

**Setup effort:** Medium (~15 min):
- Create R2 bucket in Cloudflare dashboard
- Generate R2 API token (Access Key + Secret)
- Set CORS rules
- Use same `@aws-sdk/client-s3` code, just change endpoint:

```typescript
const s3 = new S3Client({
  region: 'auto',
  endpoint: `https://${CLOUDFLARE_ACCOUNT_ID}.r2.cloudflarestorage.com`,
  credentials: { accessKeyId, secretAccessKey },
});
```

**Cost:** $0.015/GB storage + **$0 egress**. Free tier: 10GB storage, 1M Class A ops, 10M Class B ops. At 20GB storage + 10GB/mo egress ≈ $0.30/mo. Compare to S3 ≈ $2.36/mo for same.

**Important notes:**
- Presigned URLs only work on the S3 API endpoint (not on custom domains per [R2 docs](https://developers.cloudflare.com/r2/api/s3/presigned-urls)).
- For public-read mode, use a custom domain (e.g., `assets.yourdomain.com`) + public bucket setting.
- No built-in image transformation. Must use `next/image` + `remotePatterns` or Cloudflare Images (extra cost).
- 403 errors are common from Content-Type signature mismatches — sign headers carefully (per [this 2026 guide](https://heydev.us/blog/r2-presigned-upload-403-nextjs-2026)).

**Verdict:** Best cost/performance ratio for image-heavy apps. Same code as S3, zero egress. The strongest recommendation for a service where images are served to users.

---

### 3. Vercel Blob

**Why it fits:** Tightest Next.js integration. If you deploy on Vercel, Blob is 1-click. The `@vercel/blob` SDK integrates natively with Server Actions and `next/image`.

**Setup effort:** Lowest (~5 min):
- Install `@vercel/blob`
- Create Blob store in Vercel dashboard → get `BLOB_READ_WRITE_TOKEN`
- `vercel env pull` to get token locally

```typescript
import { put } from '@vercel/blob';
const blob = await put(filename, file, { access: 'private', addRandomSuffix: true });
```

**Critical limitation:** Server uploads (via Server Actions) are limited to **4.5MB**. For your ~20MB floor plans, you **must** use [client uploads](https://vercel.com/docs/vercel-blob/client-upload) which use `generateClientToken()` and direct browser-to-blob uploads.

**Cost:** $0.023/GB storage, $0.05/GB transfer. Free: 1GB storage, 10GB transfer. Similar to S3 on storage, but transfer is 40% cheaper than S3 egress.

**Image transformation:** **Best-in-class** — Vercel Image Optimization is built-in. No `remotePatterns` config needed. `next/image` works with Blob URLs out of the box, including WebP/AVIF conversion and resizing.

**Verdict:** Best DX for Next.js-on-Vercel. The 4.5MB server upload limit is a gotcha (requires client uploads for floor plans). Vendor lock-in is real — migrating off means rewriting upload code.

---

### 4. UploadThing

**Why it fits:** Designed as a Next.js-first upload abstraction layer. Type-safe file routers, built-in auth middleware, progress hooks, and automatic presigned URL management.

**Setup effort:** Low (~10 min):
- Create account on uploadthing.com
- Install `uploadthing` + `@uploadthing/react`
- Define a `FileRouter` with validation
- Add route handler
- Use `useUploadThing()` hook on client

```typescript
// app/api/uploadthing/core.ts
const f = createUploadthing();
export const uploadRouter = {
  floorPlan: f({ image: { maxFileSize: '32MB', maxFileCount: 10 } })
    .middleware(async ({ req }) => {
      const session = await auth(req);
      if (!session) throw new UploadThingError('Unauthorized');
      return { userId: session.user.id };
    })
    .onUploadComplete(async ({ metadata, file }) => {
      await db.floorPlan.create({ userId: metadata.userId, url: file.url });
    }),
};
```

**Cost:** Free: 2GB storage, 1GB bandwidth. $10/mo: 100GB. $25/mo: 250GB. For early stage, free tier is enough to start. At scale, $25/mo for 250GB is reasonable but more expensive than R2 raw storage.

**Image transformation:** None built-in. Must use `next/image` with `remotePatterns` pointing to UploadThing's CDN domain.

**Verdict:** Best DX for rapid feature development. The file router + auth middleware pattern is elegant. But vendor lock-in is high — your files live on their S3 infra, and migrating means downloading everything. Best for prototypes and MVPs where speed > cost control.

---

### 5. Supabase Storage

**Why it fits:** Supabase Storage + RLS policies give a natural auth integration if you use Supabase Auth. Since you're on Neon (not Supabase) for Postgres, you'd run Supabase Storage as a separate service — losing the "one platform" benefit.

**Setup effort:** Medium. Would need to:
- Create a Supabase project (only for storage)
- Configure RLS policies for storage bucket
- Install `@supabase/supabase-js`
- Wire presigned URLs or use Supabase SDK upload

**Cost:** $0 for 1GB storage, 5GB bandwidth (free tier). $25/mo for 100GB storage, 250GB bandwidth.

**Critical issue for floor plans:** Free tier has **50MB max file size** per the [Supabase docs](https://supabase.com/docs/guides/storage/uploads/file-limits). This fits your ~20MB requirement (barely). For future-proofing, you'd need Pro ($25/mo) to get up to 500GB/file.

**Image transformation:** None built-in. Use `next/image` with `remotePatterns`.

**Verdict:** Good option if you were already using Supabase stack. For controlai-web (Neon Postgres), adding Supabase just for storage introduces unnecessary complexity. The separate auth system, RLS config, and extra service add overhead without clear benefit over R2 or S3.

---

### 6. MinIO (self-hosted)

**Why it fits:** Full data control, no egress fees, S3 API compatible. Your infra team can manage it.

**Critical 2026 context:** As of April 25, 2026, the `minio/minio` GitHub repo has been [archived](https://productimpossible.com/articles/self-hosted-s3-after-minio). The AGPLv3 license change (2021) and removal of the admin UI from the community edition (May 2025) effectively killed the free self-hosted path. The company continues with $126M in funding but focuses on enterprise customers.

**Alternatives if self-hosting:** [SeaweedFS](https://github.com/seaweedfs/seaweedfs) (Apache 2.0, production-ready), [Garage](https://github.com/deuxfleurs-org/garage) (AGPL v3, lightweight), [RustFS](https://github.com/rustfs/rustfs) (alpha).

**Setup effort for MinIO:** High. Docker compose, persistent volume, nginx reverse proxy with TLS, S3 API path-style configuration (`forcePathStyle: true`). Operational burden of upgrades, backups, monitoring.

**Cost:** Lowest at scale — only infra cost ($5-20/mo VPS + disk). But the operational overhead is non-trivial.

**Verdict:** Premature for early-stage controlai-web. The archived repo + license issues make it risky. If/when you need self-hosting, evaluate SeaweedFS instead. Not recommended for the MVP phase.

---

## Recommendation

### For Early-Stage (MVP → Production): **Cloudflare R2**

The same `@aws-sdk/client-s3` SDK you (almost) already have works with R2 — just point at a different endpoint. You get:

1. **Zero egress fees** — serving floor plan images costs $0 in bandwidth
2. **Generous free tier** — 10GB storage, 1M writes, 10M reads forever
3. **Same code as S3** — minimal cognitive overhead, easy migration path
4. **No vendor lock-in** — change endpoint to S3 or MinIO later
5. **Proven presigned URL ergonomics** — `getSignedUrl` works identically

**Cost estimate at early-stage:** $0/mo (free tier covers 10GB storage + 10M reads).

### For Future Self-Hosting Path: **SeaweedFS** (not MinIO)

When this feature needs to run on your own infrastructure, SeaweedFS (Apache 2.0, production S3 API, single-binary deploy) is the recommended replacement. The S3-compatible endpoint means you change one URL in your config.

---

## Implementation Sketch: Cloudflare R2 + Neon Postgres

### Dependencies to add

```bash
pnpm add @aws-sdk/client-s3 @aws-sdk/s3-request-presigner
```

No change to `@neondatabase/serverless` or Prisma — already present.

### Environment Variables

```env
# .env
CLOUDFLARE_ACCOUNT_ID=your-account-id
R2_ACCESS_KEY_ID=your-access-key
R2_SECRET_ACCESS_KEY=your-secret-key
R2_BUCKET_NAME=controlai-floorplans
R2_PUBLIC_URL=https://assets.controlai.com   # custom domain, optional
DATABASE_URL=postgres://...  # already exists
```

### Prisma Schema (new model)

```prisma
model FloorPlanImage {
  id        String   @id @default(cuid())
  userId    String
  projectId String?
  s3Key     String   @unique   // R2 object key
  url       String             // public URL (stripped of presigned params)
  mimeType  String
  fileSize  Int
  width     Int?
  height    Int?
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  user User @relation(fields: [userId], references: [id])
}
```

### Server Action / API Route: Generate Presigned Upload URL

```typescript
// packages/api/src/floorplans/generate-upload-url.ts
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { env } from '@/env';

const s3 = new S3Client({
  region: 'auto',
  endpoint: `https://${env.CLOUDFLARE_ACCOUNT_ID}.r2.cloudflarestorage.com`,
  credentials: {
    accessKeyId: env.R2_ACCESS_KEY_ID,
    secretAccessKey: env.R2_SECRET_ACCESS_KEY,
  },
});

export async function generateUploadUrl({
  userId,
  fileName,
  contentType,
  fileSize,
}: {
  userId: string;
  fileName: string;
  contentType: string;
  fileSize: number;
}) {
  // enforce your own limits
  if (fileSize > 20 * 1024 * 1024) throw new Error('File too large (max 20MB)');
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(contentType)) {
    throw new Error('Unsupported file type');
  }

  const key = `floorplans/${userId}/${crypto.randomUUID()}-${fileName}`;

  const signedUrl = await getSignedUrl(
    s3,
    new PutObjectCommand({
      Bucket: env.R2_BUCKET_NAME,
      Key: key,
      ContentType: contentType,
    }),
    { expiresIn: 3600 }, // 1 hour
  );

  return { signedUrl, key, publicUrl: `${env.R2_PUBLIC_URL}/${key}` };
}
```

### Client Upload (browser)

```typescript
'use client';

async function uploadFloorPlan(file: File) {
  // 1. Get presigned URL from server
  const res = await fetch('/api/floorplans/upload-url', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fileName: file.name,
      contentType: file.type,
      fileSize: file.size,
    }),
  });
  const { signedUrl, key, publicUrl } = await res.json();

  // 2. Upload directly to R2
  await fetch(signedUrl, {
    method: 'PUT',
    body: file,
    headers: { 'Content-Type': file.type },
  });

  // 3. Confirm in DB
  await fetch('/api/floorplans/confirm', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ key, url: publicUrl, mimeType: file.type, fileSize: file.size }),
  });

  return publicUrl;
}
```

### Serving Images to Authenticated Users

**Option A — Public bucket + custom domain (simplest):**
- Set R2 bucket to public
- Use a custom domain (e.g., `assets.controlai.com`) that proxies through Cloudflare
- Images are accessible at `https://assets.controlai.com/floorplans/{userId}/{uuid}-{filename}`
- Auth check happens at the app layer (your UI controls who can view the page containing the URL)

**Option B — Private bucket + presigned GET URLs (most secure):**
- Bucket stays private
- Generate presigned `GetObject` URLs at request time (1-hour expiry)
- Server validates user owns the image before returning the URL

### Next.js Image Component Config

```typescript
// apps/web/next.config.ts
import type { NextConfig } from 'next';

const config: NextConfig = {
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'assets.controlai.com', // your custom domain
        pathname: '/floorplans/**',
      },
      // fallback for R2 direct endpoint during dev
      {
        protocol: 'https',
        hostname: '*.r2.cloudflarestorage.com',
        pathname: '/**',
      },
    ],
  },
};
```

---

## Decision Matrix Summary

| If you value... | Choose... |
|---|---|
| **Fastest time-to-ship** | Vercel Blob (if on Vercel) or UploadThing |
| **Lowest cost at scale** | Cloudflare R2 (zero egress) |
| **Minimal new dependencies** | AWS S3 (already have SDK + CDK) |
| **Future self-hosting path** | Cloudflare R2 now → SeaweedFS later |
| **Tightest auth integration** | Supabase Storage (if using Supabase Auth) |
| **Maximum control** | MinIO/SeaweedFS self-hosted |

**Bottom-line recommendation: Start with Cloudflare R2.** It reuses your existing AWS SDK pattern, costs $0/mo at small scale, charges $0 egress (critical for image-serving), and the S3-compatible API means zero rewrite if you later move to S3 or self-host.

---

## Sources

- [Neon guide: upload to S3 from Next.js, save in Postgres](https://neon.com/guides/next-upload-aws-s3)
- [Cloudflare R2 presigned URL docs](https://developers.cloudflare.com/r2/api/s3/presigned-urls)
- [Cloudflare R2 S3 API compatibility](https://developers.cloudflare.com/r2/api/s3/api)
- [R2 presigned upload 403 fixes (2026)](https://heydev.us/blog/r2-presigned-upload-403-nextjs-2026)
- [Vercel Blob pricing](https://vercel.com/docs/vercel-blob/usage-and-pricing)
- [Vercel Blob client uploads](https://vercel.com/docs/vercel-blob/client-upload)
- [UploadThing pricing](https://uploadthing.com/pricing)
- [UploadThing + Next.js guide (2026)](https://noqta.tn/en/tutorials/uploadthing-nextjs-file-upload-complete-guide-2026)
- [Supabase file limits](https://supabase.com/docs/guides/storage/uploads/file-limits)
- [Supabase free tier limits 2026](https://automationatlas.io/answers/supabase-free-tier-limits-2026)
- [Self-hosted S3 after MinIO (2026)](https://productimpossible.com/articles/self-hosted-s3-after-minio)
- [SeaweedFS as MinIO alternative](https://akmatori.com/blog/minio-alternatives-2026-comparison)
- [AWS S3 presigned URL + Next.js detailed guide](https://prateeksha.com/blog/nextjs-file-uploads-s3-presigned-urls-server-actions-secure-validation)
- [Next.js remote images config](https://nextjs.org/docs/app/getting-started/images#remote-images)

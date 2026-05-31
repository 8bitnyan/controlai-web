# Research: Next.js 14/15 App Router — Renaming Dynamic Route Folders with Back-compat Redirects

**Date**: 2026-05-30
**Context**: controlai-web, Next.js ^15.1.0, App Router, middleware.ts (not v16 proxy.ts)
**Target rename**: `app/(app)/orgs/[orgId]/projects/[projectId]/site-groups/[siteGroupId]/` → `.../sites/[siteId]/`

---

## Summary

For a route segment rename in Next.js 15 App Router, the recommended approach is a **single `redirects()` entry in `next.config.ts`** using wildcard path matching — this handles 301/308 redirects at the network boundary before any code runs, with zero runtime cost and no middleware overhead. For bulk refactoring `Link` hrefs, use `ast-grep` (structural search/replace) or the Codemod CLI. A middleware-based redirect is only necessary if you need dynamic lookups (e.g., a redirect map in a database) or conditional logic based on headers/cookies.

---

## 1. Recommended Pattern: `redirects()` in next.config.ts

**This is the best choice for your use case.** The `redirects()` function in `next.config.js/ts` runs before middleware and before rendering, uses path-to-regexp matching, and issues a proper 308 (permanent) HTTP redirect that search engines will cache.

### The redirect entry

```ts
// apps/web/next.config.ts
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@controlai-web/api', '@controlai-web/db', '@controlai-web/shared-types'],

  async redirects() {
    return [
      {
        // Match the old path pattern, capturing all dynamic segments and any nested path
        source: '/orgs/:orgId/projects/:projectId/site-groups/:siteGroupId/:path*',
        destination: '/orgs/:orgId/projects/:projectId/sites/:siteGroupId/:path*',
        permanent: true, // Issues a 308 (permanent) redirect
      },
      // Also handle the exact match without trailing path
      {
        source: '/orgs/:orgId/projects/:projectId/site-groups/:siteGroupId',
        destination: '/orgs/:orgId/projects/:projectId/sites/:siteGroupId',
        permanent: true,
      },
    ];
  },
};

export default nextConfig;
```

**Evidence** ([Next.js redirects docs](https://nextjs.org/docs/app/api-reference/config/next-config-js/redirects#wildcard-path-matching)):
> Wildcard path matching — to match a wildcard path you can use `*` after a parameter, for example `/blog/:slug*` will match `/blog/a/b/c/d/hello-world`.

### Key properties

| Property | Value | Meaning |
|----------|-------|---------|
| `source` | `'/orgs/:orgId/projects/:projectId/site-groups/:siteGroupId/:path*'` | Incoming request path pattern. Params prefixed with `:` are captured and available in `destination`. |
| `destination` | `'/orgs/:orgId/projects/:projectId/sites/:siteGroupId/:path*'` | The target URL. Reuses `:orgId`, `:projectId`, `:siteGroupId`, `:path*` from source. |
| `permanent: true` | `true` | Issues a **308 Permanent Redirect** (Next.js doesn't use 301 — 308 preserves the HTTP method across redirects, critical if POST requests ever hit these paths). |
| `statusCode` | n/a | Only needed if you require legacy 301 — use `statusCode: 301` instead of `permanent: true` (but do not mix both). |

**Evidence** ([Next.js redirects API reference](https://nextjs.org/docs/app/api-reference/config/next-config-js/redirects)):
> `permanent: true` will use the 308 status code which instructs clients/search engines to cache the redirect forever... Next.js uses the 307 temporary redirect, and 308 permanent redirect status codes to explicitly preserve the request method used.

### Query parameter passthrough

Query parameters are **automatically forwarded** — when `/orgs/abc/projects/xyz/site-groups/123/devices?page=2` is requested, the client will be redirected to `/orgs/abc/projects/xyz/sites/123/devices?page=2`.

**Evidence** ([Next.js redirects docs](https://nextjs.org/docs/app/api-reference/config/next-config-js/redirects)):
> When a redirect is applied, any query values provided in the request will be passed through to the redirect destination.

---

## 2. Tradeoffs: `redirects()` vs Middleware vs Route Handler

| Approach | Pros | Cons | Best For |
|----------|------|------|----------|
| **`redirects()` in next.config.ts** | ✅ Zero runtime overhead (compiled into Next.js server)<br>✅ Runs before middleware (fastest path)<br>✅ Path-to-regexp pattern matching built-in<br>✅ 308 status SEO-friendly<br>✅ Works with static export | ❌ Limited to 1,024 entries on Vercel<br>❌ Static rules — no runtime conditions | **Your use case** — a single, known pattern rename |
| **`middleware.ts`** | ✅ Dynamic logic (check DB, headers, cookies)<br>✅ Can handle 1000+ redirects via bloom filter<br>✅ No hard limit | ❌ Runs on every matching request (edge runtime cost)<br>❌ Must manually parse and reconstruct paths<br>❌ Can be bypassed if not careful (CVE-2026-44574)<br>❌ Runs *after* `redirects()` | Large redirect maps (1000+), CMS-managed redirects, A/B testing |
| **Route Handler** (`app/api/redirects/route.ts`) | ✅ Can be called from middleware (split pattern)<br>✅ Database-backed | ❌ Extra hop (request + fetch)<br>❌ Only useful as a backend for middleware bloom filter pattern | Bloom filter + scale pattern (1000s of redirects) |
| **`redirect()` in page/action** | ✅ Per-request dynamic control | ❌ Only fires *during* rendering (late redirect)<br>❌ Breaks if old paths are crawled before JS loads | Post-mutation redirects, not for URL structure changes |

**Evidence** ([Next.js redirecting guide](https://nextjs.org/docs/app/guides/redirecting)):
> `redirects` runs **before** Proxy [middleware]... To manage a large number of redirects (1000+), consider creating a custom solution using Proxy.

**Evidence** ([Next.js execution order](https://nextjs.org/docs/pages/building-your-application/routing/middleware)):
> Execution order: 1. headers from next.config.js → 2. redirects from next.config.js → 3. Middleware → 4. beforeFiles rewrites → 5. Filesystem routes → 6. afterFiles rewrites → 7. Dynamic Routes → 8. fallback rewrites

**Security note**: A [CVE-2026-44574](https://github.com/vercel/next.js/security/advisories/GHSA-492v-c6pp-mqqv) was disclosed in May 2026 where specially crafted query parameters can alter dynamic route values seen by the page while leaving the visible path unchanged, potentially bypassing middleware checks. Using `redirects()` in `next.config.ts` (which runs before middleware) avoids this attack surface entirely.

---

## 3. Keeping `[siteGroupId]` URL Parameter Working

### During transition (redirect approach)

With the `redirects()` approach above, the old URL param name `siteGroupId` is mapped to the same position in the new URL path. The **value** (the site ID) is preserved — it's just called `siteGroupId` in old URLs and `siteId` in new URLs.

In the **new folder** `app/(app)/orgs/[orgId]/projects/[projectId]/sites/[siteId]/`, params are accessed as:

```ts
// In the new [siteId]/layout.tsx, [siteId]/page.tsx, etc.
export default async function SiteLayout({
  params,
}: {
  params: Promise<{ orgId: string; projectId: string; siteId: string }>;
}) {
  const { siteId } = await params;
  // ...
}
```

### If middleware must handle the param name

If you have middleware that reads `params.siteGroupId` for some auth/validation check, and you need it to work for BOTH old and new URLs during the transition period, use this pattern:

```ts
// middleware.ts (Next.js 15.x)
import { NextResponse, type NextRequest } from 'next/server';

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Match both old and new URL patterns, extracting the site ID regardless
  const oldPattern = /^\/orgs\/([^\/]+)\/projects\/([^\/]+)\/site-groups\/([^\/]+)/;
  const newPattern = /^\/orgs\/([^\/]+)\/projects\/([^\/]+)\/sites\/([^\/]+)/;

  let siteGroupId: string | null = null;

  const oldMatch = pathname.match(oldPattern);
  const newMatch = pathname.match(newPattern);

  if (oldMatch) {
    siteGroupId = oldMatch[3]; // old path: siteGroupId = the 3rd capture group
  } else if (newMatch) {
    siteGroupId = newMatch[3]; // new path: siteId is at the same position
  }

  if (siteGroupId) {
    // Your existing auth/validation logic using siteGroupId
    // ...
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/orgs/:orgId/projects/:projectId/:path*'],
};
```

### Important: `redirects()` runs BEFORE middleware

Since `redirects()` in next.config.ts runs before middleware, if a user hits the old URL `/orgs/.../site-groups/123`, the redirect will fire FIRST (308 to the new URL), and then middleware will see the NEW URL. So if your middleware only reads from the new path pattern, it will still work — the redirect already converted the URL.

If you want middleware to handle things *before* the redirect (e.g., logging), note that it won't — `redirects()` preempts middleware. Use middleware-only redirects (approach #2) if you need middleware-level interception first.

---

## 4. Bulk-Grep + Safe Refactor of `Link href` and `redirect()` Calls

We found **13+ locations** in `apps/web/` using the old `site-groups/${siteGroupId}` pattern. Here's the systematic refactoring plan:

### 4a. Find all occurrences

```bash
# Find all template literals containing the old pattern
rg -n 'site-groups/\$\{' apps/web/ --type ts --type tsx

# Find all hardcoded strings containing site-groups
rg -n 'site-groups/' apps/web/ --type ts --type tsx
```

### 4b. AST-grep pattern (recommended for safe replacement)

Using `ast-grep` (install: `npm install -g @ast-grep/cli` or `brew install ast-grep`):

```bash
# Dry run first
ast-grep -p 'site-groups/${$GROUP}' -l tsx apps/web/ --dry

# Replace (interactive mode)
ast-grep -p 'site-groups/${$GROUP}' -r 'sites/${$GROUP}' -l tsx apps/web/ --interactive
```

For TS files too:
```bash
ast-grep -p 'site-groups/${$GROUP}' -l ts apps/web/ --interactive -r 'sites/${$GROUP}'
```

**What ast-grep does**: It parses files into an AST and matches the structural pattern `site-groups/${$GROUP}` (where `$GROUP` is a wildcard matching any expression) and replaces it with `sites/${$GROUP}`, preserving the variable. This is safer than regex because it won't match inside commented-out code or strings that happen to contain similar text.

**Evidence** ([ast-grep docs](https://ast-grep.github.io/)):
> ast-grep is a code tool for structural search and replace. It is like syntax-aware grep/sed! You can write code patterns to locate and modify code, based on AST, in thousands of files.

### 4c. Codemod CLI alternative

The [Codemod CLI](https://www.npmjs.com/package/codemod) provides a higher-level framework for multi-step transformations:

```bash
npx codemod init rename-site-groups
# Edit the generated workflow.yaml to use ast-grep rules
```

### 4d. Manual replacements needed (beyond simple string rename)

After the string replacement, you need to **rename the route folder**:

```bash
# Rename the directory
mv apps/web/app/\(app\)/orgs/\[orgId\]/projects/\[projectId\]/site-groups apps/web/app/\(app\)/orgs/\[orgId\]/projects/\[projectId\]/sites

# Then update all param references from siteGroupId to siteId in:
# - layout.tsx (the base path construction)
# - page.tsx
# - All sub-route pages and components
```

Files to update (found in this codebase):

| File | What to change |
|------|---------------|
| `apps/web/app/(app)/orgs/[orgId]/projects/[projectId]/page.tsx` (line 135) | `site-groups/${sg.id}` → `sites/${sg.id}` |
| `apps/web/app/(app)/orgs/[orgId]/projects/[projectId]/site-groups/[siteGroupId]/layout.tsx` (line 42) | Route name + param name |
| `apps/web/components/sites/sites-client.tsx` (line 55) | `site-groups/${siteGroupId}` → `sites/${siteId}` |
| `apps/web/components/devices/devices-client.tsx` (line 121) | Same pattern |
| `apps/web/components/canvas/canvas.tsx` (line 269) | `site-groups/${siteGroupId}` |
| `apps/web/components/gateways/provision-page-client.tsx` (line 31) | back href |
| `apps/web/components/gateways/gateways-client.tsx` (line 126) | Link href |
| `apps/web/components/gateways/register-page-client.tsx` (line 131) | back href |
| `apps/web/components/gateways/gateway-detail-client.tsx` (lines 33–34) | provision/register hrefs |
| 4x route handler pages | `redirect()` calls with old path |

### 4e. Verification checklist

After the rename, verify:

```bash
# No remaining references to old path pattern
rg -n 'site-groups/' apps/web/ --type ts --type tsx
# Should return zero

# TypeScript compiles cleanly
cd apps/web && npx tsc --noEmit

# Dev server starts and routes work
cd apps/web && npx next dev

# Old URLs redirect correctly
curl -I http://localhost:3000/orgs/test/projects/test/site-groups/123/dashboard
# Should return 308 with Location: /orgs/test/projects/test/sites/123/dashboard
```

---

## Consolidated Action Plan

### Phase 1 — Redirect (low risk, deploy first)
1. Add the two `redirects()` entries to `apps/web/next.config.ts`
2. Deploy — old URLs now 308-redirect to new paths

### Phase 2 — Rename folder + refactor (medium risk)
3. Rename `site-groups/` → `sites/` in the filesystem
4. Run ast-grep to bulk-replace `site-groups/${` → `sites/${` in all component files
5. Update param names from `siteGroupId` → `siteId` in all page/layout files
6. Update middleware.ts if it references the old param name
7. Run `tsc --noEmit` to catch type errors
8. Test all routes work

### Phase 3 — Cleanup (optional)
9. After enough time (or via analytics confirming zero old-path traffic), remove the `redirects()` entries
10. But there's no harm keeping them indefinitely

## References

- [Next.js redirects API (next.config.js)](https://nextjs.org/docs/app/api-reference/config/next-config-js/redirects) — official doc
- [Next.js redirecting guide](https://nextjs.org/docs/app/guides/redirecting) — tradeoffs explained
- [Next.js middleware execution order](https://nextjs.org/docs/pages/building-your-application/routing/middleware)
- [ast-grep CLI](https://ast-grep.github.io/) — AST-based code search/replace tool
- [Codemod CLI](https://www.npmjs.com/package/codemod) — codemod framework with ast-grep integration
- [Next.js 15 Middleware Proxy Guide (2026)](https://focusreactive.com/next-js-redirects) — comprehensive redirect comparison
- [CVE-2026-44574](https://github.com/vercel/next.js/security/advisories/GHSA-492v-c6pp-mqqv) — middleware bypass via query param injection (patched in 15.5.16)

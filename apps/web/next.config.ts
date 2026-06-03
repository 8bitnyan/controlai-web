import type { NextConfig } from 'next';

// Allow next/image to serve floor-plan images from the configured S3 public host.
// Derived from S3_PUBLIC_BASE_URL so the allowlist follows the bucket/CDN env config.
const floorPlanImageHost = (() => {
  const base = process.env.S3_PUBLIC_BASE_URL;
  if (!base) return undefined;
  try {
    return new URL(base).hostname;
  } catch {
    return undefined;
  }
})();

const nextConfig: NextConfig = {
  transpilePackages: ['@controlai-web/api', '@controlai-web/db', '@controlai-web/runtime-drivers', '@controlai-web/shared-types'],
  experimental: {},
  images: {
    remotePatterns: floorPlanImageHost
      ? [{ protocol: 'https', hostname: floorPlanImageHost }]
      : [],
  },
  async redirects() {
    return [
      // Rename-site hierarchy canonicalization per openspec/changes/rename-site-hierarchy-ui/design.md
      // Decision 1: permanently redirect legacy /site-groups paths to /sites while preserving captured params.
      {
        source: '/orgs/:orgId/projects/:projectId/site-groups/:siteGroupId',
        destination: '/orgs/:orgId/projects/:projectId/sites/:siteGroupId',
        permanent: true,
      },
      {
        source: '/orgs/:orgId/projects/:projectId/site-groups/:siteGroupId/:path*',
        destination: '/orgs/:orgId/projects/:projectId/sites/:siteGroupId/:path*',
        permanent: true,
      },
    ];
  },
};

export default nextConfig;

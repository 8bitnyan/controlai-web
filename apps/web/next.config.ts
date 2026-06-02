import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@controlai-web/api', '@controlai-web/db', '@controlai-web/runtime-drivers', '@controlai-web/shared-types'],
  experimental: {},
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

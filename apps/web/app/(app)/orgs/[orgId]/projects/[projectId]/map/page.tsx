import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth-server';
import { prisma } from '@controlai-web/db';
import { NaverMapsProvider } from '@/components/providers/navermaps-provider';
import { ProjectMapView } from '@/components/sites/project-map-view';
import type { ProjectSite } from '@/components/sites/project-map-view';

interface PageProps {
  params: Promise<{
    orgId: string;
    projectId: string;
  }>;
}

export const metadata = {
  title: 'Project Map',
};

export default async function ProjectMapPage({ params }: PageProps) {
  const { orgId, projectId } = await params;

  const session = await getSession();
  if (!session?.user) redirect('/sign-in');

  const membership = await prisma.organizationMember.findUnique({
    where: { orgId_userId: { orgId, userId: session.user.id } },
  });
  if (!membership) redirect(`/orgs/${orgId}/projects`);

  const project = await prisma.project.findFirst({
    where: { id: projectId, orgId },
  });
  if (!project) redirect(`/orgs/${orgId}/projects`);

  // Load all sites for this project, with device counts
  const sites = await prisma.site.findMany({
    where: { projectId, project: { orgId } },
    include: {
      _count: {
        select: { devices: true },
      },
    },
    orderBy: { createdAt: 'asc' },
  });

  const mapSites: ProjectSite[] = sites.map((site) => ({
    id: site.id,
    name: site.name,
    latitude: (site as any).latitude ?? null,
    longitude: (site as any).longitude ?? null,
    address: (site as any).address ?? null,
    deviceCount: site._count.devices,
    onlineCount: 0, // MVP: no SSE streaming on project map; static snapshot
    offlineCount: site._count.devices,
  }));

  return (
    <div className="flex flex-col h-full">
      {/* Page header */}
      <div className="px-6 py-4 border-b bg-background shrink-0">
        <h1 className="text-xl font-bold">{project.name} — Site Map</h1>
        <p className="text-sm text-muted-foreground mt-0.5">
          Geographic overview of all sites in this project.
        </p>
      </div>

      {/* Map content */}
      <div className="flex-1 overflow-hidden">
        <NaverMapsProvider>
          <ProjectMapView
            orgId={orgId}
            projectId={projectId}
            sites={mapSites}
            className="h-full"
          />
        </NaverMapsProvider>
      </div>
    </div>
  );
}

import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth-server';
import { prisma } from '@controlai-web/db';
import { DashboardGrid } from '@/components/dashboard/dashboard-grid';

interface Props {
  params: Promise<{
    orgId: string;
    projectId: string;
    siteId: string;
  }>;
}

export default async function DashboardPage({ params }: Props) {
  const { orgId, projectId, siteId } = await params;

  const session = await getSession();
  if (!session?.user) redirect('/sign-in');

  // Verify membership and get org role
  const membership = await prisma.organizationMember.findUnique({
    where: { orgId_userId: { orgId, userId: session.user.id } },
  });
  if (!membership) redirect(`/orgs/${orgId}/projects`);

  const isReadOnly = membership.role === 'MEMBER';

  // Get Site + related Project + Instance
  const site = await prisma.site.findFirst({
    where: { id: siteId, project: { orgId } },
    include: {
      project: { include: { instance: true } },
    },
  });
  if (!site) redirect(`/orgs/${orgId}/projects/${projectId}`);

  const instanceId = site.project.instanceId;

  return (
    <div className="p-6">
      <DashboardGrid
        orgId={orgId}
        siteGroupId={siteId}
        instanceId={instanceId}
        siteId={siteId}
        isReadOnly={isReadOnly}
      />
    </div>
  );
}

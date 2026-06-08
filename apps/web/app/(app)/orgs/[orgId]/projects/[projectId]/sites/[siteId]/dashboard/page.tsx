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

  // Verify site exists within this org/project
  const site = await prisma.site.findFirst({
    where: { id: siteId, project: { orgId } },
  });
  if (!site) redirect(`/orgs/${orgId}/projects/${projectId}`);

  return (
    <div className="p-6">
      <DashboardGrid
        orgId={orgId}
        siteGroupId={siteId}
        isReadOnly={isReadOnly}
      />
    </div>
  );
}

import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth-server';
import { prisma } from '@controlai-web/db';
import { DevicesClient } from '@/components/devices/devices-client';

interface Props {
  params: Promise<{ orgId: string; projectId: string; siteId: string }>;
}

export default async function DevicesPage({ params }: Props) {
  const { orgId, projectId, siteId } = await params;
  const session = await getSession();
  if (!session?.user) redirect('/sign-in');

  const membership = await prisma.organizationMember.findUnique({
    where: { orgId_userId: { orgId, userId: session.user.id } },
  });
  if (!membership) redirect(`/orgs/${orgId}/projects`);

  const site = await prisma.site.findFirst({
    where: { id: siteId, project: { orgId } },
  });
  if (!site) redirect(`/orgs/${orgId}/projects/${projectId}`);

  return (
    <div className="p-6 space-y-4">
      <DevicesClient orgId={orgId} projectId={projectId} siteGroupId={siteId} />
    </div>
  );
}

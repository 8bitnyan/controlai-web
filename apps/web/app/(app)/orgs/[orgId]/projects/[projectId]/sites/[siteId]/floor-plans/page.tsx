import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import { getSession } from '@/lib/auth-server';
import { prisma } from '@controlai-web/db';
import { FloorPlansIndexClient } from './floor-plans-index-client';

interface PageProps {
  params: Promise<{
    orgId: string;
    projectId: string;
    siteId: string;
  }>;
}

export const metadata = {
  title: 'Floor Plans',
};

export default async function FloorPlansIndexPage({ params }: PageProps) {
  const { orgId, projectId, siteId } = await params;

  const session = await getSession();
  if (!session?.user) redirect('/sign-in');

  const membership = await prisma.organizationMember.findUnique({
    where: { orgId_userId: { orgId, userId: session.user.id } },
  });
  if (!membership) redirect(`/orgs/${orgId}/projects`);

  const site = await prisma.site.findFirst({
    where: { id: siteId, project: { orgId } },
    include: { project: true },
  });
  if (!site) redirect(`/orgs/${orgId}/projects/${projectId}`);

  return (
    <Suspense fallback={<div className="flex h-full items-center justify-center text-muted-foreground text-sm">Loading...</div>}>
      <FloorPlansIndexClient
        orgId={orgId}
        projectId={projectId}
        siteId={siteId}
        siteName={site.name}
      />
    </Suspense>
  );
}

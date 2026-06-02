import { redirect, notFound } from 'next/navigation';
import { getSession } from '@/lib/auth-server';
import { prisma } from '@controlai-web/db';
import { FloorPlanEditorWrapper } from './floor-plan-editor-wrapper';

interface PageProps {
  params: Promise<{
    orgId: string;
    projectId: string;
    siteId: string;
    floorPlanId: string;
  }>;
}

export async function generateMetadata({ params }: PageProps) {
  const { floorPlanId } = await params;
  const fp = await (prisma as any).floorPlan.findUnique({
    where: { id: floorPlanId },
    select: { name: true },
  });
  return { title: fp?.name ?? 'Floor Plan' };
}

export default async function FloorPlanEditorPage({ params }: PageProps) {
  const { orgId, projectId, siteId, floorPlanId } = await params;

  const session = await getSession();
  if (!session?.user) redirect('/sign-in');

  const membership = await prisma.organizationMember.findUnique({
    where: { orgId_userId: { orgId, userId: session.user.id } },
  });
  if (!membership) redirect(`/orgs/${orgId}/projects`);

  // Load floor plan and verify site/org access
  const fp = await (prisma as any).floorPlan.findUnique({
    where: { id: floorPlanId },
    include: { site: { include: { project: true } } },
  });

  if (!fp || fp.site.id !== siteId || fp.site.project.orgId !== orgId) {
    notFound();
  }

  return (
    <div className="h-full">
      <FloorPlanEditorWrapper
        orgId={orgId}
        siteId={siteId}
        floorPlanId={floorPlanId}
        floorPlan={{
          id: fp.id,
          name: fp.name,
          imageUrl: fp.imageUrl,
          imageWidth: fp.imageWidth,
          imageHeight: fp.imageHeight,
        }}
      />
    </div>
  );
}

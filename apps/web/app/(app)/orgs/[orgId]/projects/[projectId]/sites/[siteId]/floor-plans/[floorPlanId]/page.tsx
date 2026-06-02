import '@xyflow/react/dist/style.css';

import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import { prisma } from '@controlai-web/db';
import { FloorPlanEditor } from '@/components/floor-plans/floor-plan-editor';

interface Props {
  params: Promise<{
    orgId: string;
    projectId: string;
    siteId: string;
    floorPlanId: string;
  }>;
}

export default async function FloorPlanEditorPage({ params }: Props) {
  const { orgId, projectId, siteId, floorPlanId } = await params;

  // Fetch the floor plan; auth is handled by the site layout.
  // The cast is required because the generated PrismaClient type may not yet
  // reflect the FloorPlan model in all consuming packages.
  const floorPlanRepo = (
    prisma as unknown as {
      floorPlan: {
        findFirst: (args: {
          where: { id: string; siteId: string; site: { project: { orgId: string } } };
        }) => Promise<{
          id: string;
          name: string;
          imageUrl: string | null;
          imageWidth: number | null;
          imageHeight: number | null;
        } | null>;
      };
    }
  ).floorPlan;

  const floorPlan = await floorPlanRepo.findFirst({
    where: { id: floorPlanId, siteId, site: { project: { orgId } } },
  });

  if (!floorPlan) {
    redirect(`/orgs/${orgId}/projects/${projectId}/sites/${siteId}/floor-plans`);
  }

  return (
    <div className="flex flex-1 flex-col overflow-hidden" style={{ height: 'calc(100vh - 9rem)' }}>
      <Suspense
        fallback={
          <div className="flex flex-1 items-center justify-center text-muted-foreground">
            Loading floor plan…
          </div>
        }
      >
        <FloorPlanEditor
          orgId={orgId}
          siteId={siteId}
          floorPlan={{
            id: floorPlan.id,
            imageUrl: floorPlan.imageUrl,
            imageWidth: floorPlan.imageWidth,
            imageHeight: floorPlan.imageHeight,
          }}
        />
      </Suspense>
    </div>
  );
}

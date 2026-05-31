import { ReactFlowProvider } from '@xyflow/react';
import { Suspense } from 'react';
import { Canvas } from '@/components/canvas/canvas';

interface Props {
  params: Promise<{
    orgId: string;
    projectId: string;
    siteId: string;
  }>;
}

export default async function SiteGroupCanvasPage({ params }: Props) {
  const { orgId, projectId, siteId } = await params;

  return (
    <div className="flex flex-1 flex-col overflow-hidden" style={{ height: 'calc(100vh - 9rem)' }}>
      <ReactFlowProvider key={siteId}>
        <Suspense fallback={<div className="flex flex-1 items-center justify-center text-muted-foreground">Loading canvas…</div>}>
          <Canvas
            key={siteId}
            orgId={orgId}
            projectId={projectId}
            siteGroupId={siteId}
          />
        </Suspense>
      </ReactFlowProvider>
    </div>
  );
}

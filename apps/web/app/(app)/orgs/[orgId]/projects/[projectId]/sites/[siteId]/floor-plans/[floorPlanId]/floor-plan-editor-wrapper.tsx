'use client';

import { ReactFlowProvider } from '@xyflow/react';
import { FloorPlanEditor } from '@/components/floor-plans/floor-plan-editor';

interface Props {
  orgId: string;
  siteId: string;
  floorPlanId: string;
  floorPlan: {
    id: string;
    name: string;
    imageUrl?: string | null;
    imageWidth?: number | null;
    imageHeight?: number | null;
  };
}

/**
 * Client boundary for the floor plan editor.
 * Wraps in ReactFlowProvider so the editor can use useViewport() and
 * other xyflow hooks that require the provider context.
 */
export function FloorPlanEditorWrapper({ orgId, siteId, floorPlanId, floorPlan }: Props) {
  return (
    <ReactFlowProvider>
      <div className="flex h-full w-full overflow-hidden">
        <FloorPlanEditor
          orgId={orgId}
          siteId={siteId}
          floorPlanId={floorPlanId}
          floorPlan={floorPlan}
        />
      </div>
    </ReactFlowProvider>
  );
}

'use client';

import React, { useState } from 'react';
import { MapIcon, PlusIcon } from 'lucide-react';
import { trpc } from '@/lib/trpc/client';
import { FloorPlanThumbnail } from '@/components/floor-plans/floor-plan-thumbnail';
import { FloorPlanUploader } from '@/components/floor-plans/floor-plan-uploader';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

interface Props {
  params: Promise<{ orgId: string; projectId: string; siteId: string }>;
}

// Next 15: params is a Promise — unwrap with React.use() inside a client component.
export default function FloorPlansPage({ params }: Props) {
  const { orgId, projectId, siteId } = React.use(params);

  const utils = trpc.useUtils();
  const { data: floorPlans = [], isLoading } = trpc.floorPlan.list.useQuery({ orgId, siteId });

  const [dialogOpen, setDialogOpen] = useState(false);

  function handleUploadSuccess() {
    utils.floorPlan.list.invalidate({ orgId, siteId });
    setDialogOpen(false);
  }

  return (
    <div className="p-6 space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold">Floor Plans</h2>
          <p className="text-sm text-muted-foreground mt-0.5">
            Upload and manage floor plans for this site.
          </p>
        </div>
        <Button size="sm" onClick={() => setDialogOpen(true)}>
          <PlusIcon className="h-4 w-4 mr-1.5" />
          Add Floor Plan
        </Button>
      </div>

      {/* Upload dialog — single instance, controlled */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Add Floor Plan</DialogTitle>
          </DialogHeader>
          <FloorPlanUploader orgId={orgId} siteId={siteId} onSuccess={handleUploadSuccess} />
        </DialogContent>
      </Dialog>

      {/* Grid / loading / empty */}
      {isLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="aspect-video rounded-lg bg-muted/40 animate-pulse" />
          ))}
        </div>
      ) : floorPlans.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-24 text-center gap-4">
          <div className="rounded-full bg-muted p-4">
            <MapIcon className="h-8 w-8 text-muted-foreground" />
          </div>
          <div>
            <p className="font-medium text-sm">No floor plans yet</p>
            <p className="text-sm text-muted-foreground mt-1">
              Add a floor plan to start placing devices.
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={() => setDialogOpen(true)}>
            <PlusIcon className="h-4 w-4 mr-1.5" />
            Add Floor Plan
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {(floorPlans as Array<{ id: string; name: string; kind: string; imageUrl: string | null; updatedAt: Date }>).map((fp) => (
            <FloorPlanThumbnail
              key={fp.id}
              id={fp.id}
              name={fp.name}
              kind={fp.kind as 'PLAN' | 'SECTION' | 'ELEVATION' | 'OTHER'}
              imageUrl={fp.imageUrl ?? null}
              updatedAt={fp.updatedAt}
              placementCount={0}
              orgId={orgId}
              projectId={projectId}
              siteId={siteId}
            />
          ))}
        </div>
      )}
    </div>
  );
}

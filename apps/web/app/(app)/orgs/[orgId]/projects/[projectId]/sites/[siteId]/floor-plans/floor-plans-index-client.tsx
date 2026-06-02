'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { trpc } from '@/lib/trpc/client';
import { FloorPlanThumbnail } from '@/components/floor-plans/floor-plan-thumbnail';
import { FloorPlanUploader } from '@/components/floor-plans/floor-plan-uploader';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Plus, MapPin } from 'lucide-react';

interface Props {
  orgId: string;
  projectId: string;
  siteId: string;
  siteName: string;
}

export function FloorPlansIndexClient({ orgId, projectId, siteId, siteName }: Props) {
  const router = useRouter();
  const [uploaderOpen, setUploaderOpen] = useState(false);

  const { data: floorPlans = [], isLoading } = trpc.floorPlan.list.useQuery({
    orgId,
    siteId,
  });

  const utils = trpc.useUtils();

  function handleUploadSuccess(floorPlanId: string) {
    setUploaderOpen(false);
    void utils.floorPlan.list.invalidate({ orgId, siteId });
    router.push(`/orgs/${orgId}/projects/${projectId}/sites/${siteId}/floor-plans/${floorPlanId}`);
  }

  if (isLoading) {
    return (
      <div className="flex h-full items-center justify-center text-muted-foreground text-sm">
        Loading floor plans…
      </div>
    );
  }

  return (
    <div className="p-6 flex flex-col gap-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Floor Plans</h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            {siteName} — image-based layouts with live device placement
          </p>
        </div>
        <Button onClick={() => setUploaderOpen(true)} className="gap-1.5">
          <Plus className="h-4 w-4" aria-hidden />
          Upload Floor Plan
        </Button>
      </div>

      {/* Empty state */}
      {floorPlans.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed py-20 gap-4 text-center">
          <MapPin className="h-12 w-12 text-muted-foreground/50" aria-hidden />
          <div>
            <p className="font-semibold text-lg">No floor plans yet</p>
            <p className="text-sm text-muted-foreground mt-1">
              Upload a PNG or JPG blueprint to start placing devices on your site layout.
            </p>
          </div>
          <Button onClick={() => setUploaderOpen(true)} size="lg" className="gap-2 mt-2">
            <Plus className="h-5 w-5" aria-hidden />
            Upload your first floor plan
          </Button>
        </div>
      ) : (
        /* Thumbnail grid */
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {(floorPlans as Array<{
            id: string;
            name: string;
            kind: 'PLAN' | 'SECTION' | 'ELEVATION' | 'OTHER';
            imageUrl?: string | null;
            imageWidth?: number | null;
            imageHeight?: number | null;
            updatedAt: string | Date;
            _count?: { placements: number };
          }>).map((fp) => (
            <FloorPlanThumbnail
              key={fp.id}
              floorPlan={fp}
              href={`/orgs/${orgId}/projects/${projectId}/sites/${siteId}/floor-plans/${fp.id}`}
            />
          ))}
          {/* Add another card */}
          <button
            onClick={() => setUploaderOpen(true)}
            className="flex h-full min-h-[200px] flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed text-muted-foreground/60 hover:text-muted-foreground hover:border-muted-foreground/40 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label="Upload a new floor plan"
          >
            <Plus className="h-8 w-8" aria-hidden />
            <span className="text-sm">Add floor plan</span>
          </button>
        </div>
      )}

      {/* Upload dialog */}
      <Dialog open={uploaderOpen} onOpenChange={setUploaderOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Upload Floor Plan</DialogTitle>
            <DialogDescription>
              Upload a PNG or JPG image. Layouts will scale to match the original proportions.
            </DialogDescription>
          </DialogHeader>
          <FloorPlanUploader
            orgId={orgId}
            siteId={siteId}
            onSuccess={handleUploadSuccess}
            onCancel={() => setUploaderOpen(false)}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}

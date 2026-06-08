'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  Building2,
  ImageIcon,
  Layers,
  MapPin,
  PlusIcon,
  Trash2,
} from 'lucide-react';
import { trpc } from '@/lib/trpc/client';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { toast } from '@/components/ui/use-toast';
import { NaverMapsProvider } from '@/components/providers/navermaps-provider';
import { SiteLocationPicker, type LocationValue } from '@/components/sites/site-location-picker';
import { BuildingFloorMap } from '@/components/buildings/building-floor-map';
import { BuildingUploader } from '@/components/buildings/building-uploader';
import { ReplaceBuildingImageButton } from '@/components/buildings/replace-building-image-button';
import { FloorPlanUploader } from '@/components/floor-plans/floor-plan-uploader';
import { NaverMap, type MapMarker } from '@/components/maps/naver-map';

interface Props {
  params: Promise<{
    orgId: string;
    projectId: string;
    siteId: string;
    buildingId: string;
  }>;
}

/** Shape of a floor returned by building.get (floorPlans include). */
interface FloorItem {
  id: string;
  name: string;
  pinX: number | null;
  pinY: number | null;
  level: number | null;
}

/** Shape of the building returned by building.get. */
interface BuildingDetail {
  id: string;
  name: string;
  imageUrl: string | null;
  imageWidth: number | null;
  imageHeight: number | null;
  latitude: number | null;
  longitude: number | null;
  floorPlans: FloorItem[];
}

export default function BuildingDetailPage({ params }: Props) {
  const { orgId, projectId, siteId, buildingId } = React.use(params);
  const router = useRouter();
  const utils = trpc.useUtils();

  const { data: rawBuilding, isLoading } = trpc.building.get.useQuery({ orgId, buildingId });

  const [addFloorOpen, setAddFloorOpen] = useState(false);
  const [uploadImageOpen, setUploadImageOpen] = useState(false);
  const [setLocationOpen, setSetLocationOpen] = useState(false);
  const [locationValue, setLocationValue] = useState<LocationValue | null>(null);
  const [deleteBuildingOpen, setDeleteBuildingOpen] = useState(false);
  const [floorToDelete, setFloorToDelete] = useState<FloorItem | null>(null);

  const deleteBuilding = trpc.building.delete.useMutation({
    onSuccess: () => {
      utils.building.list.invalidate({ orgId, siteId });
      utils.floorPlan.list.invalidate({ orgId, siteId });
      toast({ title: 'Building deleted. Its floors were kept as standalone plans.' });
      router.push(
        `/orgs/${orgId}/projects/${projectId}/sites/${siteId}/floor-plans`,
      );
    },
    onError: (err) => {
      toast({ variant: 'destructive', title: 'Failed to delete building', description: err.message });
    },
  });

  const deleteFloor = trpc.floorPlan.delete.useMutation({
    onSuccess: () => {
      utils.building.get.invalidate({ orgId, buildingId });
      setFloorToDelete(null);
      toast({ title: 'Floor deleted.' });
    },
    onError: (err) => {
      toast({ variant: 'destructive', title: 'Failed to delete floor', description: err.message });
    },
  });

  const setBuildingPin = trpc.floorPlan.setBuildingPin.useMutation({
    onSuccess: () => {
      utils.building.get.invalidate({ orgId, buildingId });
    },
    onError: (err) => {
      toast({ variant: 'destructive', title: 'Failed to pin floor', description: err.message });
    },
  });

  const setLocation = trpc.building.setLocation.useMutation({
    onSuccess: () => {
      utils.building.get.invalidate({ orgId, buildingId });
      utils.building.list.invalidate({ orgId, siteId });
      setSetLocationOpen(false);
      toast({ title: 'Building location updated.' });
    },
    onError: (err) => {
      toast({ variant: 'destructive', title: 'Failed to set location', description: err.message });
    },
  });

  function handleSetLocationSubmit() {
    setLocation.mutate({
      orgId,
      buildingId,
      latitude: locationValue?.latitude ?? null,
      longitude: locationValue?.longitude ?? null,
    });
  }

  function handleClearLocation() {
    setLocation.mutate({ orgId, buildingId, latitude: null, longitude: null });
  }

  function handleFloorAdded() {
    utils.building.get.invalidate({ orgId, buildingId });
    setAddFloorOpen(false);
    toast({ title: 'Floor added to building.' });
  }

  function handleImageUploaded() {
    utils.building.get.invalidate({ orgId, buildingId });
    setUploadImageOpen(false);
  }

  function handleImageReplaced() {
    utils.building.get.invalidate({ orgId, buildingId });
  }

  function handlePinUpdated() {
    utils.building.get.invalidate({ orgId, buildingId });
  }

  if (isLoading || !rawBuilding) {
    return (
      <div className="p-6 space-y-4 animate-pulse">
        <div className="h-8 bg-muted rounded w-48" />
        <div className="h-64 bg-muted rounded" />
      </div>
    );
  }

  // Cast through unknown to our typed interface — the router returns the full row
  // via Prisma include; the `AnyPrisma` accessor in the router loses inference but
  // the shape is correct at runtime.
  const building = rawBuilding as unknown as BuildingDetail;
  const floors: FloorItem[] = building.floorPlans ?? [];
  const isPlaced = building.latitude != null && building.longitude != null;

  // Build map marker for building location display
  const buildingMarker: MapMarker | null =
    isPlaced
      ? {
          id: 'building-pin',
          lat: building.latitude!,
          lng: building.longitude!,
          content: `<div style="background:#16a34a;color:#fff;border-radius:6px;padding:3px 8px;font-size:11px;font-weight:700;border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.3);">🏢 ${building.name}</div>`,
          title: building.name,
          draggable: false,
        }
      : null;

  return (
    <NaverMapsProvider>
      <div className="flex flex-col h-full overflow-hidden">
        <div className="flex-1 overflow-y-auto">
          <div className="p-6 space-y-6 max-w-5xl mx-auto">
            {/* Back + header */}
            <div className="flex items-start gap-4">
              <Button
                variant="ghost"
                size="icon"
                onClick={() =>
                  router.push(
                    `/orgs/${orgId}/projects/${projectId}/sites/${siteId}/floor-plans`,
                  )
                }
                aria-label="Back to Plans"
                className="mt-0.5 shrink-0"
              >
                <ArrowLeft className="h-4 w-4" />
              </Button>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-xl font-bold truncate">{building.name}</h2>
                  {isPlaced && (
                    <Badge variant="secondary" className="text-xs gap-1">
                      <MapPin className="h-3 w-3" aria-hidden />
                      Placed on map
                    </Badge>
                  )}
                </div>
                <p className="text-sm text-muted-foreground mt-0.5">
                  {floors.length === 0
                    ? 'No floors yet'
                    : `${floors.length} floor${floors.length !== 1 ? 's' : ''}`}
                </p>
              </div>
              {/* Actions */}
              <div className="flex items-center gap-2 flex-wrap shrink-0">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setLocationValue(
                      building.latitude != null && building.longitude != null
                        ? { latitude: building.latitude, longitude: building.longitude }
                        : null,
                    );
                    setSetLocationOpen(true);
                  }}
                  aria-label="Set building location on map"
                >
                  <MapPin className="h-4 w-4 mr-1.5" />
                  {isPlaced ? 'Edit Location' : 'Set Location'}
                </Button>
                {isPlaced && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={handleClearLocation}
                    disabled={setLocation.isPending}
                    aria-label="Remove building from map"
                    className="text-destructive hover:text-destructive"
                  >
                    Remove from map
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setDeleteBuildingOpen(true)}
                  disabled={deleteBuilding.isPending}
                  aria-label="Delete this building"
                  className="text-destructive hover:text-destructive border-destructive/40 hover:bg-destructive/10"
                >
                  <Trash2 className="h-4 w-4 mr-1.5" aria-hidden />
                  Delete Building
                </Button>
              </div>
            </div>

            {/* Two-column layout: building map + floor map */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Left: Building image / floor pin map */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold flex items-center gap-1.5">
                    <Layers className="h-4 w-4 text-muted-foreground" aria-hidden />
                    Floor Pins
                  </h3>
                  <div className="flex items-center gap-2">
                    {building.imageUrl ? (
                      <ReplaceBuildingImageButton
                        orgId={orgId}
                        buildingId={buildingId}
                        buildingName={building.name}
                        onSuccess={handleImageReplaced}
                      />
                    ) : null}
                    <Button
                      size="sm"
                      onClick={() => setAddFloorOpen(true)}
                      aria-label="Add floor to building"
                    >
                      <PlusIcon className="h-4 w-4 mr-1.5" />
                      Add Floor
                    </Button>
                  </div>
                </div>

                <BuildingFloorMap
                  orgId={orgId}
                  siteId={siteId}
                  projectId={projectId}
                  buildingId={buildingId}
                  imageUrl={building.imageUrl}
                  imageWidth={building.imageWidth}
                  imageHeight={building.imageHeight}
                  floors={floors.map((fp) => ({
                    id: fp.id,
                    name: fp.name,
                    pinX: fp.pinX,
                    pinY: fp.pinY,
                    level: fp.level,
                  }))}
                  onPinUpdated={handlePinUpdated}
                  className="min-h-64"
                />

                {/* No image — upload prompt */}
                {!building.imageUrl && (
                  <Button
                    variant="outline"
                    onClick={() => setUploadImageOpen(true)}
                    className="w-full gap-2"
                  >
                    <ImageIcon className="h-4 w-4" aria-hidden />
                    Upload Building Image
                  </Button>
                )}
              </div>

              {/* Right: Geo location minimap + floor list */}
              <div className="space-y-3">
                {/* Geo location minimap */}
                <h3 className="text-sm font-semibold flex items-center gap-1.5">
                  <MapPin className="h-4 w-4 text-muted-foreground" aria-hidden />
                  Site Map Location
                </h3>
                <div className="h-48 rounded-xl overflow-hidden border border-border bg-muted/10">
                  {isPlaced ? (
                    <NaverMap
                      center={{ lat: building.latitude!, lng: building.longitude! }}
                      zoom={15}
                      markers={buildingMarker ? [buildingMarker] : []}
                      className="h-full w-full"
                    />
                  ) : (
                    <div className="flex flex-col items-center justify-center h-full gap-2 text-muted-foreground">
                      <MapPin className="h-6 w-6 opacity-40" aria-hidden />
                      <p className="text-xs text-center px-4">
                        No location set. Use &quot;Set Location&quot; to pin this building on the site map.
                      </p>
                    </div>
                  )}
                </div>

                {/* Floor list */}
                <h3 className="text-sm font-semibold flex items-center gap-2">
                  Floors
                  {floors.filter((f) => f.pinX == null || f.pinY == null).length > 0 && (
                    <span className="text-xs font-normal text-muted-foreground">
                      · {floors.filter((f) => f.pinX == null || f.pinY == null).length} unplaced
                    </span>
                  )}
                </h3>
                {floors.length === 0 ? (
                  <div className="flex flex-col items-center gap-2 py-8 text-center text-muted-foreground border-2 border-dashed rounded-xl">
                    <Building2 className="h-8 w-8 opacity-30" aria-hidden />
                    <p className="text-sm">No floors yet</p>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setAddFloorOpen(true)}
                    >
                      <PlusIcon className="h-4 w-4 mr-1" />
                      Add Floor
                    </Button>
                  </div>
                ) : (
                  <ul className="space-y-1" aria-label="Floors of this building">
                    {floors.map((fp) => {
                      const isUnplaced = fp.pinX == null || fp.pinY == null;
                      return (
                        <li
                          key={fp.id}
                          draggable={isUnplaced}
                          onDragStart={
                            isUnplaced
                              ? (e) => {
                                  e.dataTransfer.setData('application/floor-plan-id', fp.id);
                                  e.dataTransfer.effectAllowed = 'move';
                                }
                              : undefined
                          }
                          aria-label={
                            isUnplaced
                              ? `${fp.name} — drag onto building image to place`
                              : undefined
                          }
                          className={`flex items-center gap-1 rounded-lg hover:bg-accent transition-colors group ${isUnplaced ? 'cursor-grab active:cursor-grabbing' : ''}`}
                        >
                          <button
                            type="button"
                            className="flex-1 min-w-0 flex items-center gap-2 px-3 py-2.5 rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            onClick={() =>
                              router.push(
                                `/orgs/${orgId}/projects/${projectId}/sites/${siteId}/floor-plans/${fp.id}`,
                              )
                            }
                            aria-label={`Open floor editor for ${fp.name}`}
                          >
                            <Layers
                              className={`h-4 w-4 shrink-0 transition-colors ${isUnplaced ? 'text-amber-500/70 group-hover:text-amber-500' : 'text-muted-foreground/60'}`}
                              aria-hidden
                            />
                            <div className="flex-1 min-w-0">
                              <div className="text-sm font-medium truncate">{fp.name}</div>
                              <div className="text-xs text-muted-foreground">
                                {fp.pinX != null
                                  ? `Pinned at ${fp.pinX.toFixed(1)}%, ${fp.pinY?.toFixed(1)}%`
                                  : 'Drag onto image to place'}
                                {fp.level != null && ` · Floor ${fp.level}`}
                              </div>
                            </div>
                            {!isUnplaced && (
                              <span className="text-xs text-muted-foreground/40 group-hover:text-primary transition-colors">
                                Open →
                              </span>
                            )}
                          </button>
                          {isUnplaced && (
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() =>
                                setBuildingPin.mutate({
                                  orgId,
                                  floorPlanId: fp.id,
                                  pinX: 50,
                                  pinY: 50,
                                })
                              }
                              disabled={setBuildingPin.isPending}
                              aria-label={`Place ${fp.name} at center of building image`}
                              className="h-8 w-8 shrink-0 text-muted-foreground/50 hover:text-blue-500 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity"
                            >
                              <MapPin className="h-4 w-4" aria-hidden />
                            </Button>
                          )}
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => setFloorToDelete(fp)}
                            aria-label={`Delete floor ${fp.name}`}
                            className="mr-1 h-8 w-8 shrink-0 text-muted-foreground/50 hover:text-destructive opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden />
                          </Button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Add Floor dialog */}
      <Dialog open={addFloorOpen} onOpenChange={setAddFloorOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Add Floor</DialogTitle>
            <DialogDescription>
              Upload a floor plan to add it to {building.name}.
            </DialogDescription>
          </DialogHeader>
          <FloorPlanUploader
            orgId={orgId}
            siteId={siteId}
            buildingId={buildingId}
            onSuccess={handleFloorAdded}
          />
        </DialogContent>
      </Dialog>

      {/* Upload building image dialog */}
      <Dialog open={uploadImageOpen} onOpenChange={setUploadImageOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Upload Building Image</DialogTitle>
            <DialogDescription>
              Upload a PNG or JPEG image for {building.name}. Floors will be pinned onto this image.
            </DialogDescription>
          </DialogHeader>
          <BuildingUploader
            orgId={orgId}
            buildingId={buildingId}
            onSuccess={handleImageUploaded}
          />
        </DialogContent>
      </Dialog>

      {/* Set location dialog */}
      <Dialog open={setLocationOpen} onOpenChange={setSetLocationOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Set Building Location</DialogTitle>
            <DialogDescription>
              Click on the map to place {building.name} on the site map.
            </DialogDescription>
          </DialogHeader>
          <SiteLocationPicker
            value={locationValue}
            onChange={setLocationValue}
            className="h-64"
          />
          <div className="flex gap-2 justify-end">
            <Button
              type="button"
              variant="outline"
              onClick={() => setSetLocationOpen(false)}
              disabled={setLocation.isPending}
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={handleSetLocationSubmit}
              disabled={setLocation.isPending}
            >
              {setLocation.isPending ? 'Saving…' : 'Save Location'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Delete building confirmation */}
      <Dialog open={deleteBuildingOpen} onOpenChange={setDeleteBuildingOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete {building.name}?</DialogTitle>
            <DialogDescription>
              This permanently deletes the building.{' '}
              {floors.length > 0
                ? `Its ${floors.length} floor${floors.length !== 1 ? 's' : ''} will not be deleted — they become standalone plans (unpinned) on the Plans page.`
                : 'This building has no floors.'}
            </DialogDescription>
          </DialogHeader>
          <div className="flex gap-2 justify-end">
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeleteBuildingOpen(false)}
              disabled={deleteBuilding.isPending}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => deleteBuilding.mutate({ orgId, buildingId })}
              disabled={deleteBuilding.isPending}
            >
              {deleteBuilding.isPending ? 'Deleting…' : 'Delete Building'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Delete floor confirmation */}
      <Dialog
        open={floorToDelete !== null}
        onOpenChange={(open) => {
          if (!open) setFloorToDelete(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete floor {floorToDelete?.name}?</DialogTitle>
            <DialogDescription>
              This permanently deletes this floor plan and its placement on the
              building image. This action cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <div className="flex gap-2 justify-end">
            <Button
              type="button"
              variant="outline"
              onClick={() => setFloorToDelete(null)}
              disabled={deleteFloor.isPending}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => {
                if (floorToDelete) {
                  deleteFloor.mutate({ orgId, floorPlanId: floorToDelete.id });
                }
              }}
              disabled={deleteFloor.isPending}
            >
              {deleteFloor.isPending ? 'Deleting…' : 'Delete Floor'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </NaverMapsProvider>
  );
}

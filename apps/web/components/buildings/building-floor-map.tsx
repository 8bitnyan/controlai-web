'use client';

/**
 * BuildingFloorMap
 *
 * Renders the building image as a backdrop with absolutely-positioned,
 * draggable floor pins. Pinning uses percent coordinates (pinX/pinY) via
 * pctToPx/pxToPct — exactly the same approach as device placement in the
 * floor-plan editor.
 *
 * - Drag a pin → calls floorPlan.setBuildingPin to persist the new position.
 * - Click a pin → navigates to the floor's editor page.
 * - No image yet → shows an upload prompt.
 */

import React, { useCallback, useRef, useState } from 'react';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { ImageIcon, Layers } from 'lucide-react';
import { pctToPx, pxToPct } from '@/lib/floor-plan/coords';
import { trpc } from '@/lib/trpc/client';
import { toast } from '@/components/ui/use-toast';
import { cn } from '@/lib/utils';

export interface FloorPin {
  id: string;
  name: string;
  pinX: number | null;
  pinY: number | null;
  level: number | null;
}

interface BuildingFloorMapProps {
  orgId: string;
  siteId: string;
  projectId: string;
  buildingId: string;
  imageUrl: string | null;
  imageWidth: number | null;
  imageHeight: number | null;
  floors: FloorPin[];
  onPinUpdated?: () => void;
  className?: string;
}

export function BuildingFloorMap({
  orgId,
  siteId,
  projectId,
  buildingId,
  imageUrl,
  imageWidth,
  imageHeight,
  floors,
  onPinUpdated,
  className,
}: BuildingFloorMapProps) {
  const router = useRouter();
  const containerRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [localPins, setLocalPins] = useState<Map<string, { x: number; y: number }>>(new Map());

  const setBuildingPin = trpc.floorPlan.setBuildingPin.useMutation({
    onSuccess: () => {
      onPinUpdated?.();
    },
    onError: (err) => {
      toast({
        variant: 'destructive',
        title: 'Failed to update floor pin',
        description: err.message,
      });
    },
  });

  function getContainerRect() {
    return containerRef.current?.getBoundingClientRect() ?? null;
  }

  function getPinPosition(floor: FloorPin): { x: number; y: number } | null {
    const local = localPins.get(floor.id);
    if (local) return local;
    if (floor.pinX == null || floor.pinY == null) return null;
    return { x: floor.pinX, y: floor.pinY };
  }

  const handleMouseDown = useCallback(
    (floorId: string) => (e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setDragging(floorId);

      const container = getContainerRect();
      if (!container) return;

      function onMouseMove(mv: MouseEvent) {
        if (!container) return;
        const rawX = mv.clientX - container.left;
        const rawY = mv.clientY - container.top;
        const x = Math.min(100, Math.max(0, (rawX / container.width) * 100));
        const y = Math.min(100, Math.max(0, (rawY / container.height) * 100));
        setLocalPins((prev) => new Map(prev).set(floorId, { x, y }));
      }

      function onMouseUp(mu: MouseEvent) {
        const rect = containerRef.current?.getBoundingClientRect();
        if (rect) {
          const rawX = mu.clientX - rect.left;
          const rawY = mu.clientY - rect.top;
          const x = Math.min(100, Math.max(0, (rawX / rect.width) * 100));
          const y = Math.min(100, Math.max(0, (rawY / rect.height) * 100));
          setBuildingPin.mutate({ orgId, floorPlanId: floorId, pinX: x, pinY: y });
          setLocalPins((prev) => {
            const next = new Map(prev);
            next.delete(floorId);
            return next;
          });
        }
        setDragging(null);
        window.removeEventListener('mousemove', onMouseMove);
        window.removeEventListener('mouseup', onMouseUp);
      }

      window.addEventListener('mousemove', onMouseMove);
      window.addEventListener('mouseup', onMouseUp);
    },
    [orgId, setBuildingPin],
  );

  function handlePinClick(floorId: string) {
    if (dragging) return; // ignore clicks that ended a drag
    router.push(
      `/orgs/${orgId}/projects/${projectId}/sites/${siteId}/floor-plans/${floorId}`,
    );
  }

  // No image yet → prompt
  if (!imageUrl) {
    return (
      <div
        className={cn(
          'flex flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed border-border bg-muted/20 p-12 text-center',
          className,
        )}
        role="status"
        aria-label="No building image uploaded"
      >
        <ImageIcon className="h-10 w-10 text-muted-foreground/40" aria-hidden />
        <div>
          <p className="text-sm font-medium text-muted-foreground">No building image yet</p>
          <p className="text-xs text-muted-foreground/60 mt-1">
            Upload a building image to start pinning floors onto it.
          </p>
        </div>
      </div>
    );
  }

  const placedFloors = floors.filter((f) => f.pinX != null && f.pinY != null);

  return (
    <div
      ref={containerRef}
      className={cn('relative select-none overflow-hidden rounded-xl border border-border bg-muted/10', className)}
      style={{ cursor: dragging ? 'grabbing' : 'default' }}
      aria-label="Building floor map"
    >
      {/* Building image */}
      <Image
        src={imageUrl}
        alt="Building image"
        width={imageWidth ?? 800}
        height={imageHeight ?? 600}
        className="w-full h-auto pointer-events-none"
        draggable={false}
        priority
      />

      {/* Floor pins */}
      {placedFloors.map((floor) => {
        const pos = getPinPosition(floor);
        if (!pos) return null;
        const isDragging = dragging === floor.id;
        const label = floor.name.length > 12 ? floor.name.slice(0, 11) + '…' : floor.name;

        return (
          <div
            key={floor.id}
            role="button"
            tabIndex={0}
            aria-label={`Floor pin: ${floor.name}. Drag to reposition, click to open editor.`}
            style={{
              position: 'absolute',
              left: `${pos.x}%`,
              top: `${pos.y}%`,
              transform: 'translate(-50%, -100%)',
              zIndex: isDragging ? 20 : 10,
              cursor: isDragging ? 'grabbing' : 'grab',
            }}
            onMouseDown={handleMouseDown(floor.id)}
            onClick={() => handlePinClick(floor.id)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                handlePinClick(floor.id);
              }
            }}
          >
            {/* Pin label bubble */}
            <div
              className={cn(
                'flex flex-col items-center pointer-events-none',
              )}
            >
              <div
                className={cn(
                  'flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-white shadow-md border-2 border-white transition-all',
                  isDragging ? 'bg-orange-500 scale-110' : 'bg-blue-500',
                )}
              >
                <Layers className="h-3 w-3" aria-hidden />
                {label}
                {floor.level != null && (
                  <span className="opacity-70 text-[10px]">F{floor.level}</span>
                )}
              </div>
              {/* Caret */}
              <div
                className={cn(
                  'w-0 h-0 border-l-4 border-r-4 border-l-transparent border-r-transparent',
                  isDragging ? 'border-t-[6px] border-t-orange-500' : 'border-t-[6px] border-t-blue-500',
                )}
              />
            </div>
          </div>
        );
      })}

      {/* Unplaced hint */}
      {floors.length > 0 && placedFloors.length < floors.length && (
        <div className="absolute bottom-2 right-2 bg-background/80 backdrop-blur-sm rounded-md px-2 py-1 text-xs text-muted-foreground border border-border">
          {floors.length - placedFloors.length} floor{floors.length - placedFloors.length !== 1 ? 's' : ''} unplaced
        </div>
      )}
    </div>
  );
}

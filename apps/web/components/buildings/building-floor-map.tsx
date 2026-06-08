'use client';

/**
 * BuildingFloorMap
 *
 * Renders the building image as a backdrop with absolutely-positioned,
 * draggable floor pins. Pinning uses percent coordinates (pinX/pinY 0–100)
 * — the same coordinate convention as device placement in the floor-plan editor.
 *
 * - Drag an **unplaced** floor row from the page's "Floors" list onto the image
 *   → pins it at the drop coordinates (dataTransfer key: 'application/floor-plan-id').
 * - Drag a **placed** pin → repositions it (calls floorPlan.setBuildingPin).
 * - Click a placed pin → navigates to the floor's editor page.
 * - No image yet → shows an upload prompt; dropzone is suppressed.
 */

import React, { useCallback, useRef, useState } from 'react';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { ImageIcon, Layers } from 'lucide-react';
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
  buildingId: _buildingId,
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
  const [isDropTarget, setIsDropTarget] = useState(false);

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

  function computePercentCoords(clientX: number, clientY: number): { x: number; y: number } | null {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return null;
    return {
      x: Math.min(100, Math.max(0, ((clientX - rect.left) / rect.width) * 100)),
      y: Math.min(100, Math.max(0, ((clientY - rect.top) / rect.height) * 100)),
    };
  }

  function handleDragOver(e: React.DragEvent<HTMLDivElement>) {
    if (!e.dataTransfer.types.includes('application/floor-plan-id')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
  }

  function handleDragEnter(e: React.DragEvent<HTMLDivElement>) {
    if (!e.dataTransfer.types.includes('application/floor-plan-id')) return;
    e.preventDefault();
    setIsDropTarget(true);
  }

  function handleDragLeave(e: React.DragEvent<HTMLDivElement>) {
    // Only clear when leaving the container itself, not its children
    if (containerRef.current && !containerRef.current.contains(e.relatedTarget as Node | null)) {
      setIsDropTarget(false);
    }
  }

  function handleDrop(e: React.DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setIsDropTarget(false);
    const floorPlanId = e.dataTransfer.getData('application/floor-plan-id');
    if (!floorPlanId) return;
    const coords = computePercentCoords(e.clientX, e.clientY);
    if (!coords) return;
    // Optimistically show pin immediately
    setLocalPins((prev) => new Map(prev).set(floorPlanId, { x: coords.x, y: coords.y }));
    setBuildingPin.mutate(
      { orgId, floorPlanId, pinX: coords.x, pinY: coords.y },
      {
        onSuccess: () => {
          setLocalPins((prev) => {
            const next = new Map(prev);
            next.delete(floorPlanId);
            return next;
          });
          // onPinUpdated is already invoked by the mutation-level onSuccess
        },
        onError: () => {
          setLocalPins((prev) => {
            const next = new Map(prev);
            next.delete(floorPlanId);
            return next;
          });
        },
      },
    );
  }

  return (
    <div
      ref={containerRef}
      className={cn(
        'relative select-none overflow-hidden rounded-xl border bg-muted/10 transition-all',
        isDropTarget ? 'border-blue-400 ring-2 ring-blue-400/50' : 'border-border',
        className,
      )}
      style={{ cursor: dragging ? 'grabbing' : 'default' }}
      aria-label="Building floor map"
      onDragOver={handleDragOver}
      onDragEnter={handleDragEnter}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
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

      {/* Drop target overlay hint */}
      {isDropTarget && (
        <div className="absolute inset-0 bg-blue-500/10 pointer-events-none flex items-center justify-center">
          <p className="text-blue-600 text-sm font-medium bg-background/80 backdrop-blur-sm rounded-lg px-3 py-1.5 border border-blue-400/50">
            Drop to place floor here
          </p>
        </div>
      )}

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
            <div className="flex flex-col items-center pointer-events-none">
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

    </div>
  );
}

'use client';

import React from 'react';
import { cn } from '@/lib/utils';

export interface UnplacedDevice {
  deviceKey: string;
  canvasNodeId: string;
  label: string;
  deviceTypeId: string;
  registrationState: 'UNREGISTERED' | 'REGISTERING' | 'REGISTERED' | 'ORPHANED';
}

interface UnplacedDevicesSidebarProps {
  devices: UnplacedDevice[];
  onDragStart?: (device: UnplacedDevice) => void;
}

const STATE_BADGE: Record<UnplacedDevice['registrationState'], string> = {
  REGISTERED: 'bg-green-100 text-green-800',
  REGISTERING: 'bg-yellow-100 text-yellow-800',
  UNREGISTERED: 'bg-gray-100 text-gray-700',
  ORPHANED: 'bg-red-100 text-red-700',
};

/**
 * Sidebar listing Site devices that are not yet placed on this floor plan.
 * Each item is HTML-draggable; the parent editor registers an onDrop handler
 * on the ReactFlow canvas to receive the drag.
 *
 * Data transferred: JSON string `{ deviceKey, canvasNodeId, label, deviceTypeId, registrationState }`.
 * Transfer format key: `application/floorplan-device`.
 */
export function UnplacedDevicesSidebar({
  devices,
  onDragStart,
}: UnplacedDevicesSidebarProps) {
  if (devices.length === 0) {
    return (
      <aside
        className="flex flex-col h-full w-56 border-l bg-background p-3"
        aria-label="Unplaced devices"
      >
        <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-2">
          Devices
        </h2>
        <p className="text-xs text-muted-foreground mt-2">
          All devices are placed on this floor plan.
        </p>
      </aside>
    );
  }

  return (
    <aside
      className="flex flex-col h-full w-56 border-l bg-background p-3 overflow-y-auto"
      aria-label="Unplaced devices — drag onto canvas to place"
    >
      <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-2">
        Devices ({devices.length})
      </h2>
      <p className="text-[10px] text-muted-foreground mb-3">
        Drag a device onto the floor plan to place it.
      </p>
      <ul className="flex flex-col gap-1.5" role="list">
        {devices.map((device) => (
          <li key={device.deviceKey}>
            <div
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData(
                  'application/floorplan-device',
                  JSON.stringify(device),
                );
                e.dataTransfer.effectAllowed = 'copy';
                onDragStart?.(device);
              }}
              role="button"
              tabIndex={0}
              aria-grabbed="false"
              className={cn(
                'flex flex-col gap-0.5 rounded-md border bg-card px-2.5 py-2',
                'cursor-grab active:cursor-grabbing select-none',
                'hover:bg-accent transition-colors',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              )}
              onKeyDown={(e) => {
                // Keyboard drag hint — actual drag is pointer-only
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                }
              }}
            >
              <span className="text-xs font-medium text-foreground truncate">
                {device.label}
              </span>
              <span
                className={cn(
                  'self-start rounded px-1 py-0.5 text-[9px] font-medium',
                  STATE_BADGE[device.registrationState],
                )}
              >
                {device.registrationState}
              </span>
            </div>
          </li>
        ))}
      </ul>
    </aside>
  );
}

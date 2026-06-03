'use client';

import React from 'react';
import type { Device } from '@controlai-web/db/client-safe';
import { DeviceRegistrationState } from '@controlai-web/db/client-safe';

const DND_KEY = 'application/floor-plan-device-key';

const STATE_LABELS: Record<DeviceRegistrationState, string> = {
  [DeviceRegistrationState.REGISTERED]: 'Registered',
  [DeviceRegistrationState.REGISTERING]: 'Registering',
  [DeviceRegistrationState.UNREGISTERED]: 'Unregistered',
  [DeviceRegistrationState.ORPHANED]: 'Orphaned',
};

const STATE_COLORS: Record<DeviceRegistrationState, string> = {
  [DeviceRegistrationState.REGISTERED]: 'bg-green-500',
  [DeviceRegistrationState.REGISTERING]: 'bg-yellow-500',
  [DeviceRegistrationState.UNREGISTERED]: 'bg-gray-400',
  [DeviceRegistrationState.ORPHANED]: 'bg-red-500',
};

interface UnplacedDevicesSidebarProps {
  devices: Device[];
  placedDeviceKeys: Set<string> | string[];
  enabled?: boolean;
  deviceTypeLabels?: ReadonlyMap<string, { displayName: string; category: string }>;
}

export function UnplacedDevicesSidebar({
  devices,
  placedDeviceKeys,
  enabled = true,
  deviceTypeLabels,
}: UnplacedDevicesSidebarProps) {
  const placedSet =
    placedDeviceKeys instanceof Set
      ? placedDeviceKeys
      : new Set(placedDeviceKeys);

  const unplaced = devices.filter((d) => !placedSet.has(d.deviceKey));

  function onDragStart(event: React.DragEvent<HTMLDivElement>, deviceKey: string) {
    event.dataTransfer.setData(DND_KEY, deviceKey);
    event.dataTransfer.effectAllowed = 'move';
  }

  return (
    <aside
      className="flex w-52 flex-col gap-1 rounded-lg border bg-background p-3 shadow-sm"
      aria-label="Unplaced devices"
    >
      <p className="mb-1 text-xs font-semibold text-muted-foreground">
        Unplaced Devices
      </p>
      {unplaced.length === 0 && (
        <p className="text-xs text-muted-foreground">All devices placed</p>
      )}
      {unplaced.map((device) => {
        const typeInfo = deviceTypeLabels?.get(device.deviceTypeId);
        return (
          <div
            key={device.deviceKey}
            draggable={enabled}
            onDragStart={
              enabled ? (e) => onDragStart(e, device.deviceKey) : undefined
            }
            className={`flex items-center gap-2 rounded border bg-card px-2 py-1.5 ${
              enabled ? 'cursor-grab' : 'cursor-default opacity-60'
            }`}
            data-device-key={device.deviceKey}
          >
            <span
              className={`h-2 w-2 shrink-0 rounded-full ${STATE_COLORS[device.registrationState]}`}
              aria-label={STATE_LABELS[device.registrationState]}
              title={STATE_LABELS[device.registrationState]}
            />
            <div className="min-w-0 flex flex-col">
              <span className="text-sm font-medium truncate">
                {typeInfo?.displayName ?? device.deviceTypeId}
              </span>
              <span className="text-xs text-muted-foreground truncate">
                {device.canvasNodeId}
              </span>
            </div>
          </div>
        );
      })}
    </aside>
  );
}

'use client';

import React from 'react';
import { trpc } from '@/lib/trpc/client';
import { useLiveTelemetry } from '@/hooks/use-live-telemetry';
import { StatusDot } from '@/components/canvas/nodes/status-dot';

interface StatusBoardProps {
  orgId: string;
  siteGroupId: string;
}

interface DeviceStatusRowProps {
  deviceKey: string;
  registrationState: string;
}

/**
 * Per-device row card. Isolated into its own component so that
 * `useLiveTelemetry` is called exactly once per device, never
 * conditionally or inside an array map — satisfying the Rules of Hooks.
 */
function DeviceStatusRow({ deviceKey, registrationState }: DeviceStatusRowProps) {
  const { isFresh } = useLiveTelemetry(deviceKey);

  return (
    <div
      className="relative flex flex-col items-center justify-center gap-1 rounded-lg border p-2 text-center"
      role="status"
      aria-label={`${deviceKey}: ${isFresh ? 'live' : 'stale'}`}
      data-testid="device-status-row"
    >
      <StatusDot isFresh={isFresh} />
      <span className="text-xl" aria-hidden>📡</span>
      <span className="max-w-full truncate text-xs font-medium leading-tight" data-testid="device-key-label">
        {deviceKey}
      </span>
      <span className="text-[9px] text-muted-foreground uppercase tracking-wide">
        {registrationState}
      </span>
    </div>
  );
}

/** Narrow device shape we actually use — avoids TS2589 on deep Prisma inference. */
interface DeviceListItem {
  deviceKey: string;
  registrationState: string;
}

export function StatusBoard({ orgId, siteGroupId }: StatusBoardProps) {
  // Narrow type to avoid TS2589 deep inference
  const { data: rawDevices, isLoading } = trpc.device.list.useQuery({ orgId, siteGroupId });
  const devices = rawDevices as DeviceListItem[] | undefined;

  if (isLoading) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
        Loading…
      </div>
    );
  }

  if (!devices || devices.length === 0) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
        No devices in active configuration
      </div>
    );
  }

  return (
    <div
      className="grid h-full auto-rows-min gap-2"
      style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(100px, 1fr))' }}
    >
      {devices.map((device) => (
        <DeviceStatusRow
          key={device.deviceKey}
          deviceKey={device.deviceKey}
          registrationState={device.registrationState}
        />
      ))}
    </div>
  );
}

'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { trpc } from '@/lib/trpc/client';
import { useSiteInbound, isBrokerMessage } from '@/hooks/use-site-inbound';
import { useLiveTelemetryStore } from '@/stores/live-telemetry-store';
import type { SiteGroupInboundEvent } from '@controlai-web/shared-types';

// ---------------------------------------------------------------------------
// Pure resolver helpers — exported for unit testing
// ---------------------------------------------------------------------------

export interface DeviceKeyMaps {
  canvasNodeToDeviceKey: Map<string, string>;
  realUuidToDeviceKey: Map<string, string>;
}

export function buildDeviceKeyMaps(
  devices: Array<{ deviceKey: string; canvasNodeId: string | null; realUuid?: string | null }>,
): DeviceKeyMaps {
  const canvasNodeToDeviceKey = new Map<string, string>();
  const realUuidToDeviceKey = new Map<string, string>();
  for (const d of devices) {
    if (d.canvasNodeId) canvasNodeToDeviceKey.set(d.canvasNodeId, d.deviceKey);
    if (d.realUuid) realUuidToDeviceKey.set(d.realUuid, d.deviceKey);
  }
  return { canvasNodeToDeviceKey, realUuidToDeviceKey };
}

/**
 * Resolves a raw sensorId from an inbound message to its canonical deviceKey.
 * - sim source: sensorId IS the canvasNodeId
 * - board source: sensorId is `<hwid>:<channel>` — match hwid against Device.realUuid
 */
export function resolveDeviceKey(
  sensorId: string,
  source: 'sim' | 'board',
  maps: DeviceKeyMaps,
): string | undefined {
  if (source === 'sim') return maps.canvasNodeToDeviceKey.get(sensorId);
  const hwid = sensorId.split(':').at(0);
  if (!hwid) return undefined;
  return maps.realUuidToDeviceKey.get(hwid);
}

// ---------------------------------------------------------------------------
// Provider hook
// ---------------------------------------------------------------------------

export type SiteTelemetryStatus = 'disconnected' | 'connecting' | 'connected' | 'error';

export interface UseSiteTelemetryResult {
  status: SiteTelemetryStatus;
  getRawLog: () => SiteGroupInboundEvent[];
}

/**
 * Opens ONE SSE subscription per mounted site and fans telemetry into the
 * shared live-telemetry store.
 *
 * Mount this ONCE per site surface (e.g. in a layout component). Multiple
 * calls for the same orgId+siteId each open their own EventSource — hoist
 * this hook to avoid duplicate connections.
 */
export function useSiteTelemetry({
  orgId,
  siteId,
}: {
  orgId: string;
  siteId: string;
}): UseSiteTelemetryResult {
  const [status, setStatus] = useState<SiteTelemetryStatus>('disconnected');

  const { ingestReading, ingestRaw, getRawLog } = useLiveTelemetryStore();

  // Keep device-key resolver maps in a ref so the onMessage callback always
  // sees the latest Maps without needing to close over changing state.
  const mapsRef = useRef<DeviceKeyMaps>({
    canvasNodeToDeviceKey: new Map(),
    realUuidToDeviceKey: new Map(),
  });

  const { data: devices = [] } = trpc.device.list.useQuery({ orgId, siteGroupId: siteId });

  useEffect(() => {
    mapsRef.current = buildDeviceKeyMaps(devices);
  }, [devices]);

  const onMessage = useCallback(
    (msg: Parameters<typeof isBrokerMessage>[0]) => {
      if (!isBrokerMessage(msg)) return;

      // The server emits fully-formed SiteGroupInboundEvent objects.
      // The hook types them as SseBrokerMessage & { siteGroupId } for its own
      // type-guard, but the runtime shape is SiteGroupInboundEvent.
      const event = msg as unknown as SiteGroupInboundEvent;

      ingestRaw(event);

      for (const reading of event.readings ?? []) {
        const deviceKey = resolveDeviceKey(reading.sensorId, event.source, mapsRef.current);
        if (!deviceKey) continue;
        ingestReading(deviceKey, { ts: reading.ts ?? event.ts, value: reading.value });
      }
    },
    [ingestRaw, ingestReading],
  );

  useSiteInbound({
    orgId,
    siteGroupId: siteId,
    onMessage,
    onStatusChange: setStatus,
  });

  return { status, getRawLog };
}

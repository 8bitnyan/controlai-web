'use client';

import { CircleDot, CircleOff } from 'lucide-react';
import { getDeviceType } from '@controlai-web/shared-types';
import { cn } from '@/lib/utils';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type { DeviceRow, LiveReading } from './device-tree';
import { formatRel, prettifyJson } from './device-tree';

/**
 * Collects all live readings belonging to a device from the shared live map.
 * Matches by canvasNodeId, realUuid (exact), or realUuid:<channel> (prefix).
 * Returns readings sorted ascending by sensorId.
 */
export function collectReadings(
  device: DeviceRow,
  liveBySensorId: Map<string, LiveReading>,
): Array<{ sensorId: string; value: number; ts: number; source: 'sim' | 'board' }> {
  const out: Array<{ sensorId: string; value: number; ts: number; source: 'sim' | 'board' }> = [];
  const seen = new Set<string>();

  const add = (sensorId: string, r: LiveReading) => {
    if (seen.has(sensorId)) return;
    seen.add(sensorId);
    out.push({ sensorId, value: r.value, ts: r.ts, source: r.source });
  };

  for (const [sensorId, r] of liveBySensorId.entries()) {
    const matchesDirect =
      sensorId === device.canvasNodeId ||
      (device.realUuid !== null && sensorId === device.realUuid);
    const matchesChannel =
      device.realUuid !== null && sensorId.startsWith(`${device.realUuid}:`);
    if (matchesDirect || matchesChannel) add(sensorId, r);
  }

  out.sort((a, b) => a.sensorId.localeCompare(b.sensorId));
  return out;
}

// ---------------------------------------------------------------------------
// ReadingsTable — reusable compact reading list
// ---------------------------------------------------------------------------

function ReadingsTable({
  readings,
}: {
  readings: ReturnType<typeof collectReadings>;
}) {
  if (readings.length === 0) {
    return (
      <p className="text-[12px] text-muted-foreground">아직 수신된 신호가 없습니다.</p>
    );
  }

  const now = Date.now();

  return (
    <div className="overflow-x-auto rounded border">
      <table className="w-full text-xs">
        <thead>
          <tr className="border-b bg-muted/30 text-left text-muted-foreground">
            <th className="py-1.5 pl-3 pr-2 font-medium">채널</th>
            <th className="py-1.5 pr-2 font-medium tabular-nums">값</th>
            <th className="py-1.5 pr-3 font-medium">시각</th>
            <th className="py-1.5 pr-3 font-medium">소스</th>
          </tr>
        </thead>
        <tbody>
          {readings.map((r) => {
            const fresh = now - r.ts < 5000;
            return (
              <tr key={r.sensorId} className="border-t hover:bg-muted/20">
                <td className="py-1 pl-3 pr-2 font-mono text-[11px]">{r.sensorId}</td>
                <td className="py-1 pr-2 font-mono tabular-nums">{r.value.toFixed(3)}</td>
                <td className="py-1 pr-3 text-muted-foreground">{formatRel(r.ts)}</td>
                <td className="py-1 pr-3">
                  <span className="flex items-center gap-1">
                    <span
                      className={cn(
                        'flex h-3.5 w-3.5 items-center justify-center',
                        fresh ? 'text-emerald-500' : 'text-muted-foreground/30',
                      )}
                    >
                      {fresh ? (
                        <CircleDot className="h-3 w-3" />
                      ) : (
                        <CircleOff className="h-3 w-3" />
                      )}
                    </span>
                    <span
                      className={cn(
                        'rounded px-1 py-0.5 text-[10px]',
                        r.source === 'board'
                          ? 'bg-emerald-500/15 text-emerald-600'
                          : 'bg-sky-500/15 text-sky-600',
                      )}
                    >
                      {r.source}
                    </span>
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// ---------------------------------------------------------------------------
// DeviceSignalDialog
// ---------------------------------------------------------------------------

export function DeviceSignalDialog({
  open,
  onOpenChange,
  device,
  childRows,
  liveBySensorId,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  device: DeviceRow;
  /** Piggyback child device rows (not React children). */
  childRows: DeviceRow[];
  liveBySensorId: Map<string, LiveReading>;
}) {
  const manifest = getDeviceType(device.deviceTypeId);
  const displayName = manifest?.displayName ?? device.deviceTypeId;
  const identity = device.realUuid ?? device.canvasNodeId;
  const deviceReadings = collectReadings(device, liveBySensorId);
  const hasPayload =
    device.lastPayloadSnippet !== undefined && device.lastPayloadSnippet !== null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2 text-base">
            <span>{displayName}</span>
            {device.firmwareTypeCode ? (
              <span className="rounded bg-sky-500/10 px-1.5 py-0.5 font-mono text-[11px] text-sky-700 dark:text-sky-300">
                {device.firmwareTypeCode}
              </span>
            ) : manifest?.firmwareTypeIds?.[0] ? (
              <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
                {manifest.firmwareTypeIds[0]}
              </span>
            ) : null}
          </DialogTitle>
          <p className="break-all font-mono text-[11px] text-muted-foreground">{identity}</p>
        </DialogHeader>

        {/* Own readings */}
        <section className="space-y-2">
          <h4 className="text-sm font-semibold">라이브 신호</h4>
          <ReadingsTable readings={deviceReadings} />
        </section>

        {/* Piggyback children */}
        {childRows.length > 0 ? (
          <section className="space-y-3">
            <h4 className="text-sm font-semibold">Piggyback 디바이스</h4>
            {childRows.map((child) => {
              const childManifest = getDeviceType(child.deviceTypeId);
              const childName = childManifest?.displayName ?? child.deviceTypeId;
              const childIdentity = child.realUuid ?? child.canvasNodeId;
              const childReadings = collectReadings(child, liveBySensorId);
              return (
                <div key={child.deviceKey} className="rounded-lg border p-3 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[13px] font-medium">{childName}</span>
                    {child.firmwareTypeCode ? (
                      <span className="rounded bg-sky-500/10 px-1 py-0.5 font-mono text-[10px] text-sky-700 dark:text-sky-300">
                        {child.firmwareTypeCode}
                      </span>
                    ) : null}
                    <span className="break-all font-mono text-[10px] text-muted-foreground">
                      {childIdentity}
                    </span>
                  </div>
                  <ReadingsTable readings={childReadings} />
                </div>
              );
            })}
          </section>
        ) : null}

        {/* Raw payload — closed by default */}
        {hasPayload ? (
          <section>
            <details className="rounded border">
              <summary className="cursor-pointer select-none px-3 py-2 text-[12px] font-medium text-muted-foreground hover:text-foreground">
                원시 페이로드
              </summary>
              <div className="border-t px-3 py-2">
                {device.lastTopic ? (
                  <div className="mb-2 text-[10px] text-muted-foreground">
                    <span className="font-medium text-muted-foreground">topic </span>
                    <span className="break-all font-mono">{device.lastTopic}</span>
                  </div>
                ) : null}
                <pre className="max-h-72 overflow-auto whitespace-pre rounded border bg-background p-2 font-mono text-[10px] leading-snug">
                  {prettifyJson(device.lastPayloadSnippet)}
                </pre>
              </div>
            </details>
          </section>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

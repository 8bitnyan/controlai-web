'use client';

import { useMemo, useState, useRef, useEffect } from 'react';
import { ChevronRight, ChevronDown, Radio, RadioTower, CircleDot, CircleOff } from 'lucide-react';
import { trpc } from '@/lib/trpc/client';
import { isBrokerMessage, useSiteInbound } from '@/hooks/use-site-inbound';
import { getDeviceType } from '@controlai-web/shared-types';
import { cn } from '@/lib/utils';


/**
 * Directory-tree view of every Device in a siteGroup, grouped by parent.
 * Top level = gateways (parentDeviceKey === null); children indent under their
 * parent. Each row shows manifest displayName, firmware type tag, registration
 * state, and the most recent NDATA reading observed live over SSE.
 *
 * The hierarchy + identity columns are generic across device types — anything
 * registered in the manifest registry renders correctly without per-type code.
 */

interface DeviceRow {
  deviceKey: string;
  canvasNodeId: string;
  deviceTypeId: string;
  registrationState: 'UNREGISTERED' | 'REGISTERING' | 'REGISTERED' | 'ORPHANED';
  realUuid: string | null;
  shadowUuid: string;
  parentDeviceKey: string | null;
  simulationDesired: boolean;
  lastSeenAt: Date | string | null;
}

interface LiveReading {
  value: number;
  ts: number;
  source: 'sim' | 'board';
  clientId: string;
}

function formatRel(ts: number | null): string {
  if (!ts) return '—';
  const diff = Math.floor((Date.now() - ts) / 1000);
  if (diff < 2) return 'now';
  if (diff < 60) return `${diff}s ago`;
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}

function TreeNode({
  device,
  childrenByParent,
  depth,
  liveBySensorId,
  expanded,
  onToggle,
  realOnly,
}: {
  device: DeviceRow;
  childrenByParent: Map<string, DeviceRow[]>;
  depth: number;
  liveBySensorId: Map<string, LiveReading>;
  expanded: Set<string>;
  onToggle: (key: string) => void;
  realOnly: boolean;
}) {
  const manifest = getDeviceType(device.deviceTypeId);
  const kids = childrenByParent.get(device.deviceKey) ?? [];
  const visibleKids = realOnly
    ? kids.filter((k) => k.registrationState === 'REGISTERED' && !!k.realUuid)
    : kids;
  const isOpen = expanded.has(device.deviceKey);
  const hasKids = visibleKids.length > 0;

  // Live reading: match by canvasNodeId, realUuid, OR realUuid:<channel>.
  // The DAEJAK firmware emits D-channel readings as `<hwid>:<channel>` per
  // numeric `info.{angX,…}` field — we pick the most recently updated channel
  // as the device's headline reading so each row gets a live signal dot.
  function pickLatestForDevice(): LiveReading | undefined {
    const direct =
      liveBySensorId.get(device.canvasNodeId) ??
      (device.realUuid ? liveBySensorId.get(device.realUuid) : undefined);
    if (direct) return direct;
    if (!device.realUuid) return undefined;
    const prefix = `${device.realUuid}:`;
    let latest: LiveReading | undefined;
    for (const [sensorId, r] of liveBySensorId.entries()) {
      if (!sensorId.startsWith(prefix)) continue;
      if (!latest || r.ts > latest.ts) latest = r;
    }
    return latest;
  }
  const reading = pickLatestForDevice();

  const isReal = device.registrationState === 'REGISTERED' && !!device.realUuid;
  const isGateway = manifest?.category === 'gateway';

  return (
    <>
      <div
        className="group flex items-center gap-2 border-b py-1.5 pr-2 hover:bg-muted/30"
        style={{ paddingLeft: `${depth * 16 + 8}px` }}
      >
        {/* Expand chevron */}
        <button
          type="button"
          onClick={() => hasKids && onToggle(device.deviceKey)}
          className={cn(
            'flex h-4 w-4 items-center justify-center text-muted-foreground',
            !hasKids && 'invisible',
          )}
          aria-label={isOpen ? 'Collapse' : 'Expand'}
        >
          {isOpen ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
        </button>

        {/* Live-signal dot (green if seen <5s, gray if stale) */}
        <span
          className={cn(
            'flex h-4 w-4 items-center justify-center',
            reading && Date.now() - reading.ts < 5000
              ? 'text-emerald-500'
              : 'text-muted-foreground/30',
          )}
          title={reading ? `last reading: ${reading.value.toFixed(3)} @ ${formatRel(reading.ts)}` : 'no reading'}
        >
          {reading && Date.now() - reading.ts < 5000 ? (
            <CircleDot className="h-3 w-3" />
          ) : (
            <CircleOff className="h-3 w-3" />
          )}
        </span>

        {/* Category icon */}
        {isGateway ? (
          <RadioTower className="h-3.5 w-3.5 text-sky-600" />
        ) : (
          <Radio className="h-3.5 w-3.5 text-muted-foreground" />
        )}

        {/* Display name + firmware-type pill */}
        <span className="text-sm font-medium">
          {manifest?.displayName ?? device.deviceTypeId}
        </span>
        {manifest?.firmwareTypeIds?.[0] ? (
          <span className="rounded bg-muted px-1 py-0.5 font-mono text-[10px] text-muted-foreground">
            {manifest.firmwareTypeIds[0]}
          </span>
        ) : null}

        {/* Registration state badge */}
        {isReal ? (
          <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-400">
            REGISTERED
          </span>
        ) : device.deviceKey.startsWith('discovered:') ? (
          <span
            className="rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-medium text-sky-700 dark:text-sky-300"
            title="Hardware seen on the broker but no Device row yet — run the gateway register handshake to bind it"
          >
            DISCOVERED
          </span>
        ) : device.registrationState === 'REGISTERING' ? (
          <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-700">
            REGISTERING
          </span>
        ) : device.registrationState === 'ORPHANED' ? (
          <span className="rounded bg-red-500/15 px-1.5 py-0.5 text-[10px] font-medium text-red-700">
            ORPHANED
          </span>
        ) : (
          <span className="rounded bg-gray-500/10 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
            shadow
          </span>
        )}

        {/* Identity (realUuid preferred, else canvasNodeId/shadow) */}
        <span className="ml-auto truncate font-mono text-[11px] text-muted-foreground" title={device.realUuid ?? device.canvasNodeId}>
          {device.realUuid
            ? device.realUuid.length > 24
              ? device.realUuid.slice(0, 24) + '…'
              : device.realUuid
            : device.canvasNodeId.slice(0, 8) + '…'}
        </span>

        {/* Live reading value */}
        <span className="w-28 text-right font-mono text-xs tabular-nums">
          {reading ? reading.value.toFixed(3) : <span className="text-muted-foreground">—</span>}
        </span>
        <span className="w-14 text-right text-[10px] text-muted-foreground">
          {reading ? formatRel(reading.ts) : '—'}
        </span>
      </div>

      {isOpen && hasKids
        ? visibleKids.map((child) => (
            <TreeNode
              key={child.deviceKey}
              device={child}
              childrenByParent={childrenByParent}
              depth={depth + 1}
              liveBySensorId={liveBySensorId}
              expanded={expanded}
              onToggle={onToggle}
              realOnly={realOnly}
            />
          ))
        : null}
    </>
  );
}

export function DeviceTree({ orgId, siteGroupId }: { orgId: string; siteGroupId: string }) {
  const devicesQuery = trpc.device.list.useQuery({ orgId, siteGroupId });
  // Memoize so the array identity is stable across renders when the query
  // payload hasn't changed. Without this, `(data ?? [])` creates a fresh `[]`
  // every render → useMemo([devices, tick]) recomputes every render →
  // auto-expand useEffect → setExpanded → re-render → infinite loop.
  const devices = useMemo<DeviceRow[]>(
    () => (devicesQuery.data as DeviceRow[] | undefined) ?? [],
    [devicesQuery.data],
  );

  const [realOnly, setRealOnly] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [, forceTick] = useState(0);
  const discoveredDevicesQuery = trpc.incomingDevice.list.useQuery({
    orgId,
    rootBrokerId: siteGroupId,
    status: ['NEW'],
  });

  // Live readings: map sensorId → latest reading. Updated on every NDATA.
  // Stored in a ref because canvas-style high-frequency updates shouldn't
  // re-render the entire tree; we tick the UI manually at 1Hz.
  const liveRef = useRef<Map<string, LiveReading>>(new Map());
  useSiteInbound({
    orgId,
    siteGroupId,
    enabled: true,
    onMessage: (msg) => {
      if (!isBrokerMessage(msg)) return;
      const payload = msg.payload as {
        ts: number;
        source: 'sim' | 'board';
        clientId: string;
        readings?: Array<{ sensorId: string; value: number; ts?: number }>;
      };
      // Cache live channel readings.
      if (payload.readings?.length) {
        for (const r of payload.readings) {
          liveRef.current.set(r.sensorId, {
            value: r.value,
            ts: r.ts ?? payload.ts,
            source: payload.source,
            clientId: payload.clientId,
          });
        }
      }
    },
  });

  // Tick every 1s so the "Xs ago" labels and stale-dot color refresh.
  useEffect(() => {
    const id = setInterval(() => forceTick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, []);

  const merged = useMemo(() => {
    const synthesized: DeviceRow[] = [];
    for (const incoming of discoveredDevicesQuery.data ?? []) {
      const incomingRow = incoming as {
        id: string;
        hwid?: string | null;
        lastSeenAt?: Date | string | null;
      };
      const discoveredId = (incomingRow.hwid ?? '').toUpperCase();
      if (!discoveredId) continue;
      synthesized.push({
        deviceKey: `discovered:${incomingRow.id}`,
        canvasNodeId: `discovered:${discoveredId}`,
        deviceTypeId: 'unknown',
        registrationState: 'UNREGISTERED',
        realUuid: discoveredId,
        shadowUuid: discoveredId,
        parentDeviceKey: null,
        simulationDesired: false,
        lastSeenAt: incomingRow.lastSeenAt ?? null,
      });
    }
    return [...devices, ...synthesized];
  }, [devices, discoveredDevicesQuery.data]);

  // Auto-expand any new gateway root (Device or discovered placeholder) so
  // piggybacked children are visible as soon as they arrive on the wire.
  // Returns `prev` unchanged when nothing was added so React skips the
  // re-render (critical: this effect deps on `merged` which ticks 1Hz).
  useEffect(() => {
    setExpanded((prev) => {
      let changed = false;
      const next = new Set(prev);
      for (const d of merged) {
        if (d.parentDeviceKey === null && !next.has(d.deviceKey)) {
          next.add(d.deviceKey);
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [merged]);

  const childrenByParent = useMemo(() => {
    const m = new Map<string, DeviceRow[]>();
    for (const d of merged) {
      if (!d.parentDeviceKey) continue;
      const arr = m.get(d.parentDeviceKey) ?? [];
      arr.push(d);
      m.set(d.parentDeviceKey, arr);
    }
    // sort children alphabetically by displayName within each parent
    for (const arr of m.values()) {
      arr.sort((a, b) => {
        const an = getDeviceType(a.deviceTypeId)?.displayName ?? a.deviceTypeId;
        const bn = getDeviceType(b.deviceTypeId)?.displayName ?? b.deviceTypeId;
        return an.localeCompare(bn);
      });
    }
    return m;
  }, [merged]);

  const roots = useMemo(() => {
    const r = merged.filter((d) => d.parentDeviceKey === null);
    return realOnly
      ? r.filter(
          (d) =>
            d.registrationState === 'REGISTERED' &&
            !!d.realUuid &&
            !d.deviceKey.startsWith('discovered:'),
        )
      : r;
  }, [merged, realOnly]);

  const toggle = (key: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const expandAll = () => {
    const all = new Set<string>();
    for (const d of devices) all.add(d.deviceKey);
    setExpanded(all);
  };
  const collapseAll = () => setExpanded(new Set());

  // Stats for the header
  const totalReal = devices.filter((d) => d.registrationState === 'REGISTERED' && !!d.realUuid).length;
  const totalDiscovered = merged.filter((d) => d.deviceKey.startsWith('discovered:')).length;
  const totalLive = (() => {
    let n = 0;
    const now = Date.now();
    for (const d of merged) {
      let r =
        liveRef.current.get(d.canvasNodeId) ??
        (d.realUuid ? liveRef.current.get(d.realUuid) : undefined);
      if (!r && d.realUuid) {
        // Channel-style sensorId: <realUuid>:<channelName>
        const prefix = `${d.realUuid}:`;
        for (const [sid, val] of liveRef.current.entries()) {
          if (sid.startsWith(prefix) && (!r || val.ts > r.ts)) r = val;
        }
      }
      if (r && now - r.ts < 5000) n++;
    }
    return n;
  })();

  return (
    <div className="rounded-lg border">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b p-3">
        <div className="flex items-center gap-3">
          <h3 className="font-semibold">Device Tree</h3>
          <span className="text-xs text-muted-foreground">
            {totalLive} live · {totalReal} registered · {totalDiscovered} discovered · {devices.length} total
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setRealOnly((v) => !v)}
            className={cn(
              'rounded-full border px-2 py-0.5 text-[11px]',
              realOnly
                ? 'border-emerald-500 bg-emerald-500/10 text-emerald-700'
                : 'border-border text-muted-foreground hover:bg-muted',
            )}
            title="Hide unregistered shadows / sim-only devices"
          >
            Real devices only
          </button>
          <button
            type="button"
            onClick={expandAll}
            className="rounded border px-2 py-0.5 text-[11px] text-muted-foreground hover:bg-muted"
          >
            Expand all
          </button>
          <button
            type="button"
            onClick={collapseAll}
            className="rounded border px-2 py-0.5 text-[11px] text-muted-foreground hover:bg-muted"
          >
            Collapse all
          </button>
        </div>
      </div>

      <div className="max-h-96 overflow-auto">
        {roots.length === 0 ? (
          <div className="p-6 text-center text-sm text-muted-foreground">
            {realOnly
              ? 'No registered devices yet — register a board to populate the tree.'
              : 'No gateways in this site group.'}
          </div>
        ) : (
          roots.map((root) => (
            <TreeNode
              key={root.deviceKey}
              device={root}
              childrenByParent={childrenByParent}
              depth={0}
              liveBySensorId={liveRef.current}
              expanded={expanded}
              onToggle={toggle}
              realOnly={realOnly}
            />
          ))
        )}
      </div>
    </div>
  );
}

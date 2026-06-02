'use client';

import { useMemo, useState, useRef, useEffect } from 'react';
import { ChevronRight, ChevronDown, Radio, RadioTower, CircleDot, CircleOff, FileJson, RefreshCw, Trash2 } from 'lucide-react';
import { trpc } from '@/lib/trpc/client';
import { isBrokerMessage, useSiteInbound } from '@/hooks/use-site-inbound';
import { getDeviceType, listDeviceTypes } from '@controlai-web/shared-types';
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
  /**
   * Decoded CBOR `type` field from the last payload the bridge captured for
   * this row (e.g. `'MAIN'`). Only populated for `discovered:*` synthesized
   * rows — registered `Device` rows already carry an authoritative
   * `deviceTypeId`. Used to render a firmware-type pill in the tree.
   */
  firmwareTypeCode?: string | null;
  /**
   * Full decoded payload (CBOR → JSON, or JSON, or base64 fallback) the bridge
   * stored on the last IncomingDevice upsert. Surfaced as an expandable
   * JSON viewer under each `discovered:*` row. The bridge truncates oversized
   * payloads to `{ _truncated: true, preview: '<first N chars>' }`.
   */
  lastPayloadSnippet?: unknown;
  lastTopic?: string | null;
}

/**
 * JSON.stringify with two readability tweaks shared with LiveBrokerLog:
 *   • Node Buffer wire form `{type:'Buffer',data:[…]}` → uppercase hex
 *   • 12-byte numeric arrays (DAEJAK hwid buffers) → uppercase hex
 * BigInt is stringified instead of throwing.
 */
function prettifyJson(value: unknown): string {
  return JSON.stringify(
    value,
    (_k, v) => {
      if (
        v &&
        typeof v === 'object' &&
        !Array.isArray(v) &&
        (v as { type?: unknown }).type === 'Buffer' &&
        Array.isArray((v as { data?: unknown[] }).data)
      ) {
        const bytes = (v as { data: number[] }).data;
        return `0x${bytes.map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
      }
      if (Array.isArray(v) && v.length === 12 && v.every((n) => typeof n === 'number' && n >= 0 && n <= 255)) {
        return `0x${(v as number[]).map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
      }
      if (typeof v === 'bigint') return v.toString();
      return v;
    },
    2,
  );
}

/**
 * Look up a registered DeviceType that claims the given firmware-type code in
 * its `firmwareTypeIds[]`. Returns null for unknown codes. We sweep all
 * categories (not just `sensor`) because boards can be gateways too —
 * server-side `firmwareToDeviceTypeId` filters by sensor for matching logic;
 * the tree display has no such constraint.
 */
function lookupDeviceTypeByFirmwareCode(code: string | null | undefined) {
  if (!code) return null;
  const matches = listDeviceTypes().filter((m) => m.firmwareTypeIds.includes(code));
  return matches[0] ?? null;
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
  payloadOpen,
  onPayloadToggle,
  realOnly,
}: {
  device: DeviceRow;
  childrenByParent: Map<string, DeviceRow[]>;
  depth: number;
  liveBySensorId: Map<string, LiveReading>;
  expanded: Set<string>;
  onToggle: (key: string) => void;
  payloadOpen: Set<string>;
  onPayloadToggle: (key: string) => void;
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
  const isDiscovered = device.deviceKey.startsWith('discovered:');
  const hasPayload =
    isDiscovered && device.lastPayloadSnippet !== undefined && device.lastPayloadSnippet !== null;
  const isPayloadOpen = payloadOpen.has(device.deviceKey);

  return (
    <>
      <div
        className="group flex items-center gap-2 border-b py-1.5 pr-2 hover:bg-muted/30"
        style={{ paddingLeft: `${depth * 16 + 8}px` }}
      >
        {/* Hierarchy chevron — children only, never repurposed for payload */}
        <button
          type="button"
          onClick={() => hasKids && onToggle(device.deviceKey)}
          className={cn(
            'flex h-4 w-4 items-center justify-center text-muted-foreground',
            !hasKids && 'invisible',
          )}
          aria-label={isOpen ? '하위 디바이스 접기' : '하위 디바이스 펼치기'}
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
        {device.firmwareTypeCode ? (
          <span
            className="rounded bg-sky-500/10 px-1 py-0.5 font-mono text-[10px] text-sky-700 dark:text-sky-300"
            title="Decoded CBOR `type` field from the last payload"
          >
            {device.firmwareTypeCode}
          </span>
        ) : manifest?.firmwareTypeIds?.[0] ? (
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

        {/* Payload viewer toggle — separate from hierarchy chevron. Only
            rendered for discovered:* rows that have a captured snippet. */}
        {hasPayload ? (
          <button
            type="button"
            onClick={() => onPayloadToggle(device.deviceKey)}
            className={cn(
              'flex h-6 w-6 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-muted hover:text-foreground',
              isPayloadOpen && 'bg-muted text-foreground',
            )}
            aria-label={isPayloadOpen ? '페이로드 숨기기' : '페이로드 보기'}
            aria-pressed={isPayloadOpen}
            title={isPayloadOpen ? '페이로드 숨기기' : '디코딩된 페이로드 보기'}
          >
            <FileJson className="h-3.5 w-3.5" />
          </button>
        ) : (
          <span className="h-6 w-6" aria-hidden />
        )}
      </div>

      {/* Children — controlled solely by hierarchy chevron */}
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
              payloadOpen={payloadOpen}
              onPayloadToggle={onPayloadToggle}
              realOnly={realOnly}
            />
          ))
        : null}

      {/* Payload sub-row — controlled solely by FileJson icon */}
      {isPayloadOpen && hasPayload ? (
        <div
          className="border-b bg-muted/20 py-2 pr-3"
          style={{ paddingLeft: `${(depth + 1) * 16 + 8}px` }}
        >
          {device.lastTopic ? (
            <div className="mb-1 text-[10px] text-muted-foreground/70">
              <span className="text-muted-foreground">topic </span>
              <span className="break-all font-mono">{device.lastTopic}</span>
            </div>
          ) : null}
          <pre className="max-h-72 overflow-auto whitespace-pre rounded border bg-background p-2 font-mono text-[10px] leading-snug">
            {prettifyJson(device.lastPayloadSnippet)}
          </pre>
        </div>
      ) : null}
    </>
  );
}

export function DeviceTree({ orgId, siteGroupId }: { orgId: string; siteGroupId: string }) {
  const utils = trpc.useUtils();
  const devicesQuery = trpc.device.list.useQuery({ orgId, siteGroupId });
  const resetDiscovered = trpc.incomingDevice.resetForSiteGroup.useMutation({
    onSuccess: () => {
      void utils.incomingDevice.listForSiteGroup.invalidate({ orgId, siteGroupId });
      void utils.device.list.invalidate({ orgId, siteGroupId });
    },
  });
  const refreshAll = () => {
    void utils.incomingDevice.listForSiteGroup.invalidate({ orgId, siteGroupId });
    void utils.device.list.invalidate({ orgId, siteGroupId });
  };
  const handleReset = () => {
    if (resetDiscovered.isPending) return;
    if (!window.confirm('Reset all discovered (unregistered) devices for this site? Linked/registered devices are not affected. The bridge will repopulate the list as boards re-announce.')) return;
    resetDiscovered.mutate({ orgId, siteGroupId });
  };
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
  // Payload viewer state is intentionally separate from `expanded` so the
  // hierarchy chevron and the FileJson icon don't fight over the same
  // boolean (issue: clicking either used to toggle both).
  const [payloadOpen, setPayloadOpen] = useState<Set<string>>(new Set());
  const togglePayload = (key: string) =>
    setPayloadOpen((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const [, forceTick] = useState(0);
  // NOTE: `siteGroupId` here is the URL `[siteId]` segment, i.e. the Prisma
  // `Site` row id (DB table `SiteGroup`). IncomingDevice.rootBrokerId, on the
  // other hand, references a Broker row (DB table `Site`) — specifically the
  // pool root resolved by mqtt-bridge. We therefore can't filter
  // IncomingDevice by the SiteGroup id directly; use listForSiteGroup which
  // server-resolves the SiteGroup's Brokers and unions their rootBrokerIds.
  const discoveredDevicesQuery = trpc.incomingDevice.listForSiteGroup.useQuery({
    orgId,
    siteGroupId,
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
    // First pass: synthesize rows + index by hwid so the second pass can
    // resolve _parentHwid → parent's deviceKey.
    const synthesized: DeviceRow[] = [];
    const parentHwidByChild = new Map<string, string>(); // childDeviceKey → parentHwid
    const synthByHwid = new Map<string, DeviceRow>();   // upper-hex hwid → synthesized row
    for (const incoming of discoveredDevicesQuery.data ?? []) {
      const incomingRow = incoming as {
        id: string;
        hwid?: string | null;
        lastSeenAt?: Date | string | null;
        lastPayloadSnippet?: unknown;
      };
      const discoveredId = (incomingRow.hwid ?? '').toUpperCase();
      if (!discoveredId) continue;
      // The bridge stores the decoded CBOR payload (or a {_truncated, preview}
      // shape if oversized) on `lastPayloadSnippet`. The board firmware emits
      // a top-level `type` field (e.g. 'MAIN'); pull it out for display.
      // It also tags child rows with `_parentHwid` so we can rebuild the
      // gateway → child hierarchy here on the client.
      const snippet = incomingRow.lastPayloadSnippet;
      const snippetObj =
        snippet && typeof snippet === 'object' && !Array.isArray(snippet) ? (snippet as Record<string, unknown>) : null;
      const firmwareTypeCode =
        snippetObj && typeof snippetObj.type === 'string' ? snippetObj.type : null;
      const parentHwid =
        snippetObj && typeof snippetObj._parentHwid === 'string' ? snippetObj._parentHwid.toUpperCase() : null;
      // If the firmware code resolves to a registered DeviceType manifest,
      // use that as the deviceTypeId so `getDeviceType` produces a proper
      // displayName/category in TreeNode. Otherwise fall back to 'unknown'.
      const matched = lookupDeviceTypeByFirmwareCode(firmwareTypeCode);
      const row: DeviceRow = {
        deviceKey: `discovered:${incomingRow.id}`,
        canvasNodeId: `discovered:${discoveredId}`,
        deviceTypeId: matched?.id ?? 'unknown',
        registrationState: 'UNREGISTERED',
        realUuid: discoveredId,
        shadowUuid: discoveredId,
        parentDeviceKey: null,
        simulationDesired: false,
        lastSeenAt: incomingRow.lastSeenAt ?? null,
        firmwareTypeCode,
        lastPayloadSnippet: snippet,
        lastTopic: (incoming as { lastTopic?: string | null }).lastTopic ?? null,
      };
      synthesized.push(row);
      synthByHwid.set(discoveredId, row);
      if (parentHwid && parentHwid !== discoveredId) {
        parentHwidByChild.set(row.deviceKey, parentHwid);
      }
    }
    // Second pass: link each child to its parent discovered:* row by hwid.
    // If the parent isn't (yet) in the discovered set, leave parentDeviceKey
    // null — the child will render at the top level until the parent's
    // NBIRTH/NDATA shows up.
    for (const child of synthesized) {
      const parentHwid = parentHwidByChild.get(child.deviceKey);
      if (!parentHwid) continue;
      const parent = synthByHwid.get(parentHwid);
      if (parent) child.parentDeviceKey = parent.deviceKey;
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
            onClick={refreshAll}
            disabled={devicesQuery.isFetching || discoveredDevicesQuery.isFetching}
            className="inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] text-muted-foreground hover:bg-muted disabled:opacity-50"
            title="Re-fetch devices and discovered list"
          >
            <RefreshCw className={cn('h-3 w-3', (devicesQuery.isFetching || discoveredDevicesQuery.isFetching) && 'animate-spin')} />
            Refresh
          </button>
          <button
            type="button"
            onClick={handleReset}
            disabled={resetDiscovered.isPending}
            className="inline-flex items-center gap-1 rounded border border-red-500/40 px-2 py-0.5 text-[11px] text-red-600 hover:bg-red-500/10 disabled:opacity-50"
            title="Delete all discovered (unregistered) devices for this site"
          >
            <Trash2 className="h-3 w-3" />
            Reset discovered
          </button>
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
              payloadOpen={payloadOpen}
              onPayloadToggle={togglePayload}
              realOnly={realOnly}
            />
          ))
        )}
      </div>
    </div>
  );
}

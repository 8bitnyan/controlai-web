'use client';

import React, { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Check,
  CircleDot,
  CircleOff,
  Copy,
  Pause,
  Play,
  Radio,
  RadioTower,
  X,
} from 'lucide-react';
import { useParams } from 'next/navigation';
import { useLiveTelemetryStore } from '@/stores/live-telemetry-store';
import { trpc } from '@/lib/trpc/client';
import { cn } from '@/lib/utils';
import type { SiteGroupInboundEvent } from '@controlai-web/shared-types';
import { getDeviceType, listDeviceTypes } from '@controlai-web/shared-types';

// ---------------------------------------------------------------------------
// Payload pretty-printer
// Note: a shared util should be extracted if a fourth consumer appears.
// ---------------------------------------------------------------------------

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
      if (
        Array.isArray(v) &&
        v.length === 12 &&
        v.every((n) => typeof n === 'number' && n >= 0 && n <= 255)
      ) {
        return `0x${(v as number[]).map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
      }
      if (typeof v === 'bigint') return v.toString();
      return v;
    },
    2,
  );
}

// ---------------------------------------------------------------------------
// PayloadViewer — local; promote to shared util once three+ callers exist
// ---------------------------------------------------------------------------

function PayloadViewer({ value }: { value: unknown }) {
  const [copied, setCopied] = useState(false);

  const text = (() => {
    try {
      return prettifyJson(value);
    } catch {
      return String(value);
    }
  })();

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    } catch {
      /* clipboard unavailable */
    }
  };

  if (value === null || value === undefined) {
    return (
      <div className="rounded border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
        페이로드가 비어 있습니다.
      </div>
    );
  }

  return (
    <div className="rounded border bg-background">
      <div className="flex items-center justify-between border-b bg-muted/40 px-3 py-1.5 text-[11px] text-muted-foreground">
        <span className="font-medium text-foreground">디코딩된 페이로드</span>
        <button
          type="button"
          onClick={copy}
          aria-label="페이로드 복사"
          className="flex items-center gap-1 rounded px-2 py-0.5 text-[11px] hover:bg-muted"
        >
          {copied ? (
            <>
              <Check className="h-3 w-3" /> 복사됨
            </>
          ) : (
            <>
              <Copy className="h-3 w-3" /> 복사
            </>
          )}
        </button>
      </div>
      <pre className="max-h-96 overflow-auto whitespace-pre p-3 font-mono text-[11px] leading-snug">
        {text}
      </pre>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Throttle constant — matches sensor-io-stream's 5 Hz rate
// ---------------------------------------------------------------------------

const THROTTLE_MS = 200;

// ---------------------------------------------------------------------------
// Device lookup types
// ---------------------------------------------------------------------------

type DeviceInfo = { displayName: string; deviceTypeId: string };

export type DeviceLookup = {
  byRealUuid: Map<string, DeviceInfo>;
  byCanvasNode: Map<string, DeviceInfo>;
};

const EMPTY_LOOKUP: DeviceLookup = {
  byRealUuid: new Map(),
  byCanvasNode: new Map(),
};

const HEX24_RE = /^[0-9A-Fa-f]{24}$/;

type RawDeviceRow = {
  deviceKey?: string | null;
  canvasNodeId: string;
  deviceTypeId: string;
  realUuid?: string | null;
  parentDeviceKey?: string | null;
};

// ---------------------------------------------------------------------------
// Tree node shape (minimal — not imported from device-tree to avoid coupling)
// ---------------------------------------------------------------------------

interface TreeDeviceRow {
  deviceKey: string;
  canvasNodeId: string;
  deviceTypeId: string;
  realUuid: string | null;
  parentDeviceKey: string | null;
  firmwareTypeCode?: string | null;
}

// ---------------------------------------------------------------------------
// Pure exported helpers
// ---------------------------------------------------------------------------

/**
 * Resolves a friendly device name + hwid + firmware code from a broker event.
 *
 * Resolution order:
 *  1. clientId matches a registered device by realUuid → manifest displayName
 *  2. clientId matches a registered device by canvasNodeId → manifest displayName
 *  3. decoded.type is a known firmware code → device-type manifest displayName
 *  4. Fallback → raw clientId
 */
export function resolveEventDevice(
  event: SiteGroupInboundEvent,
  lookup: DeviceLookup,
): { name: string; hwid: string | null; firmwareCode: string | null } {
  const clientId = event.clientId ?? '';
  const upper = clientId.toUpperCase();

  // 1. Registered device by realUuid
  const byUuid = clientId ? lookup.byRealUuid.get(upper) : undefined;
  if (byUuid) return { name: byUuid.displayName, hwid: clientId, firmwareCode: null };

  // 2. Registered device by canvasNodeId (sim)
  const byCanvas = clientId ? lookup.byCanvasNode.get(clientId) : undefined;
  if (byCanvas) return { name: byCanvas.displayName, hwid: null, firmwareCode: null };

  // 3. Firmware-type manifest lookup
  const code = typeof event.decoded?.type === 'string' ? event.decoded.type : null;
  if (code) {
    const manifest = listDeviceTypes().find((m) => m.firmwareTypeIds.includes(code));
    const name = manifest?.displayName ?? code;
    const hwid = clientId && HEX24_RE.test(clientId) ? clientId : null;
    return { name, hwid, firmwareCode: code };
  }

  // 4. Raw fallback — use '—' when clientId is absent (control frames)
  if (!clientId) return { name: '—', hwid: null, firmwareCode: null };
  return { name: clientId, hwid: clientId, firmwareCode: null };
}

/**
 * Formats an event's readings as `chan=value, …` with the leading `<hwid>:`
 * prefix stripped and numeric values rounded to 3 decimal places.
 */
export function formatReadings(event: SiteGroupInboundEvent): string {
  if (!event.readings?.length) return '—';
  return event.readings
    .map((r) => {
      const chan = r.sensorId.includes(':')
        ? r.sensorId.slice(r.sensorId.lastIndexOf(':') + 1)
        : r.sensorId;
      const num = Number(r.value);
      const val = Number.isFinite(num) ? num.toFixed(3) : String(r.value);
      return `${chan}=${val}`;
    })
    .join(', ');
}

/**
 * Collects all device identifier strings for a given node and its descendants.
 * Used to build the filter set when a gateway is selected in the tree.
 */
export function collectDeviceIds(
  node: TreeDeviceRow,
  childrenByParent: Map<string, TreeDeviceRow[]>,
): Set<string> {
  const ids = new Set<string>();
  const visit = (d: TreeDeviceRow) => {
    if (d.realUuid) {
      ids.add(d.realUuid.toUpperCase());
      ids.add(d.realUuid);
    }
    ids.add(d.canvasNodeId);
    ids.add(d.canvasNodeId.toUpperCase());
    for (const child of childrenByParent.get(d.deviceKey) ?? []) {
      visit(child);
    }
  };
  visit(node);
  return ids;
}

// ---------------------------------------------------------------------------
// Left tree: firmware code → manifest helper
// ---------------------------------------------------------------------------

function lookupDeviceTypeByFirmwareCode(code: string | null | undefined) {
  if (!code) return null;
  return listDeviceTypes().find((m) => m.firmwareTypeIds.includes(code)) ?? null;
}

// ---------------------------------------------------------------------------
// Left tree node component
// ---------------------------------------------------------------------------

function BrokerTreeNode({
  device,
  childrenByParent,
  depth,
  activeNodeId,
  onSelect,
  rawLog,
}: {
  device: TreeDeviceRow;
  childrenByParent: Map<string, TreeDeviceRow[]>;
  depth: number;
  activeNodeId: string;
  onSelect: (id: string) => void;
  rawLog: SiteGroupInboundEvent[];
}) {
  const [isOpen, setIsOpen] = useState(true);
  const kids = childrenByParent.get(device.deviceKey) ?? [];
  const hasKids = kids.length > 0;
  const manifest = getDeviceType(device.deviceTypeId);
  const isGateway = manifest?.category === 'gateway';
  const isSelected = activeNodeId === device.deviceKey;
  const firmwareLabel =
    device.firmwareTypeCode ??
    (manifest?.firmwareTypeIds?.[0] ?? null);

  // Derive freshness from rawLog (events within 5s for this device's ids)
  const isFresh = useMemo(() => {
    const now = Date.now();
    const idSet = new Set<string>();
    if (device.realUuid) {
      idSet.add(device.realUuid.toUpperCase());
      idSet.add(device.realUuid);
    }
    idSet.add(device.canvasNodeId);
    for (const e of rawLog) {
      if (now - e.ts > 5000) continue;
      const cid = e.clientId ?? '';
      if (cid && (idSet.has(cid) || idSet.has(cid.toUpperCase()))) return true;
      if (device.realUuid) {
        const prefix = `${device.realUuid.toUpperCase()}:`;
        if (e.readings?.some((r) => r.sensorId.toUpperCase().startsWith(prefix))) return true;
      }
    }
    return false;
  }, [rawLog, device]);

  const displayName = manifest?.displayName ?? device.deviceTypeId;

  return (
    <>
      <div
        role="treeitem"
        aria-selected={isSelected}
        className={`flex cursor-pointer items-center gap-1.5 border-b py-1.5 pr-2 text-sm transition-colors ${
          isSelected ? 'bg-muted/50 font-medium' : 'hover:bg-muted/30'
        }`}
        style={{ paddingLeft: `${depth * 16 + 8}px` }}
        onClick={() => onSelect(device.deviceKey)}
      >
        {/* Expand/collapse chevron — invisible for leaf nodes */}
        <button
          type="button"
          onClick={(ev) => {
            ev.stopPropagation();
            if (hasKids) setIsOpen((v) => !v);
          }}
          className={`flex h-4 w-4 shrink-0 items-center justify-center text-muted-foreground ${!hasKids ? 'invisible' : ''}`}
          aria-label={isOpen ? '하위 디바이스 닫기' : '하위 디바이스 열기'}
        >
          {isOpen ? (
            <ChevronDown className="h-3 w-3" />
          ) : (
            <ChevronRight className="h-3 w-3" />
          )}
        </button>

        {/* Live dot */}
        <span
          className={`flex h-4 w-4 shrink-0 items-center justify-center ${
            isFresh ? 'text-emerald-500' : 'text-muted-foreground/30'
          }`}
          title={isFresh ? '최근 5초 내 신호 수신' : '신호 없음'}
        >
          {isFresh ? (
            <CircleDot className="h-3 w-3" />
          ) : (
            <CircleOff className="h-3 w-3" />
          )}
        </span>

        {/* Category icon */}
        {isGateway ? (
          <RadioTower className="h-3.5 w-3.5 shrink-0 text-sky-600" />
        ) : (
          <Radio className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        )}

        {/* Name */}
        <span className="truncate font-medium text-sm">{displayName}</span>

        {/* Firmware pill */}
        {firmwareLabel ? (
          <span className="shrink-0 rounded bg-sky-500/10 px-1 py-0.5 font-mono text-[10px] text-sky-700 dark:text-sky-300">
            {firmwareLabel}
          </span>
        ) : null}
      </div>

      {isOpen && hasKids
        ? kids.map((child) => (
            <BrokerTreeNode
              key={child.deviceKey}
              device={child}
              childrenByParent={childrenByParent}
              depth={depth + 1}
              activeNodeId={activeNodeId}
              onSelect={onSelect}
              rawLog={rawLog}
            />
          ))
        : null}
    </>
  );
}

// ---------------------------------------------------------------------------
// Filter state types
// ---------------------------------------------------------------------------

type SourceFilter = 'all' | 'sim' | 'board';
type TimeRangeFilter = 'all' | '1m' | '5m' | '15m';

// ---------------------------------------------------------------------------
// LiveBrokerLog
// ---------------------------------------------------------------------------

/**
 * 2-pane Live Broker Log.
 *
 * LEFT: Board/device directory tree (gateway → piggyback children). Clicking a
 * node filters the right pane to that device and its descendants.
 *
 * RIGHT: Toolbar (source, time range, live/pause, search) + flat newest-first
 * log feed with expandable detail rows.
 *
 * Does NOT open its own EventSource — the ring must be populated by a mounted
 * LiveTelemetryProvider (useSiteTelemetry / useSiteInbound) in the layout.
 */
export function LiveBrokerLog({ heightClassName = 'h-[500px] md:h-[600px]' }: { heightClassName?: string } = {}) {
  // Param extraction — works under /orgs/[orgId]/projects/[projectId]/sites/[siteId]/…
  const params = useParams();
  const orgId = Array.isArray(params.orgId) ? (params.orgId[0] ?? '') : (params.orgId ?? '');
  const siteId = Array.isArray(params.siteId) ? (params.siteId[0] ?? '') : (params.siteId ?? '');

  // -------------------------------------------------------------------------
  // Device roster — for name resolution + tree hierarchy
  // -------------------------------------------------------------------------

  const devicesQuery = trpc.device.list.useQuery(
    { orgId, siteGroupId: siteId },
    { enabled: Boolean(orgId && siteId) },
  );

  const discoveredQuery = trpc.incomingDevice.listForSiteGroup.useQuery(
    { orgId, siteGroupId: siteId, status: ['NEW'] },
    { enabled: Boolean(orgId && siteId) },
  );

  const lookup = useMemo<DeviceLookup>(() => {
    if (!devicesQuery.data?.length) return EMPTY_LOOKUP;
    const byRealUuid = new Map<string, DeviceInfo>();
    const byCanvasNode = new Map<string, DeviceInfo>();
    for (const d of devicesQuery.data) {
      const displayName = getDeviceType(d.deviceTypeId)?.displayName ?? d.deviceTypeId;
      if (d.realUuid) byRealUuid.set(d.realUuid.toUpperCase(), { displayName, deviceTypeId: d.deviceTypeId });
      byCanvasNode.set(d.canvasNodeId, { displayName, deviceTypeId: d.deviceTypeId });
    }
    return { byRealUuid, byCanvasNode };
  }, [devicesQuery.data]);

  // -------------------------------------------------------------------------
  // Merge registered + discovered into unified tree rows (mirrors device-tree)
  // -------------------------------------------------------------------------

  const registeredRows = useMemo<TreeDeviceRow[]>(() => {
    const rows = (devicesQuery.data ?? []) as RawDeviceRow[];
    return rows.map((d): TreeDeviceRow => ({
      deviceKey: d.deviceKey ?? d.canvasNodeId,
      canvasNodeId: d.canvasNodeId,
      deviceTypeId: d.deviceTypeId,
      realUuid: d.realUuid ?? null,
      parentDeviceKey: d.parentDeviceKey ?? null,
      firmwareTypeCode: null,
    }));
  }, [devicesQuery.data],
  );

  const mergedRows = useMemo<TreeDeviceRow[]>(() => {
    const synthesized: TreeDeviceRow[] = [];
    const parentHwidByChild = new Map<string, string>();
    const synthByHwid = new Map<string, TreeDeviceRow>();

    for (const incoming of discoveredQuery.data ?? []) {
      const incomingRow = incoming as {
        id: string;
        hwid?: string | null;
        lastPayloadSnippet?: unknown;
      };
      const discoveredId = (incomingRow.hwid ?? '').toUpperCase();
      if (!discoveredId) continue;

      const snippet = incomingRow.lastPayloadSnippet;
      const snippetObj =
        snippet && typeof snippet === 'object' && !Array.isArray(snippet)
          ? (snippet as Record<string, unknown>)
          : null;
      const firmwareTypeCode =
        snippetObj && typeof snippetObj.type === 'string' ? snippetObj.type : null;
      const parentHwid =
        snippetObj && typeof snippetObj._parentHwid === 'string'
          ? snippetObj._parentHwid.toUpperCase()
          : null;
      const matched = lookupDeviceTypeByFirmwareCode(firmwareTypeCode);
      const row: TreeDeviceRow = {
        deviceKey: `discovered:${incomingRow.id}`,
        canvasNodeId: `discovered:${discoveredId}`,
        deviceTypeId: matched?.id ?? 'unknown',
        realUuid: discoveredId,
        parentDeviceKey: null,
        firmwareTypeCode,
      };
      synthesized.push(row);
      synthByHwid.set(discoveredId, row);
      if (parentHwid && parentHwid !== discoveredId) {
        parentHwidByChild.set(row.deviceKey, parentHwid);
      }
    }

    for (const child of synthesized) {
      const parentHwid = parentHwidByChild.get(child.deviceKey);
      if (!parentHwid) continue;
      const parent = synthByHwid.get(parentHwid);
      if (parent) child.parentDeviceKey = parent.deviceKey;
    }

    return [...registeredRows, ...synthesized];
  }, [registeredRows, discoveredQuery.data]);

  const childrenByParent = useMemo(() => {
    const m = new Map<string, TreeDeviceRow[]>();
    for (const d of mergedRows) {
      if (!d.parentDeviceKey) continue;
      const arr = m.get(d.parentDeviceKey) ?? [];
      arr.push(d);
      m.set(d.parentDeviceKey, arr);
    }
    for (const arr of m.values()) {
      arr.sort((a, b) => {
        const an = getDeviceType(a.deviceTypeId)?.displayName ?? a.deviceTypeId;
        const bn = getDeviceType(b.deviceTypeId)?.displayName ?? b.deviceTypeId;
        return an.localeCompare(bn);
      });
    }
    return m;
  }, [mergedRows]);

  const gatewayRoots = useMemo(
    () => mergedRows.filter((d) => d.parentDeviceKey === null),
    [mergedRows],
  );

  // -------------------------------------------------------------------------
  // Throttled subscription: re-render at most ~5 Hz when ring changes
  // -------------------------------------------------------------------------

  const [, setTick] = useState(0);
  const throttleRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Pause state — subscription keeps running; rendering freezes
  const [isPaused, setIsPaused] = useState(false);
  const [frozenRows, setFrozenRows] = useState<SiteGroupInboundEvent[]>([]);
  const [missedCount, setMissedCount] = useState(0);
  const isPausedRef = useRef(isPaused);
  isPausedRef.current = isPaused;

  useEffect(() => {
    let pending = false;
    const unsub = useLiveTelemetryStore.subscribe(() => {
      if (pending) return;
      pending = true;
      throttleRef.current = setTimeout(() => {
        pending = false;
        throttleRef.current = null;
        if (isPausedRef.current) {
          setMissedCount((c) => c + 1);
        } else {
          setTick((t) => t + 1);
        }
      }, THROTTLE_MS);
    });
    return () => {
      unsub();
      if (throttleRef.current) clearTimeout(throttleRef.current);
    };
  }, []);

  const handlePauseToggle = useCallback(() => {
    setIsPaused((prev) => {
      if (prev) {
        // Resuming — sync to current ring and reset missed counter
        setMissedCount(0);
        setTick((t) => t + 1);
      } else {
        // Pausing — snapshot current rows (broker frames only)
        const current = [...useLiveTelemetryStore.getState().getRawLog()]
          .reverse()
          .filter((e) => Boolean(e.clientId || e.topic));
        setFrozenRows(current);
      }
      return !prev;
    });
  }, []);

  // Newest-first: ring stores oldest→newest; reverse for display.
  // Drop control frames (e.g. SSE handshake / ping) that carry neither clientId
  // nor topic — they are not real broker messages and would crash name resolution.
  const isBrokerFrame = (e: SiteGroupInboundEvent) => Boolean(e.clientId || e.topic);
  const liveRows = [...useLiveTelemetryStore.getState().getRawLog()]
    .reverse()
    .filter(isBrokerFrame);
  const allRows = isPaused ? frozenRows : liveRows;

  // -------------------------------------------------------------------------
  // Filter state
  // -------------------------------------------------------------------------

  const [activeNodeId, setActiveNodeId] = useState<string>('ALL');
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');
  const [timeRange, setTimeRange] = useState<TimeRangeFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Expand state for log rows — keyed by event index
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const toggleExpand = (idx: number) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });

  const hasDetail = (e: SiteGroupInboundEvent) =>
    Boolean(e.decoded ?? e.readings?.length ?? e.children?.length);

  // Device filter set — resolved from activeNodeId
  const deviceFilterIds = useMemo<Set<string> | null>(() => {
    if (activeNodeId === 'ALL') return null;
    const node = mergedRows.find((d) => d.deviceKey === activeNodeId);
    if (!node) return null;
    return collectDeviceIds(node, childrenByParent);
  }, [activeNodeId, mergedRows, childrenByParent]);

  // Time range cutoff
  const timeCutoff = useMemo(() => {
    const now = Date.now();
    if (timeRange === '1m') return now - 60_000;
    if (timeRange === '5m') return now - 300_000;
    if (timeRange === '15m') return now - 900_000;
    return null;
  }, [timeRange]);

  const anyFilterActive =
    activeNodeId !== 'ALL' ||
    sourceFilter !== 'all' ||
    timeRange !== 'all' ||
    searchQuery.trim() !== '';

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allRows.filter((e) => {
      // Device (tree selection) filter
      if (deviceFilterIds !== null) {
        const cid = e.clientId ?? '';
        const upper = cid.toUpperCase();
        const matchesClient =
          (cid && (deviceFilterIds.has(cid) || deviceFilterIds.has(upper))) ?? false;
        const matchesReading = e.readings?.some((r) => {
          const prefix = r.sensorId.toUpperCase().split(':')[0];
          return prefix ? deviceFilterIds.has(prefix) : false;
        });
        if (!matchesClient && !matchesReading) return false;
      }

      // Source filter
      if (sourceFilter !== 'all' && e.source !== sourceFilter) return false;

      // Time range filter
      if (timeCutoff !== null && e.ts < timeCutoff) return false;

      // Search
      if (q) {
        const resolved = resolveEventDevice(e, lookup);
        const hwid = resolved.hwid ?? '';
        const cid = e.clientId ?? '';
        if (
          !cid.toLowerCase().includes(q) &&
          !resolved.name.toLowerCase().includes(q) &&
          !hwid.toLowerCase().includes(q)
        ) {
          return false;
        }
      }

      return true;
    });
  }, [allRows, deviceFilterIds, sourceFilter, timeCutoff, searchQuery, lookup]);

  const clearFilters = () => {
    setActiveNodeId('ALL');
    setSourceFilter('all');
    setTimeRange('all');
    setSearchQuery('');
    setExpanded(new Set());
  };

  // -------------------------------------------------------------------------
  // Render
  // -------------------------------------------------------------------------

  return (
    <div className={cn('flex flex-col overflow-hidden rounded-lg border bg-background md:flex-row', heightClassName)}>
      {/* ------------------------------------------------------------------ */}
      {/* LEFT: Board directory tree                                          */}
      {/* ------------------------------------------------------------------ */}
      <div
        role="tree"
        aria-label="디바이스 계층 트리"
        className="w-full overflow-y-auto border-b md:w-64 md:shrink-0 md:border-b-0 md:border-r"
      >
        {/* "전체 / All" pinned root */}
        <div
          role="treeitem"
          aria-selected={activeNodeId === 'ALL'}
          className={`flex cursor-pointer items-center gap-1.5 border-b px-3 py-1.5 text-sm font-medium transition-colors ${
            activeNodeId === 'ALL' ? 'bg-muted/50' : 'hover:bg-muted/30'
          }`}
          onClick={() => setActiveNodeId('ALL')}
        >
          <RadioTower className="h-3.5 w-3.5 text-muted-foreground" />
          <span>전체 / All</span>
        </div>

        {/* Gateway roots + their children */}
        {gatewayRoots.map((root) => (
          <BrokerTreeNode
            key={root.deviceKey}
            device={root}
            childrenByParent={childrenByParent}
            depth={0}
            activeNodeId={activeNodeId}
            onSelect={setActiveNodeId}
            rawLog={liveRows}
          />
        ))}

        {gatewayRoots.length === 0 && (
          <div className="p-4 text-center text-xs text-muted-foreground">
            게이트웨이 없음
          </div>
        )}
      </div>

      {/* ------------------------------------------------------------------ */}
      {/* RIGHT: Toolbar + log feed                                           */}
      {/* ------------------------------------------------------------------ */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Toolbar */}
        <div className="flex flex-wrap items-center gap-2 border-b bg-muted/20 p-2">
          {/* Source toggle */}
          <div className="flex items-center overflow-hidden rounded border text-[11px]">
            {(['all', 'sim', 'board'] as SourceFilter[]).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setSourceFilter(s)}
                className={`px-2 py-1 transition-colors ${
                  sourceFilter === s
                    ? 'bg-foreground text-background'
                    : 'text-muted-foreground hover:bg-muted'
                }`}
              >
                {s === 'all' ? '전체' : s === 'sim' ? 'Sim' : 'Board'}
              </button>
            ))}
          </div>

          {/* Time range */}
          <select
            value={timeRange}
            onChange={(e) => setTimeRange(e.target.value as TimeRangeFilter)}
            className="rounded border bg-background px-1.5 py-1 text-[11px] text-muted-foreground"
            aria-label="시간 범위 필터"
          >
            <option value="all">시간: 전체</option>
            <option value="1m">최근 1분</option>
            <option value="5m">최근 5분</option>
            <option value="15m">최근 15분</option>
          </select>

          {/* Pause toggle */}
          <button
            type="button"
            onClick={handlePauseToggle}
            aria-label={isPaused ? '로그 갱신 재개' : '로그 갱신 일시정지'}
            className={`flex items-center gap-1 rounded border px-2 py-1 text-[11px] transition-colors ${
              isPaused
                ? 'border-amber-500/50 bg-amber-500/10 text-amber-700'
                : 'text-muted-foreground hover:bg-muted'
            }`}
          >
            {isPaused ? (
              <>
                <Play className="h-3 w-3" />
                재개
              </>
            ) : (
              <>
                <Pause className="h-3 w-3" />
                일시정지
              </>
            )}
          </button>

          {/* Search */}
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setExpanded(new Set());
            }}
            placeholder="이름, clientId, hwid 검색…"
            className="w-48 rounded border bg-background px-2 py-1 text-[11px] placeholder:text-muted-foreground/60 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          />

          {/* Result count + clear */}
          <span className="ml-auto text-[11px] text-muted-foreground">
            {filtered.length}/{allRows.length}
          </span>
          {anyFilterActive ? (
            <button
              type="button"
              onClick={clearFilters}
              className="flex items-center gap-0.5 text-[11px] text-muted-foreground hover:text-foreground"
            >
              <X className="h-3 w-3" />
              필터 초기화
            </button>
          ) : null}
        </div>

        {/* Pause banner */}
        {isPaused && missedCount > 0 ? (
          <div className="mx-2 mt-1 rounded bg-amber-500/15 px-2 py-1 text-xs text-amber-700">
            일시정지됨 ({missedCount}개의 새 메시지 숨김)
          </div>
        ) : null}

        {/* Log feed */}
        <div className="min-h-0 flex-1 overflow-y-auto">
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-background">
              <tr className="text-left text-muted-foreground">
                <th className="w-4 py-1 pr-1" />
                <th className="py-1 pr-2">time</th>
                <th className="py-1 pr-2">msgType</th>
                <th className="py-1 pr-2">device</th>
                <th className="py-1 pr-2">source</th>
                <th className="py-1">readings</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((e, idx) => {
                const isOpen = expanded.has(idx);
                const canExpand = hasDetail(e);
                const resolved = resolveEventDevice(e, lookup);
                const shortHwid = resolved.hwid
                  ? `${resolved.hwid.slice(0, 8)}…${resolved.hwid.slice(-4)}`
                  : null;

                return (
                  <Fragment key={`${e.ts}-${e.clientId}-${idx}`}>
                    <tr
                      className={`border-t ${canExpand ? 'cursor-pointer hover:bg-muted/30' : ''}`}
                      onClick={() => canExpand && toggleExpand(idx)}
                    >
                      <td className="py-1 pr-1 align-top">
                        {canExpand ? (
                          isOpen ? (
                            <ChevronDown className="h-3 w-3 text-muted-foreground" />
                          ) : (
                            <ChevronRight className="h-3 w-3 text-muted-foreground" />
                          )
                        ) : null}
                      </td>
                      <td className="py-1 pr-2 tabular-nums">
                        {new Date(e.ts).toLocaleTimeString()}
                      </td>
                      <td className="py-1 pr-2">{e.msgType}</td>
                      <td className="max-w-[16rem] py-1 pr-2" title={e.clientId}>
                        <div className="flex flex-wrap items-center gap-1">
                          <span className="font-medium">{resolved.name}</span>
                          {resolved.firmwareCode ? (
                            <span className="rounded bg-sky-500/10 px-1 py-0.5 font-mono text-[10px] text-sky-700 dark:text-sky-300">
                              {resolved.firmwareCode}
                            </span>
                          ) : null}
                        </div>
                        {shortHwid ? (
                          <div className="font-mono text-[10px] text-muted-foreground">
                            {shortHwid}
                          </div>
                        ) : null}
                      </td>
                      <td className="py-1 pr-2">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] ${
                            e.source === 'board'
                              ? 'bg-emerald-500/15 text-emerald-600'
                              : 'bg-sky-500/15 text-sky-600'
                          }`}
                        >
                          {e.source}
                        </span>
                      </td>
                      <td className="max-w-[28rem] truncate py-1 font-mono text-muted-foreground">
                        {formatReadings(e)}
                      </td>
                    </tr>

                    {isOpen ? (
                      <tr className="border-t bg-muted/20">
                        <td colSpan={6} className="p-3">
                          <div className="space-y-2">
                            <div className="text-[11px] text-muted-foreground">
                              <span className="font-medium">topic:</span>{' '}
                              <span className="font-mono">{e.topic}</span>
                            </div>

                            {e.payloadSummary ? (
                              <div className="text-[11px] text-muted-foreground">
                                <span className="font-medium">summary:</span>{' '}
                                <span className="font-mono">{e.payloadSummary}</span>
                              </div>
                            ) : null}

                            {e.readings?.length ? (
                              <details className="rounded border bg-background p-2">
                                <summary className="cursor-pointer text-[11px] font-medium">
                                  readings ({e.readings.length})
                                </summary>
                                <pre className="mt-2 max-h-64 overflow-auto text-[10px] leading-relaxed">
                                  {prettifyJson(e.readings)}
                                </pre>
                              </details>
                            ) : null}

                            {e.children?.length ? (
                              <details className="rounded border bg-background p-2" open>
                                <summary className="cursor-pointer text-[11px] font-medium">
                                  piggybacked children ({e.children.length})
                                </summary>
                                <pre className="mt-2 max-h-64 overflow-auto text-[10px] leading-relaxed">
                                  {prettifyJson(e.children)}
                                </pre>
                              </details>
                            ) : null}

                            {e.decoded ? <PayloadViewer value={e.decoded} /> : null}
                          </div>
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })}

              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-4 text-center text-muted-foreground">
                    {allRows.length === 0 ? '대기 중…' : '필터에 맞는 메시지 없음'}
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

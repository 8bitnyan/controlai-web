'use client';
import { Fragment, useMemo, useState } from 'react';
import { ChevronRight, ChevronDown } from 'lucide-react';
import { isBrokerMessage, useSiteInbound } from '@/hooks/use-site-inbound';
import { trpc } from '@/lib/trpc/client';
import { getDeviceType, listDeviceTypes } from '@controlai-web/shared-types';

type Row = {
  /** Stable per-row id used for expand-collapse + React key. */
  rowId: string;
  ts: number;
  source: string;
  clientId: string;
  msgType: string;
  sensorId?: string;
  value?: number;
  topic: string;
  /** Derived: Device DB row if found, otherwise manifest-by-firmware-type. */
  deviceTypeId?: string;
  deviceLabel?: string;
  firmwareType?: string;
  parentDeviceKey?: string | null;
  /** True when no Device row matched — the device was identified purely from
   *  the wire payload (clientId hwid + decoded.type → manifest). */
  discovered?: boolean;
  /** Full inbound payload — surfaced for the expanded row JSON viewer. */
  fullPayload?: {
    payloadSummary: string;
    readings?: Array<{ sensorId: string; value: number; ts: number }>;
    children?: Array<Record<string, unknown>>;
    decoded?: Record<string, unknown>;
  };
};

/**
 * Pretty-print a JSON value, normalizing the two cases that aren't human-
 * friendly out of the box:
 *   - Node Buffer wire format `{type:'Buffer', data:[…]}` → uppercase hex string
 *   - Numeric arrays of length 12 (DAEJAK hwid byte buffers) → uppercase hex
 * Manifest-agnostic — works for any future firmware that sends byte buffers.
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

const ALL_MSG_TYPES = ['NBIRTH', 'NDATA', 'NDEATH', 'DBIRTH', 'DDATA', 'DDEATH'] as const;
const ALL_SOURCES = ['sim', 'board'] as const;

interface DeviceRow {
  canvasNodeId: string;
  realUuid?: string | null;
  deviceTypeId: string;
  parentDeviceKey?: string | null;
}

/**
 * Generic sensorId → Device lookup. Matches on Device.canvasNodeId (simulator
 * source) OR Device.realUuid (post-registration hardware id). Works for any
 * device type registered in the manifest registry — no DAEJAK_*-specific code.
 */
function buildSensorLookup(devices: DeviceRow[]) {
  const byCanvas = new Map<string, DeviceRow>();
  const byUuid = new Map<string, DeviceRow>();
  for (const d of devices) {
    byCanvas.set(d.canvasNodeId, d);
    if (d.realUuid) byUuid.set(d.realUuid, d);
  }
  return (sensorId: string): DeviceRow | undefined => {
    const direct = byCanvas.get(sensorId) ?? byUuid.get(sensorId);
    if (direct) return direct;
    // DAEJAK D-channel sensorIds are `<realUuidHex>:<channelName>`; strip
    // the suffix and retry against the hardware-uuid index.
    const colon = sensorId.indexOf(':');
    if (colon > 0) return byUuid.get(sensorId.slice(0, colon));
    return undefined;
  };
}

/**
 * Resolve a firmware code (e.g. 'DAEJAK_VM') to a registered manifest by
 * searching every manifest's firmwareTypeIds. Manifest-agnostic — any future
 * code automatically resolves once its manifest is added.
 */
function findManifestByFirmwareType(firmwareType: string | undefined) {
  if (!firmwareType) return undefined;
  for (const m of listDeviceTypes()) {
    if (m.firmwareTypeIds?.includes(firmwareType)) return m;
  }
  return undefined;
}

/**
 * Enrich a row in three escalating fallbacks so unregistered hardware still
 * gets a Device column:
 *   1. sensorId → Device.canvasNodeId or Device.realUuid (+ channel suffix)
 *   2. clientId → Device.realUuid (gateway-level NDATA without sensorId)
 *   3. decoded.type → manifest.firmwareTypeIds (discovered hardware, no row)
 */
function enrichRow(
  base: Omit<Row, 'deviceTypeId' | 'deviceLabel' | 'firmwareType' | 'parentDeviceKey' | 'discovered'>,
  lookup: ReturnType<typeof buildSensorLookup>,
  decodedType: string | undefined,
): Row {
  // 1) sensorId → Device row
  if (base.sensorId) {
    const device = lookup(base.sensorId);
    if (device) {
      const manifest = getDeviceType(device.deviceTypeId);
      return {
        ...base,
        deviceTypeId: device.deviceTypeId,
        deviceLabel: manifest?.displayName ?? device.deviceTypeId,
        firmwareType: manifest?.firmwareTypeIds?.[0],
        parentDeviceKey: device.parentDeviceKey ?? null,
      };
    }
  }
  // 2) clientId (24-hex hwid) → Device.realUuid (gateway-level rows w/o sensorId)
  if (/^[0-9A-Fa-f]{24}$/.test(base.clientId)) {
    const device = lookup(base.clientId.toUpperCase());
    if (device) {
      const manifest = getDeviceType(device.deviceTypeId);
      return {
        ...base,
        deviceTypeId: device.deviceTypeId,
        deviceLabel: manifest?.displayName ?? device.deviceTypeId,
        firmwareType: manifest?.firmwareTypeIds?.[0],
        parentDeviceKey: device.parentDeviceKey ?? null,
      };
    }
  }
  // 3) decoded.type → manifest by firmwareTypeIds (discovered, no Device row)
  const manifest = findManifestByFirmwareType(decodedType);
  if (manifest) {
    return {
      ...base,
      deviceTypeId: manifest.id,
      deviceLabel: manifest.displayName,
      firmwareType: manifest.firmwareTypeIds?.[0] ?? decodedType,
      discovered: true,
    };
  }
  // Last resort: surface the raw firmware code so the column isn't blank.
  if (decodedType) {
    return {
      ...base,
      firmwareType: decodedType,
      deviceLabel: decodedType,
      discovered: true,
    };
  }
  return base;
}

function Chip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-full border px-2 py-0.5 text-[11px] transition ${
        active
          ? 'border-primary bg-primary text-primary-foreground'
          : 'border-border bg-background text-muted-foreground hover:bg-muted'
      }`}
    >
      {children}
    </button>
  );
}

export function LiveBrokerLog({ orgId, siteGroupId }: { orgId: string; siteGroupId: string }) {
  const poolId = siteGroupId;
  const [rows, setRows] = useState<Row[]>([]);
  const [status, setStatus] = useState<'connecting' | 'connected' | 'error' | 'disconnected'>(
    'disconnected',
  );
  const [sources, setSources] = useState<Set<string>>(new Set(ALL_SOURCES));
  const [msgTypes, setMsgTypes] = useState<Set<string>>(new Set(ALL_MSG_TYPES));
  const [clientFilter, setClientFilter] = useState<string>('');
  const [sensorFilter, setSensorFilter] = useState<string>('');
  const [deviceTypeFilter, setDeviceTypeFilter] = useState<string>('');
  /** rowIds whose full-payload JSON viewer is open. */
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const toggleExpand = (rowId: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(rowId)) next.delete(rowId);
      else next.add(rowId);
      return next;
    });

  // Cached siteGroup device roster — used to enrich every inbound reading with
  // its manifest-derived display name + firmware type tag. Refreshes
  // automatically whenever a Device is added/updated via tRPC mutations.
  const devicesQuery = trpc.device.list.useQuery({ orgId, siteGroupId });
  const lookup = useMemo(
    () =>
      buildSensorLookup(
        (devicesQuery.data as DeviceRow[] | undefined) ?? [],
      ),
    [devicesQuery.data],
  );

  useSiteInbound({
    orgId,
    siteGroupId: poolId,
    enabled: true,
    onStatusChange: setStatus,
    onMessage: (msg) => {
      if (!isBrokerMessage(msg)) return;
      const payload = msg.payload as {
        ts: number;
        source: string;
        clientId: string;
        msgType: string;
        payloadSummary: string;
        readings?: Array<{ sensorId: string; value: number; ts?: number }>;
        children?: Array<Record<string, unknown>>;
        decoded?: Record<string, unknown>;
      };
      const decodedType =
        payload.decoded && typeof (payload.decoded as { type?: unknown }).type === 'string'
          ? ((payload.decoded as { type: string }).type)
          : undefined;
      // Snapshot of every wire-side field, attached to each row so the user can
      // expand to see the raw CBOR-decoded payload, piggybacked children, and
      // the firmware's summary string.
      const fullPayload: Row['fullPayload'] = {
        payloadSummary: payload.payloadSummary,
        readings: payload.readings?.map((r) => ({ sensorId: r.sensorId, value: r.value, ts: r.ts ?? payload.ts ?? Date.now() })),
        children: payload.children,
        decoded: payload.decoded,
      };
      // Cheap monotonic-ish rowId — ts may collide for fan-out readings, so
      // suffix with index + sensorId.
      const mkId = (suffix: string) => `${payload.ts}-${payload.msgType}-${payload.clientId}-${suffix}`;
      const next: Row[] = payload.readings?.length
        ? payload.readings.map((r: { sensorId: string; value: number; ts?: number }, idx) =>
            enrichRow(
              {
                rowId: mkId(`${idx}-${r.sensorId}`),
                ts: r.ts ?? payload.ts ?? Date.now(),
                source: payload.source,
                clientId: payload.clientId,
                msgType: payload.msgType,
                sensorId: r.sensorId,
                value: r.value,
                topic: msg.topic,
                fullPayload,
              },
              lookup,
              decodedType,
            ),
          )
        : [
            enrichRow(
              {
                rowId: mkId('summary'),
                ts: payload.ts,
                source: payload.source,
                clientId: payload.clientId,
                msgType: payload.msgType,
                topic: msg.topic,
                fullPayload,
              },
              lookup,
              decodedType,
            ),
          ];
      setRows((prev) => [...next, ...prev].slice(0, 500));
    },
  });

  const distinctClientIds = useMemo(
    () =>
      Array.from(
        new Set(rows.map((r) => r.clientId).filter((v): v is string => typeof v === 'string' && v.length > 0)),
      ).sort(),
    [rows],
  );
  const distinctSensorIds = useMemo(
    () =>
      Array.from(
        new Set(rows.map((r) => r.sensorId).filter((v): v is string => typeof v === 'string' && v.length > 0)),
      ).sort(),
    [rows],
  );
  const distinctDeviceTypes = useMemo(() => {
    const m = new Map<string, string>();
    for (const r of rows) {
      if (!r.deviceTypeId) continue;
      if (!m.has(r.deviceTypeId)) m.set(r.deviceTypeId, r.deviceLabel ?? r.deviceTypeId);
    }
    return Array.from(m.entries()).sort((a, b) => a[1].localeCompare(b[1]));
  }, [rows]);

  const filtered = useMemo(
    () =>
      rows.filter((r) => {
        if (!sources.has(r.source)) return false;
        if (!msgTypes.has(r.msgType)) return false;
        if (clientFilter && r.clientId !== clientFilter) return false;
        if (sensorFilter && r.sensorId !== sensorFilter) return false;
        if (deviceTypeFilter && r.deviceTypeId !== deviceTypeFilter) return false;
        return true;
      }),
    [rows, sources, msgTypes, clientFilter, sensorFilter, deviceTypeFilter],
  );

  const toggle = (set: Set<string>, value: string, apply: (next: Set<string>) => void) => {
    const next = new Set(set);
    if (next.has(value)) next.delete(value);
    else next.add(value);
    apply(next);
  };

  return (
    <div className="rounded-lg border p-3">
      <div className="mb-2 flex items-center justify-between">
        <h3 className="font-semibold">Live Broker Log</h3>
        <span className="text-xs text-muted-foreground">
          {status} · {filtered.length}/{rows.length}
        </span>
      </div>

      <div className="mb-3 flex flex-col gap-2 border-b pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-medium text-muted-foreground w-16">Source</span>
          {ALL_SOURCES.map((s) => (
            <Chip
              key={s}
              active={sources.has(s)}
              onClick={() => toggle(sources, s, setSources)}
            >
              {s}
            </Chip>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-medium text-muted-foreground w-16">Type</span>
          {ALL_MSG_TYPES.map((t) => (
            <Chip
              key={t}
              active={msgTypes.has(t)}
              onClick={() => toggle(msgTypes, t, setMsgTypes)}
            >
              {t}
            </Chip>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-[11px]">
            <span className="font-medium text-muted-foreground w-16">Gateway</span>
            <select
              value={clientFilter}
              onChange={(e) => setClientFilter(e.target.value)}
              className="rounded border bg-background px-2 py-1 text-[11px] max-w-[18rem]"
            >
              <option value="">All ({distinctClientIds.length})</option>
              {distinctClientIds.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>

          <label className="flex items-center gap-2 text-[11px]">
            <span className="font-medium text-muted-foreground">Sensor</span>
            <select
              value={sensorFilter}
              onChange={(e) => setSensorFilter(e.target.value)}
              className="rounded border bg-background px-2 py-1 text-[11px] max-w-[18rem]"
            >
              <option value="">All ({distinctSensorIds.length})</option>
              {distinctSensorIds.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>

          <label className="flex items-center gap-2 text-[11px]">
            <span className="font-medium text-muted-foreground">Device</span>
            <select
              value={deviceTypeFilter}
              onChange={(e) => setDeviceTypeFilter(e.target.value)}
              className="rounded border bg-background px-2 py-1 text-[11px] max-w-[18rem]"
            >
              <option value="">All ({distinctDeviceTypes.length})</option>
              {distinctDeviceTypes.map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      <div className="max-h-80 overflow-auto">
        <table className="w-full text-xs">
          <thead className="sticky top-0 bg-background">
            <tr className="text-left text-muted-foreground">
              <th className="py-1 pr-1 w-4"></th>
              <th className="py-1 pr-2">time</th>
              <th className="py-1 pr-2">source</th>
              <th className="py-1 pr-2">clientId</th>
              <th className="py-1 pr-2">msgType</th>
              <th className="py-1 pr-2">device</th>
              <th className="py-1 pr-2">sensorId</th>
              <th className="py-1 pr-2">value</th>
              <th className="py-1">topic</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((r) => {
              const isOpen = expanded.has(r.rowId);
              const hasDetail = !!r.fullPayload?.decoded || !!r.fullPayload?.children?.length || !!r.fullPayload?.readings?.length;
              return (
                <Fragment key={r.rowId}>
                  <tr
                    className={`border-t ${hasDetail ? 'cursor-pointer hover:bg-muted/30' : ''}`}
                    onClick={() => hasDetail && toggleExpand(r.rowId)}
                  >
                    <td className="py-1 pr-1 align-top">
                      {hasDetail ? (
                        isOpen ? (
                          <ChevronDown className="h-3 w-3 text-muted-foreground" />
                        ) : (
                          <ChevronRight className="h-3 w-3 text-muted-foreground" />
                        )
                      ) : null}
                    </td>
                    <td className="py-1 pr-2 tabular-nums">
                      {new Date(r.ts).toLocaleTimeString()}
                    </td>
                    <td className="py-1 pr-2">
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] ${
                          r.source === 'board'
                            ? 'bg-emerald-500/15 text-emerald-600'
                            : 'bg-sky-500/15 text-sky-600'
                        }`}
                      >
                        {r.source}
                      </span>
                    </td>
                    <td className="py-1 pr-2 font-mono">{r.clientId}</td>
                    <td className="py-1 pr-2">{r.msgType}</td>
                    <td className="py-1 pr-2">
                      {r.deviceLabel ? (
                        <span className="inline-flex items-center gap-1">
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                              r.discovered
                                ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                                : 'bg-muted'
                            }`}
                            title={r.discovered ? 'Discovered on the wire — no Device row yet' : undefined}
                          >
                            {r.deviceLabel}
                          </span>
                          {r.firmwareType ? (
                            <span className="font-mono text-[10px] text-muted-foreground">
                              {r.firmwareType}
                            </span>
                          ) : null}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="py-1 pr-2 font-mono">{r.sensorId ?? '—'}</td>
                    <td className="py-1 pr-2 tabular-nums">
                      {typeof r.value === 'number' ? r.value.toFixed(3) : '—'}
                    </td>
                    <td className="py-1 font-mono text-muted-foreground truncate max-w-[20rem]">
                      {r.topic}
                    </td>
                  </tr>
                  {isOpen && r.fullPayload ? (
                    <tr className="border-t bg-muted/20">
                      <td colSpan={9} className="p-3">
                        <div className="space-y-2">
                          {r.fullPayload.payloadSummary ? (
                            <div className="text-[11px] text-muted-foreground">
                              <span className="font-medium">summary:</span>{' '}
                              <span className="font-mono">{r.fullPayload.payloadSummary}</span>
                            </div>
                          ) : null}
                          {r.fullPayload.readings?.length ? (
                            <details className="rounded border bg-background p-2">
                              <summary className="cursor-pointer text-[11px] font-medium">
                                readings ({r.fullPayload.readings.length})
                              </summary>
                              <pre className="mt-2 max-h-64 overflow-auto text-[10px] leading-relaxed">
                                {prettifyJson(r.fullPayload.readings)}
                              </pre>
                            </details>
                          ) : null}
                          {r.fullPayload.children?.length ? (
                            <details
                              className="rounded border bg-background p-2"
                              open
                            >
                              <summary className="cursor-pointer text-[11px] font-medium">
                                piggybacked children ({r.fullPayload.children.length})
                              </summary>
                              <pre className="mt-2 max-h-64 overflow-auto text-[10px] leading-relaxed">
                                {prettifyJson(r.fullPayload.children)}
                              </pre>
                            </details>
                          ) : null}
                          {r.fullPayload.decoded ? (
                            <details className="rounded border bg-background p-2" open>
                              <summary className="cursor-pointer text-[11px] font-medium">
                                decoded payload (CBOR)
                              </summary>
                              <pre className="mt-2 max-h-96 overflow-auto text-[10px] leading-relaxed">
                                {prettifyJson(r.fullPayload.decoded)}
                              </pre>
                            </details>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ) : null}
                </Fragment>
              );
            })}
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={9} className="py-4 text-center text-muted-foreground">
                  {rows.length === 0 ? 'Waiting for messages…' : 'No messages match filters.'}
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </div>
  );
}

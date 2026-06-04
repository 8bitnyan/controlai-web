'use client';

import React, { Fragment, useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, Copy, Check } from 'lucide-react';
import { useLiveTelemetryStore } from '@/stores/live-telemetry-store';
import type { SiteGroupInboundEvent } from '@controlai-web/shared-types';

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
// Reading summary helper
// ---------------------------------------------------------------------------

function readingsSummary(readings: SiteGroupInboundEvent['readings']): string {
  if (!readings?.length) return '—';
  return readings.map((r) => `${r.sensorId}=${r.value}`).join(', ');
}

// ---------------------------------------------------------------------------
// LiveBrokerLog
// ---------------------------------------------------------------------------

/**
 * Renders a live, newest-first feed of broker events from the shared
 * live-telemetry-store raw ring. Does NOT open its own EventSource —
 * the ring must be populated by a mounted useSiteTelemetry provider
 * (or by the host component's useSiteInbound calling ingestRaw).
 *
 * Mount alongside the unchanged IncomingDevicesTable on the incoming page.
 */
export function LiveBrokerLog() {
  // Throttled subscription: re-render at most ~5 Hz when the ring changes.
  const [, setTick] = useState(0);
  const throttleRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let pending = false;
    const unsub = useLiveTelemetryStore.subscribe(() => {
      if (pending) return;
      pending = true;
      throttleRef.current = setTimeout(() => {
        pending = false;
        throttleRef.current = null;
        setTick((t) => t + 1);
      }, THROTTLE_MS);
    });
    return () => {
      unsub();
      if (throttleRef.current) clearTimeout(throttleRef.current);
    };
  }, []);

  // Newest-first: ring stores oldest→newest; reverse for display.
  const rawLog = useLiveTelemetryStore.getState().getRawLog();
  const rows = [...rawLog].reverse();

  // Filter state
  const [hwid, setHwid] = useState('');

  const filtered = hwid.trim()
    ? rows.filter((e) => {
        const q = hwid.trim().toLowerCase();
        if (e.clientId.toLowerCase().includes(q)) return true;
        return e.readings?.some((r) => r.sensorId.toLowerCase().includes(q)) ?? false;
      })
    : rows;

  // Expand state — keyed by event index in the reversed array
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

  return (
    <div className="rounded-lg border p-3">
      <div className="mb-2 flex items-center justify-between">
        <h3 className="font-semibold">Live Broker Log</h3>
        <span className="text-xs text-muted-foreground">
          {filtered.length}/{rows.length} events
        </span>
      </div>

      {/* Device / hwid filter */}
      <div className="mb-3 flex items-center gap-2 border-b pb-3">
        <label className="flex items-center gap-2 text-[11px]">
          <span className="font-medium text-muted-foreground">Device / hwid</span>
          <input
            type="text"
            value={hwid}
            onChange={(e) => {
              setHwid(e.target.value);
              setExpanded(new Set());
            }}
            placeholder="Filter by clientId or sensorId…"
            className="rounded border bg-background px-2 py-1 text-[11px] w-60 placeholder:text-muted-foreground/60"
          />
        </label>
        {hwid && (
          <button
            type="button"
            onClick={() => { setHwid(''); setExpanded(new Set()); }}
            className="text-[11px] text-muted-foreground hover:text-foreground"
          >
            Clear
          </button>
        )}
      </div>

      <div className="max-h-80 overflow-auto">
        <table className="w-full text-xs">
          <thead className="sticky top-0 bg-background">
            <tr className="text-left text-muted-foreground">
              <th className="py-1 pr-1 w-4" />
              <th className="py-1 pr-2">time</th>
              <th className="py-1 pr-2">msgType</th>
              <th className="py-1 pr-2">clientId</th>
              <th className="py-1 pr-2">source</th>
              <th className="py-1">readings</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((e, idx) => {
              const isOpen = expanded.has(idx);
              const canExpand = hasDetail(e);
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
                    <td className="py-1 pr-2 font-mono truncate max-w-[16rem]">{e.clientId}</td>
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
                    <td className="py-1 font-mono text-muted-foreground truncate max-w-[28rem]">
                      {readingsSummary(e.readings)}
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

                          {e.decoded ? (
                            <PayloadViewer value={e.decoded} />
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
                <td colSpan={6} className="py-4 text-center text-muted-foreground">
                  {rows.length === 0 ? 'Waiting for messages…' : 'No messages match filter.'}
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </div>
  );
}

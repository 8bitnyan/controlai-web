'use client';

import React, { useMemo, useState } from 'react';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Skeleton } from '@/components/ui/skeleton';
import { useWidgetData, type WidgetDataPoint } from '@/hooks/use-widget-data';
import type { WidgetComponentProps } from '@/components/dashboard/widget-types';
import type { DataTableWidgetConfig } from '@controlai-web/shared-types';

// ─── Helpers ───────────────────────────────────────────────────────────────────

/** Returns a human-readable relative time string, e.g. "3s ago", "2m ago". */
function relativeTime(ts: number): string {
  const diffMs = Date.now() - ts;
  const diffSec = Math.floor(diffMs / 1_000);
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour}h ago`;
  const diffDay = Math.floor(diffHour / 24);
  return `${diffDay}d ago`;
}

// ─── Column types ──────────────────────────────────────────────────────────────

type SortKey = keyof WidgetDataPoint;
type SortDir = 'asc' | 'desc';

// ─── Component ────────────────────────────────────────────────────────────────

export function DataTableWidget({
  config,
  orgId,
  siteId,
}: WidgetComponentProps<DataTableWidgetConfig>) {
  const pageSize = config.pageSize ?? 20;

  const [sortKey, setSortKey] = useState<SortKey>('ts');
  const [sortDir, setSortDir] = useState<SortDir>('desc');
  const [page, setPage] = useState(0);

  const { rows, isLoading, isEmpty, historyUnavailable } = useWidgetData({
    orgId,
    siteId,
    bindings: config.bindings,
  });

  // ── Sort ──
  const sorted = useMemo<WidgetDataPoint[]>(() => {
    return [...rows].sort((a, b) => {
      const av = a[sortKey];
      const bv = b[sortKey];
      if (typeof av === 'number' && typeof bv === 'number') {
        return sortDir === 'asc' ? av - bv : bv - av;
      }
      const as = String(av);
      const bs = String(bv);
      const cmp = as.localeCompare(bs);
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [rows, sortKey, sortDir]);

  // ── Pagination ──
  const totalPages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const safePageIndex = Math.min(page, totalPages - 1);
  const pageRows = sorted.slice(safePageIndex * pageSize, (safePageIndex + 1) * pageSize);

  function handleSort(key: SortKey) {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
    setPage(0);
  }

  function sortIndicator(key: SortKey) {
    if (sortKey !== key) return null;
    return (
      <span className="ml-1 opacity-60">{sortDir === 'asc' ? '↑' : '↓'}</span>
    );
  }

  // ── Empty / unconfigured state ──
  if (isEmpty) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 rounded border border-dashed border-border p-4">
        <span className="text-sm text-muted-foreground">No bindings configured</span>
        <span className="text-xs text-muted-foreground">Open settings to add a data binding.</span>
      </div>
    );
  }

  // ── Loading state ──
  if (isLoading) {
    return (
      <div className="flex h-full flex-col gap-2 p-2">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-5 w-full rounded" />
        ))}
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col gap-1 overflow-hidden">
      {/* History-unavailable banner */}
      {historyUnavailable && (
        <div className="shrink-0 rounded bg-accent/50 px-2 py-1 text-xs text-accent-foreground">
          Live data only — history unavailable
        </div>
      )}

      {/* No-data zero state */}
      {rows.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-1">
          <span className="text-sm text-muted-foreground">--</span>
          <span className="text-xs text-muted-foreground">Awaiting telemetry…</span>
        </div>
      ) : (
        <>
          {/* Scrollable table area */}
          <div className="min-h-0 flex-1 overflow-y-auto">
            <Table>
              <TableHeader className="sticky top-0 bg-card">
                <TableRow>
                  <TableHead
                    className="cursor-pointer select-none py-1 px-2 text-xs"
                    onClick={() => handleSort('ts')}
                  >
                    Time{sortIndicator('ts')}
                  </TableHead>
                  <TableHead
                    className="cursor-pointer select-none py-1 px-2 text-xs"
                    onClick={() => handleSort('deviceKey')}
                  >
                    Device{sortIndicator('deviceKey')}
                  </TableHead>
                  <TableHead
                    className="cursor-pointer select-none py-1 px-2 text-xs"
                    onClick={() => handleSort('metric')}
                  >
                    Metric{sortIndicator('metric')}
                  </TableHead>
                  <TableHead
                    className="cursor-pointer select-none py-1 px-2 text-right text-xs"
                    onClick={() => handleSort('value')}
                  >
                    Value{sortIndicator('value')}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pageRows.map((row, idx) => (
                  <TableRow key={`${row.ts}-${row.deviceKey}-${row.metric}-${idx}`}>
                    <TableCell className="py-1 px-2 text-xs text-muted-foreground">
                      {relativeTime(row.ts)}
                    </TableCell>
                    <TableCell className="py-1 px-2 text-xs font-mono">
                      {row.deviceKey}
                    </TableCell>
                    <TableCell className="py-1 px-2 text-xs">
                      {row.metric}
                    </TableCell>
                    <TableCell className="py-1 px-2 text-right text-xs font-mono">
                      {row.value}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          {/* Pagination controls */}
          {totalPages > 1 && (
            <div className="flex shrink-0 items-center justify-between gap-2 border-t border-border pt-1 text-xs text-muted-foreground">
              <span>
                {safePageIndex * pageSize + 1}–
                {Math.min((safePageIndex + 1) * pageSize, sorted.length)} of{' '}
                {sorted.length}
              </span>
              <div className="flex gap-1">
                <button
                  onClick={() => setPage((p) => Math.max(0, p - 1))}
                  disabled={safePageIndex === 0}
                  className="rounded px-2 py-0.5 enabled:hover:bg-muted disabled:opacity-40"
                >
                  ‹
                </button>
                <button
                  onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                  disabled={safePageIndex >= totalPages - 1}
                  className="rounded px-2 py-0.5 enabled:hover:bg-muted disabled:opacity-40"
                >
                  ›
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default DataTableWidget;

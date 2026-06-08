'use client';

import React, { useState, useMemo, useEffect, useRef } from 'react';
import ReactECharts from 'echarts-for-react';
import {
  ChevronUp,
  ChevronDown,
  ChevronsUpDown,
  Download,
  Columns3,
  PanelLeftClose,
  PanelLeftOpen,
} from 'lucide-react';
import { trpc } from '@/lib/trpc/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuCheckboxItem,
} from '@/components/ui/dropdown-menu';
import {
  CatalogTree,
  buildCatalogTree,
  allLeafKeys,
  buildLeafKey,
  type LeafKey,
  type CatalogDevice,
  type DeviceTypeInfo,
} from './catalog-tree';

// ─── Domain types ─────────────────────────────────────────────────────────────

/** Reading row shape as returned by telemetry.range. */
interface Reading {
  deviceKey?: string;
  sensorId?: string;
  value: number;
  ts: string;
}

type TimePreset = '1h' | '6h' | '24h' | '7d';

const TIME_PRESETS: TimePreset[] = ['1h', '6h', '24h', '7d'];

const PRESET_MS: Record<TimePreset, number> = {
  '1h': 3_600_000,
  '6h': 6 * 3_600_000,
  '24h': 24 * 3_600_000,
  '7d': 7 * 24 * 3_600_000,
};

// ─── Grid types ───────────────────────────────────────────────────────────────

type SortColumn = 'ts' | 'deviceKey' | 'sensorId' | 'value';
type SortDir = 'asc' | 'desc';
type ValueOp = '=' | '>' | '>=' | '<' | '<=' | 'between';

interface ColumnVisibility {
  ts: boolean;
  deviceKey: boolean;
  sensorId: boolean;
  value: boolean;
}

// ─── TsdbViewer (root) ───────────────────────────────────────────────────────

export interface TsdbViewerProps {
  orgId: string;
  siteId: string;
}

export function TsdbViewer({ orgId, siteId }: TsdbViewerProps) {
  const [preset, setPreset] = useState<TimePreset>('1h');
  const [queryParams, setQueryParams] = useState<{
    start: string;
    end: string;
  } | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  // ── Data queries ──────────────────────────────────────────────────────────
  const { data: deviceData } = trpc.device.list.useQuery({ orgId, siteGroupId: siteId });
  const { data: deviceTypeData } = trpc.deviceType.list.useQuery({});

  const { data: rangeResult, isFetching } = trpc.telemetry.range.useQuery(
    {
      orgId,
      siteId,
      start: queryParams?.start ?? new Date().toISOString(),
      end: queryParams?.end ?? new Date().toISOString(),
    },
    { enabled: queryParams !== null },
  );

  // ── Stable catalog data ───────────────────────────────────────────────────
  const catalogDevices = useMemo<CatalogDevice[]>(() => {
    // Cast to a known shape to avoid deep tRPC type instantiation.
    const raw = (deviceData ?? []) as Array<{
      deviceKey: string;
      deviceTypeId?: string | null;
      registrationState?: string | null;
    }>;
    return raw.map((d) => ({
      deviceKey: d.deviceKey,
      deviceTypeId: d.deviceTypeId ?? undefined,
      registrationState: d.registrationState ?? undefined,
    }));
  }, [deviceData]);

  const deviceTypeMap = useMemo<Map<string, DeviceTypeInfo>>(() => {
    const map = new Map<string, DeviceTypeInfo>();
    const raw = (deviceTypeData ?? []) as Array<{
      id: string;
      category: string;
      displayName?: string | null;
      model?: string | null;
      iconRef?: string | null;
      accentColor?: string | null;
    }>;
    for (const dt of raw) {
      map.set(dt.id, {
        category: dt.category,
        displayName: dt.displayName ?? dt.model ?? dt.id,
        iconRef: dt.iconRef ?? undefined,
        accentColor: dt.accentColor ?? undefined,
      });
    }
    return map;
  }, [deviceTypeData]);

  // ── Rows from telemetry ───────────────────────────────────────────────────
  const rows = useMemo<Reading[]>(
    () => (rangeResult?.available ? (rangeResult.rows as Reading[]) : []),
    [rangeResult],
  );

  // ── Catalog tree (rebuilt when rows or catalog changes) ───────────────────
  const tree = useMemo(
    () => buildCatalogTree(catalogDevices, deviceTypeMap, rows),
    [catalogDevices, deviceTypeMap, rows],
  );

  // ── Selection state (reset to ALL when rows change) ───────────────────────
  const [selection, setSelection] = useState<Set<LeafKey>>(new Set());
  const prevRowsRef = useRef<Reading[]>(rows);

  useEffect(() => {
    if (prevRowsRef.current === rows) return;
    prevRowsRef.current = rows;
    setSelection(new Set(allLeafKeys(tree)));
  }, [rows, tree]);

  // ── Filtered rows (selection applied before DataView) ─────────────────────
  const selectionFilteredRows = useMemo<Reading[]>(() => {
    if (selection.size === 0) return [];
    return rows.filter((r) => {
      if (!r.deviceKey) return true; // unattributed rows always pass
      return selection.has(buildLeafKey(r.deviceKey, r.sensorId ?? null));
    });
  }, [rows, selection]);

  function handleRunQuery() {
    const end = new Date();
    const start = new Date(end.getTime() - PRESET_MS[preset]);
    setQueryParams({ start: start.toISOString(), end: end.toISOString() });
  }

  return (
    <div className="flex flex-col h-full min-h-0">
      <h2 className="text-lg font-semibold px-1 pb-3">TSDB History Viewer</h2>

      {/* ── Outer flex row: sidebar + main ───────────────────────────────── */}
      <div className="flex flex-1 min-h-0 gap-0 border rounded-lg overflow-hidden bg-background">

        {/* ── Catalog Sidebar ───────────────────────────────────────────── */}
        {!sidebarCollapsed && (
          <div className="w-72 shrink-0 border-r flex flex-col bg-muted/10 overflow-hidden">
            {/* Sidebar header */}
            <div className="flex items-center justify-between px-2 py-1.5 border-b bg-muted/20">
              <span className="text-xs font-medium text-muted-foreground">Device Catalog</span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-5 w-5 p-0"
                onClick={() => setSidebarCollapsed(true)}
                aria-label="Collapse sidebar"
              >
                <PanelLeftClose className="h-3.5 w-3.5" />
              </Button>
            </div>

            {/* Tree */}
            <div className="flex-1 overflow-hidden">
              <CatalogTree tree={tree} selection={selection} onSelectionChange={setSelection} />
            </div>
          </div>
        )}

        {/* ── Main area ─────────────────────────────────────────────────── */}
        <div className="flex flex-1 flex-col min-w-0">

          {/* Query header */}
          <div className="flex flex-wrap items-center gap-3 px-4 py-2 border-b bg-muted/30">
            {/* Sidebar toggle when collapsed */}
            {sidebarCollapsed && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 w-7 p-0"
                onClick={() => setSidebarCollapsed(false)}
                aria-label="Expand sidebar"
              >
                <PanelLeftOpen className="h-3.5 w-3.5" />
              </Button>
            )}

            {/* Time range */}
            <div className="flex flex-col gap-0.5">
              <span className="text-xs font-medium text-muted-foreground">Time Range</span>
              <div className="flex gap-1">
                {TIME_PRESETS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setPreset(p)}
                    className={`rounded px-3 py-1 text-xs font-medium transition-colors ${
                      preset === p
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-background border text-muted-foreground hover:bg-muted'
                    }`}
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>

            {/* Run Query */}
            <button
              type="button"
              onClick={handleRunQuery}
              disabled={isFetching}
              className="ml-auto h-8 rounded bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
            >
              {isFetching ? 'Loading…' : 'Run Query'}
            </button>
          </div>

          {/* Results area */}
          <div className="flex-1 overflow-auto p-4">
            {queryParams === null ? (
              <div className="flex items-center justify-center h-40 text-sm text-muted-foreground border rounded-lg bg-muted/10">
                Select a time range and press{' '}
                <span className="mx-1 font-medium">Run Query</span> to fetch history.
              </div>
            ) : (
              <QueryResults
                result={rangeResult}
                isFetching={isFetching}
                filteredRows={selectionFilteredRows}
                totalRows={rows.length}
                hasSelection={selection.size > 0}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Result discriminator ─────────────────────────────────────────────────────

type RangeResult =
  | { available: true; rows: Reading[] }
  | { available: false; reason: 'unprovisioned' | 'endpoint-missing' | 'error'; rows: Reading[] }
  | undefined;

interface QueryResultsProps {
  result: RangeResult;
  isFetching: boolean;
  /** Rows pre-filtered by catalog selection. */
  filteredRows: Reading[];
  /** Total rows in the current result (before selection filter). */
  totalRows: number;
  /** Whether any leaves are selected in the catalog. */
  hasSelection: boolean;
}

function QueryResults({
  result,
  isFetching,
  filteredRows,
  totalRows,
  hasSelection,
}: QueryResultsProps) {
  if (isFetching || result === undefined) {
    return (
      <div className="flex items-center justify-center h-40 text-sm text-muted-foreground border rounded-lg bg-muted/10">
        Loading…
      </div>
    );
  }

  if (!result.available) {
    const detail = unavailableDetail(result.reason);
    return (
      <div
        data-testid="state-unavailable"
        className="flex flex-col items-center justify-center h-40 gap-2 border rounded-lg bg-muted/10 text-center px-6"
      >
        <span className="text-sm font-medium">History unavailable</span>
        <span className="text-xs text-muted-foreground">{detail}</span>
      </div>
    );
  }

  if (result.rows.length === 0) {
    return (
      <div
        data-testid="state-no-data"
        className="flex items-center justify-center h-40 text-sm text-muted-foreground border rounded-lg bg-muted/10"
      >
        No data in range
      </div>
    );
  }

  if (!hasSelection || filteredRows.length === 0) {
    return (
      <div
        data-testid="state-no-selection"
        className="flex items-center justify-center h-40 text-sm text-muted-foreground border rounded-lg bg-muted/10"
      >
        Select a device or sensor from the catalog to view data.
      </div>
    );
  }

  return <DataView rows={filteredRows} totalSourceRows={totalRows} />;
}

function unavailableDetail(reason: 'unprovisioned' | 'endpoint-missing' | 'error'): string {
  switch (reason) {
    case 'unprovisioned':
      return 'This site has not been provisioned with a tenant ID yet.';
    case 'endpoint-missing':
      return 'Daemon query endpoint not yet available (HTTP 404). Contact the daemon team.';
    case 'error':
      return 'An unexpected error occurred while querying the daemon.';
  }
}

// ─── Grid column helpers (stable component types — defined outside DataView) ───

function SortIcon({ active, dir }: { active: boolean; dir: SortDir }) {
  if (!active) return <ChevronsUpDown className="h-3 w-3 text-muted-foreground/50" />;
  return dir === 'asc' ? (
    <ChevronUp className="h-3 w-3" />
  ) : (
    <ChevronDown className="h-3 w-3" />
  );
}

function ColHeader({
  col,
  label,
  sortCol,
  sortDir,
  onSort,
}: {
  col: SortColumn;
  label: string;
  sortCol: SortColumn | null;
  sortDir: SortDir;
  onSort: (col: SortColumn) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onSort(col)}
      aria-label={`Sort by ${label}`}
      className="flex items-center gap-1 font-medium text-muted-foreground hover:text-foreground transition-colors"
    >
      {label}
      <SortIcon active={sortCol === col} dir={sortDir} />
    </button>
  );
}

// ─── DataView — Supabase-style data grid ──────────────────────────────────────

const DEFAULT_PAGE_SIZE = 100;
const PAGE_SIZE_OPTIONS: Array<number | 'all'> = [25, 50, 100, 'all'];

interface DataViewProps {
  /** Rows already filtered by catalog selection. */
  rows: Reading[];
  /** Total rows in the range result (used for badge denominator). */
  totalSourceRows: number;
}

function DataView({ rows, totalSourceRows }: DataViewProps) {
  // Chart
  const [chartVisible, setChartVisible] = useState(true);

  // Sort
  const [sortCol, setSortCol] = useState<SortColumn | null>(null);
  const [sortDir, setSortDir] = useState<SortDir>('asc');

  // Filters
  const [globalSearch, setGlobalSearch] = useState('');
  const [valueOp, setValueOp] = useState<ValueOp>('=');
  const [valueA, setValueA] = useState('');
  const [valueB, setValueB] = useState(''); // second bound for "between"

  // Column visibility
  const [colVisible, setColVisible] = useState<ColumnVisibility>({
    ts: true,
    deviceKey: true,
    sensorId: true,
    value: true,
  });

  // Pagination
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number | 'all'>(DEFAULT_PAGE_SIZE);

  // ── Derived: filtered rows ──────────────────────────────────────────────────
  const filteredRows = useMemo(() => {
    let result = rows;

    if (globalSearch.trim()) {
      const needle = globalSearch.trim().toLowerCase();
      result = result.filter(
        (r) =>
          r.ts.toLowerCase().includes(needle) ||
          (r.deviceKey ?? '').toLowerCase().includes(needle) ||
          (r.sensorId ?? '').toLowerCase().includes(needle),
      );
    }

    if (valueA.trim() !== '') {
      const a = parseFloat(valueA);
      if (!Number.isNaN(a)) {
        if (valueOp === 'between') {
          const b = parseFloat(valueB);
          if (!Number.isNaN(b)) {
            result = result.filter((r) => r.value >= a && r.value <= b);
          }
        } else {
          result = result.filter((r) => {
            switch (valueOp) {
              case '=':
                return r.value === a;
              case '>':
                return r.value > a;
              case '>=':
                return r.value >= a;
              case '<':
                return r.value < a;
              case '<=':
                return r.value <= a;
            }
          });
        }
      }
    }

    return result;
  }, [rows, globalSearch, valueOp, valueA, valueB]);

  // ── Derived: sorted rows ────────────────────────────────────────────────────
  const sortedRows = useMemo(() => {
    if (sortCol === null) return filteredRows;

    return [...filteredRows].sort((a, b) => {
      let cmp = 0;
      if (sortCol === 'ts') {
        cmp = new Date(a.ts).getTime() - new Date(b.ts).getTime();
      } else if (sortCol === 'value') {
        cmp = a.value - b.value;
      } else {
        const av = (sortCol === 'deviceKey' ? a.deviceKey : a.sensorId) ?? '';
        const bv = (sortCol === 'deviceKey' ? b.deviceKey : b.sensorId) ?? '';
        cmp = av.localeCompare(bv);
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [filteredRows, sortCol, sortDir]);

  // ── Derived: paginated rows ─────────────────────────────────────────────────
  const paginatedRows = useMemo(() => {
    if (pageSize === 'all') return sortedRows;
    const start = (page - 1) * pageSize;
    return sortedRows.slice(start, start + pageSize);
  }, [sortedRows, page, pageSize]);

  // Chart reflects filtered (not paginated) rows
  const chartOption = useMemo(() => buildChartOption(filteredRows), [filteredRows]);

  // ── Pagination helpers ──────────────────────────────────────────────────────
  const totalPages =
    pageSize === 'all' ? 1 : Math.max(1, Math.ceil(sortedRows.length / pageSize));
  const pageStart = pageSize === 'all' ? 1 : (page - 1) * pageSize + 1;
  const pageEnd =
    pageSize === 'all' ? sortedRows.length : Math.min(page * pageSize, sortedRows.length);

  function handlePageSizeChange(raw: string) {
    setPageSize(raw === 'all' ? 'all' : parseInt(raw, 10));
    setPage(1);
  }

  // ── Sort toggle ─────────────────────────────────────────────────────────────
  function toggleSort(col: SortColumn) {
    if (sortCol !== col) {
      setSortCol(col);
      setSortDir('asc');
    } else if (sortDir === 'asc') {
      setSortDir('desc');
    } else {
      setSortCol(null);
      setSortDir('asc');
    }
  }

  // ── CSV export (current filtered+sorted rows) ───────────────────────────────
  function exportCsv() {
    const allCols: Array<{ key: keyof Reading; label: string }> = [
      { key: 'ts', label: 'Timestamp' },
      { key: 'deviceKey', label: 'Device Key' },
      { key: 'sensorId', label: 'Sensor ID' },
      { key: 'value', label: 'Value' },
    ];
    const visibleCols = allCols.filter((c) => colVisible[c.key as keyof ColumnVisibility]);

    const header = visibleCols.map((c) => c.label).join(',');
    const body = sortedRows
      .map((r) =>
        visibleCols
          .map((c) => {
            const v = r[c.key];
            return v === undefined ? '' : String(v);
          })
          .join(','),
      )
      .join('\n');

    const blob = new Blob([header + '\n' + body], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'tsdb-export.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  // ── Column visibility toggle ────────────────────────────────────────────────
  function toggleCol(col: keyof ColumnVisibility) {
    if (col === 'ts') return; // Timestamp always visible
    setColVisible((prev) => ({ ...prev, [col]: !prev[col] }));
  }

  return (
    <div data-testid="state-data" className="flex flex-col gap-3">

      {/* ── Collapsible chart ─────────────────────────────────────────────── */}
      <div className="border rounded-lg overflow-hidden bg-background">
        <div className="flex items-center justify-between px-3 py-2 border-b bg-muted/20">
          <span className="text-xs font-medium text-muted-foreground">Chart</span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-6 px-2 text-xs"
            onClick={() => setChartVisible((v) => !v)}
          >
            {chartVisible ? 'Hide chart' : 'Show chart'}
          </Button>
        </div>
        {chartVisible && (
          <div className="p-3">
            <ReactECharts
              option={chartOption}
              style={{ height: '240px', width: '100%' }}
              notMerge
            />
          </div>
        )}
      </div>

      {/* ── Grid toolbar ─────────────────────────────────────────────────── */}
      <div className="flex flex-wrap items-center gap-2">
        {/* Global text search */}
        <Input
          type="text"
          placeholder="Search timestamp, device, sensor…"
          value={globalSearch}
          onChange={(e) => {
            setGlobalSearch(e.target.value);
            setPage(1);
          }}
          className="h-7 w-56 text-xs px-2 font-mono"
          aria-label="Global search"
        />

        {/* Value filter */}
        <div className="flex items-center gap-1">
          <span className="text-xs text-muted-foreground">Value</span>
          <select
            value={valueOp}
            onChange={(e) => {
              setValueOp(e.target.value as ValueOp);
              setPage(1);
            }}
            className="h-7 rounded border bg-background px-1 text-xs outline-none focus:ring-1 focus:ring-primary"
            aria-label="Value operator"
          >
            <option value="=">=</option>
            <option value=">">&gt;</option>
            <option value=">=">&gt;=</option>
            <option value="<">&lt;</option>
            <option value="<=">&lt;=</option>
            <option value="between">between</option>
          </select>
          <input
            type="number"
            value={valueA}
            onChange={(e) => {
              setValueA(e.target.value);
              setPage(1);
            }}
            placeholder="value"
            className="h-7 w-20 rounded border bg-background px-1 text-xs font-mono outline-none focus:ring-1 focus:ring-primary"
            aria-label="Filter value A"
          />
          {valueOp === 'between' && (
            <>
              <span className="text-xs text-muted-foreground">and</span>
              <input
                type="number"
                value={valueB}
                onChange={(e) => {
                  setValueB(e.target.value);
                  setPage(1);
                }}
                placeholder="value"
                className="h-7 w-20 rounded border bg-background px-1 text-xs font-mono outline-none focus:ring-1 focus:ring-primary"
                aria-label="Filter value B"
              />
            </>
          )}
        </div>

        {/* Row count badge — shows filtered/total of the selection-filtered rows */}
        <Badge variant="secondary" className="text-xs font-mono h-6 px-2">
          {filteredRows.length} of {rows.length} rows
        </Badge>

        <div className="ml-auto flex items-center gap-2">
          {/* Column visibility */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="outline" size="sm" className="h-7 px-2 text-xs gap-1">
                <Columns3 className="h-3 w-3" />
                Columns
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-40">
              <DropdownMenuLabel className="text-xs">Toggle columns</DropdownMenuLabel>
              <DropdownMenuSeparator />
              {(
                [
                  { col: 'ts' as const, label: 'Timestamp' },
                  { col: 'deviceKey' as const, label: 'Device Key' },
                  { col: 'sensorId' as const, label: 'Sensor ID' },
                  { col: 'value' as const, label: 'Value' },
                ] as const
              ).map(({ col, label }) => (
                <DropdownMenuCheckboxItem
                  key={col}
                  checked={colVisible[col]}
                  onCheckedChange={() => toggleCol(col)}
                  disabled={col === 'ts'}
                >
                  {label}
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>

          {/* CSV export */}
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 px-2 text-xs gap-1"
            onClick={exportCsv}
            aria-label="Export CSV"
          >
            <Download className="h-3 w-3" />
            Export CSV
          </Button>
        </div>
      </div>

      {/* ── Data grid ────────────────────────────────────────────────────── */}
      <div className="border rounded-lg overflow-auto max-h-[480px]">
        <table className="w-full text-xs">
          <thead className="sticky top-0 z-10 bg-muted border-b">
            <tr>
              {colVisible.ts && (
                <th className="px-3 py-2 text-left">
                  <ColHeader
                    col="ts"
                    label="Timestamp"
                    sortCol={sortCol}
                    sortDir={sortDir}
                    onSort={toggleSort}
                  />
                </th>
              )}
              {colVisible.deviceKey && (
                <th className="px-3 py-2 text-left">
                  <ColHeader
                    col="deviceKey"
                    label="Device Key"
                    sortCol={sortCol}
                    sortDir={sortDir}
                    onSort={toggleSort}
                  />
                </th>
              )}
              {colVisible.sensorId && (
                <th className="px-3 py-2 text-left">
                  <ColHeader
                    col="sensorId"
                    label="Sensor ID"
                    sortCol={sortCol}
                    sortDir={sortDir}
                    onSort={toggleSort}
                  />
                </th>
              )}
              {colVisible.value && (
                <th className="px-3 py-2 text-right">
                  <div className="flex items-center justify-end gap-1">
                    <ColHeader
                      col="value"
                      label="Value"
                      sortCol={sortCol}
                      sortDir={sortDir}
                      onSort={toggleSort}
                    />
                  </div>
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {paginatedRows.map((row, i) => (
              <tr
                key={i}
                className={`border-b last:border-0 hover:bg-muted/30 transition-colors ${
                  i % 2 === 0 ? 'bg-background' : 'bg-muted/10'
                }`}
              >
                {colVisible.ts && (
                  <td className="px-3 py-1.5 font-mono whitespace-nowrap">{row.ts}</td>
                )}
                {colVisible.deviceKey && (
                  <td className="px-3 py-1.5 font-mono">{row.deviceKey ?? '—'}</td>
                )}
                {colVisible.sensorId && (
                  <td className="px-3 py-1.5 font-mono">{row.sensorId ?? '—'}</td>
                )}
                {colVisible.value && (
                  <td className="px-3 py-1.5 text-right font-mono">{row.value}</td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* ── Pagination bar ────────────────────────────────────────────────── */}
      <div className="flex items-center gap-3 text-xs text-muted-foreground">
        <div className="flex items-center gap-1">
          <span>Rows per page:</span>
          <select
            value={String(pageSize)}
            onChange={(e) => handlePageSizeChange(e.target.value)}
            className="h-6 rounded border bg-background px-1 text-xs outline-none focus:ring-1 focus:ring-primary"
            aria-label="Page size"
          >
            {PAGE_SIZE_OPTIONS.map((s) => (
              <option key={String(s)} value={String(s)}>
                {s === 'all' ? 'All' : s}
              </option>
            ))}
          </select>
        </div>

        <span>
          {sortedRows.length === 0
            ? 'No rows'
            : `Showing ${pageStart}–${pageEnd} of ${sortedRows.length} rows`}
        </span>

        <div className="ml-auto flex items-center gap-1">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-6 px-2 text-xs"
            disabled={page <= 1 || pageSize === 'all'}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            aria-label="Previous page"
          >
            Prev
          </Button>
          <span className="px-1">
            {pageSize === 'all' ? '1 / 1' : `${page} / ${totalPages}`}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-6 px-2 text-xs"
            disabled={page >= totalPages || pageSize === 'all'}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            aria-label="Next page"
          >
            Next
          </Button>
        </div>
      </div>
    </div>
  );
}

// ─── Chart builder ────────────────────────────────────────────────────────────

function buildChartOption(rows: Reading[]) {
  // Group by (deviceKey, sensorId) pair for proper multi-series separation
  const seriesMap: Record<string, Array<[number, number]>> = {};
  for (const row of rows) {
    const device = row.deviceKey ?? 'unknown';
    const sensor = row.sensorId ? `/${row.sensorId}` : '';
    const key = `${device}${sensor}`;
    if (!seriesMap[key]) seriesMap[key] = [];
    seriesMap[key]!.push([new Date(row.ts).getTime(), row.value]);
  }

  const series = Object.entries(seriesMap).map(([name, data]) => ({
    name,
    type: 'line' as const,
    smooth: true,
    showSymbol: false,
    data,
  }));

  return {
    tooltip: { trigger: 'axis' },
    xAxis: { type: 'time', axisLabel: { formatter: '{MM}-{dd} {HH}:{mm}' } },
    yAxis: { type: 'value' },
    series,
    grid: { top: 30, bottom: 50, left: 60, right: 10 },
    legend: { type: 'scroll', bottom: 0 },
  };
}

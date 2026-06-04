'use client';

import React, { useState, useMemo } from 'react';
import ReactECharts from 'echarts-for-react';
import { trpc } from '@/lib/trpc/client';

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

interface TsdbViewerProps {
  orgId: string;
  siteId: string;
}

export function TsdbViewer({ orgId, siteId }: TsdbViewerProps) {
  const [preset, setPreset] = useState<TimePreset>('1h');
  const [topic, setTopic] = useState('');
  const [queryParams, setQueryParams] = useState<{
    start: string;
    end: string;
    topic?: string;
  } | null>(null);

  const { data: deviceData } = trpc.device.list.useQuery({
    orgId,
    siteGroupId: siteId,
  });

  const { data: rangeResult, isFetching } = trpc.telemetry.range.useQuery(
    {
      orgId,
      siteId,
      start: queryParams?.start ?? new Date().toISOString(),
      end: queryParams?.end ?? new Date().toISOString(),
      topic: queryParams?.topic || undefined,
    },
    { enabled: queryParams !== null },
  );

  function handleRunQuery() {
    const end = new Date();
    const start = new Date(end.getTime() - PRESET_MS[preset]);
    setQueryParams({
      start: start.toISOString(),
      end: end.toISOString(),
      topic: topic.trim() || undefined,
    });
  }

  const devices = (deviceData ?? []) as Array<{ deviceKey: string }>;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="text-lg font-semibold mb-4">TSDB History Viewer</h2>

        {/* Controls */}
        <div className="flex flex-wrap items-end gap-4 p-4 border rounded-lg bg-muted/30">
          {/* Time-range preset */}
          <div className="flex flex-col gap-1">
            <label className="text-xs font-medium text-muted-foreground">Time Range</label>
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

          {/* Topic filter */}
          <div className="flex flex-col gap-1">
            <label className="text-xs font-medium text-muted-foreground">
              Topic (optional)
            </label>
            <input
              type="text"
              placeholder="e.g. spBv1.0/#"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              className="h-8 rounded border bg-background px-2 text-sm outline-none focus:ring-1 focus:ring-primary w-48"
            />
          </div>

          {/* Devices hint */}
          {devices.length > 0 && (
            <div className="flex flex-col gap-1">
              <label className="text-xs font-medium text-muted-foreground">
                Devices ({devices.length})
              </label>
              <span className="text-xs text-muted-foreground self-center">
                {devices.slice(0, 3).map((d) => d.deviceKey).join(', ')}
                {devices.length > 3 ? ` +${devices.length - 3} more` : ''}
              </span>
            </div>
          )}

          {/* Run Query button */}
          <button
            type="button"
            onClick={handleRunQuery}
            disabled={isFetching}
            className="ml-auto h-8 rounded bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
          >
            {isFetching ? 'Loading…' : 'Run Query'}
          </button>
        </div>
      </div>

      {/* Results */}
      {queryParams === null ? (
        <div className="flex items-center justify-center h-40 text-sm text-muted-foreground border rounded-lg bg-muted/10">
          Select a time range and press <span className="mx-1 font-medium">Run Query</span> to
          fetch history.
        </div>
      ) : (
        <QueryResults result={rangeResult} isFetching={isFetching} />
      )}
    </div>
  );
}

type RangeResult =
  | { available: true; rows: Reading[] }
  | { available: false; reason: 'unprovisioned' | 'endpoint-missing' | 'error'; rows: Reading[] }
  | undefined;

interface QueryResultsProps {
  result: RangeResult;
  isFetching: boolean;
}

function QueryResults({ result, isFetching }: QueryResultsProps) {
  if (isFetching || result === undefined) {
    return (
      <div className="flex items-center justify-center h-40 text-sm text-muted-foreground border rounded-lg bg-muted/10">
        Loading…
      </div>
    );
  }

  // State 3: history unavailable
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

  // State 2: no data in range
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

  // State 1: data available
  return <DataView rows={result.rows} />;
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

function DataView({ rows }: { rows: Reading[] }) {
  const chartOption = useMemo(() => buildChartOption(rows), [rows]);

  return (
    <div data-testid="state-data" className="flex flex-col gap-4">
      {/* ECharts line chart */}
      <div className="border rounded-lg p-4 bg-background">
        <ReactECharts option={chartOption} style={{ height: '260px', width: '100%' }} notMerge />
      </div>

      {/* Readings table */}
      <div className="border rounded-lg overflow-auto max-h-80">
        <table className="w-full text-xs">
          <thead className="sticky top-0 bg-muted border-b">
            <tr>
              <th className="px-3 py-2 text-left font-medium text-muted-foreground">Timestamp</th>
              <th className="px-3 py-2 text-left font-medium text-muted-foreground">Device Key</th>
              <th className="px-3 py-2 text-left font-medium text-muted-foreground">Sensor ID</th>
              <th className="px-3 py-2 text-right font-medium text-muted-foreground">Value</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={i} className="border-b last:border-0 hover:bg-muted/30">
                <td className="px-3 py-1.5 font-mono">{row.ts}</td>
                <td className="px-3 py-1.5 font-mono">{row.deviceKey ?? '—'}</td>
                <td className="px-3 py-1.5 font-mono">{row.sensorId ?? '—'}</td>
                <td className="px-3 py-1.5 text-right font-mono">{row.value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function buildChartOption(rows: Reading[]) {
  // Group series by deviceKey (fall back to sensorId, then 'unknown')
  const seriesMap: Record<string, Array<[number, number]>> = {};
  for (const row of rows) {
    const key = row.deviceKey ?? row.sensorId ?? 'unknown';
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
    grid: { top: 30, bottom: 30, left: 60, right: 10 },
    legend: { type: 'scroll', bottom: 0 },
  };
}

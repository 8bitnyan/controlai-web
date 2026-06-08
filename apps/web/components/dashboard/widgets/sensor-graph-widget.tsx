'use client';

import React, { useMemo, useState } from 'react';
import ReactECharts from 'echarts-for-react';
import { Skeleton } from '@/components/ui/skeleton';
import { getEChartsTheme } from '@/lib/echarts-theme';
import { useWidgetData } from '@/hooks/use-widget-data';
import type { WidgetComponentProps } from '@/components/dashboard/widget-types';
import type { SensorGraphWidgetConfig } from '@controlai-web/shared-types';

// ─── Types ─────────────────────────────────────────────────────────────────────

type TimeRange = '1h' | '6h' | '24h' | '7d';
type ChartType = 'line' | 'area' | 'bar';

const TIME_RANGE_MS: Record<TimeRange, number> = {
  '1h': 3_600_000,
  '6h': 6 * 3_600_000,
  '24h': 24 * 3_600_000,
  '7d': 7 * 24 * 3_600_000,
};

const TIME_RANGES: TimeRange[] = ['1h', '6h', '24h', '7d'];

// ─── Component ────────────────────────────────────────────────────────────────

export function SensorGraphWidget({
  config,
  orgId,
  siteId,
}: WidgetComponentProps<SensorGraphWidgetConfig>) {
  const [selectedRange, setSelectedRange] = useState<TimeRange>('1h');

  const timeRange = useMemo(() => {
    const end = new Date().toISOString();
    const start = new Date(Date.now() - TIME_RANGE_MS[selectedRange]).toISOString();
    return { start, end };
  }, [selectedRange]);

  const { series, isLoading, isEmpty, historyUnavailable } = useWidgetData({
    orgId,
    siteId,
    bindings: config.bindings,
    timeRange,
  });

  const theme = getEChartsTheme();

  // Derive chart type from config — default to 'line' when not set
  const chartType: ChartType =
    (config as SensorGraphWidgetConfig & { chartType?: ChartType }).chartType ?? 'line';

  // Build one ECharts series per binding
  const echartsOption = useMemo(() => {
    // Group points by deviceKey+metric
    const seriesMap = new Map<
      string,
      { name: string; data: [number, number][] }
    >();

    for (const pt of series) {
      const key = `${pt.deviceKey}::${pt.metric}`;
      if (!seriesMap.has(key)) {
        seriesMap.set(key, { name: `${pt.metric} (${pt.deviceKey})`, data: [] });
      }
      seriesMap.get(key)!.data.push([pt.ts, pt.value]);
    }

    const isLiveOnly = selectedRange === '1h';

    const builtSeries = Array.from(seriesMap.values()).map((s) => ({
      name: s.name,
      type: chartType === 'bar' ? ('bar' as const) : ('line' as const),
      smooth: chartType === 'line',
      areaStyle: chartType === 'area' ? {} : undefined,
      showSymbol: false,
      sampling: 'lttb' as const,
      animationDuration: isLiveOnly ? 0 : 300,
      data: s.data,
    }));

    return {
      ...theme,
      grid: { top: 8, bottom: 36, left: 50, right: 12, containLabel: true },
      xAxis: {
        type: 'time' as const,
        axisLine: theme.axisLine,
        splitLine: { show: false },
        axisLabel: {
          color: theme.textStyle.color,
          fontSize: 10,
        },
      },
      yAxis: {
        type: 'value' as const,
        axisLine: theme.axisLine,
        splitLine: theme.splitLine,
        axisLabel: {
          color: theme.textStyle.color,
          fontSize: 10,
        },
      },
      tooltip: {
        trigger: 'axis' as const,
        backgroundColor: theme.tooltip.backgroundColor,
        textStyle: theme.tooltip.textStyle,
        borderColor: theme.tooltip.borderColor,
        axisPointer: {
          type: 'cross' as const,
          lineStyle: { color: theme.axisLine.lineStyle.color },
        },
      },
      legend:
        builtSeries.length > 1
          ? {
              bottom: 0,
              type: 'scroll' as const,
              textStyle: { color: theme.textStyle.color, fontSize: 10 },
            }
          : undefined,
      series: builtSeries,
      color: theme.color,
    };
  }, [series, theme, chartType, selectedRange]);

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
        <Skeleton className="h-4 w-24 rounded" />
        <Skeleton className="flex-1 rounded" />
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col gap-1">
      {/* History-unavailable banner */}
      {historyUnavailable && (
        <div className="rounded bg-accent/50 px-2 py-1 text-xs text-accent-foreground">
          Live data only — history unavailable
        </div>
      )}

      {/* Time-range selector */}
      <div className="flex shrink-0 gap-1">
        {TIME_RANGES.map((r) => (
          <button
            key={r}
            onClick={() => setSelectedRange(r)}
            className={`rounded px-2 py-0.5 text-xs font-medium transition-colors ${
              selectedRange === r
                ? 'bg-primary text-primary-foreground'
                : 'bg-muted text-muted-foreground hover:bg-muted/80'
            }`}
          >
            {r}
          </button>
        ))}
      </div>

      {/* No-data zero state (configured but no points) */}
      {series.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-1">
          <span className="text-sm text-muted-foreground">--</span>
          <span className="text-xs text-muted-foreground">Awaiting telemetry…</span>
        </div>
      ) : (
        <div className="min-h-0 flex-1">
          <ReactECharts
            option={echartsOption}
            style={{ height: '100%', width: '100%' }}
            notMerge
            lazyUpdate
          />
        </div>
      )}
    </div>
  );
}

export default SensorGraphWidget;

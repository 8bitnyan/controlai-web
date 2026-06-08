'use client';

import ReactECharts from 'echarts-for-react';
import { useMemo } from 'react';
import { TrendingUp, TrendingDown, Minus } from 'lucide-react';
import type { NumericDisplayWidgetConfig } from '@controlai-web/shared-types';
import { useWidgetData } from '@/hooks/use-widget-data';
import { getEChartsTheme } from '@/lib/echarts-theme';
import type { WidgetComponentProps } from '@/components/dashboard/widget-types';

type Props = WidgetComponentProps<NumericDisplayWidgetConfig>;

type TrendDirection = 'up' | 'down' | 'flat';

function TrendIcon({ direction }: { direction: TrendDirection }) {
  if (direction === 'up') {
    return <TrendingUp className="h-4 w-4 text-muted-foreground" />;
  }
  if (direction === 'down') {
    return <TrendingDown className="h-4 w-4 text-muted-foreground" />;
  }
  return <Minus className="h-4 w-4 text-muted-foreground" />;
}

export function NumericDisplayWidget({
  config,
  orgId,
  siteId,
  onOpenSettings,
}: Props) {
  const { bindings, unit } = config;

  const { series, isLoading, isEmpty } = useWidgetData({
    orgId,
    siteId,
    bindings,
  });

  const theme = useMemo(() => getEChartsTheme(), []);

  // ── Derived display values ─────────────────────────────────────────────────
  const latestPoint = series.at(-1) ?? null;
  const prevPoint: { value: number } | null =
    series.length >= 2 ? (series.at(-2) ?? null) : null;
  const currentValue = latestPoint?.value ?? null;

  const trend: TrendDirection = useMemo(() => {
    if (currentValue === null || prevPoint === null) return 'flat';
    if (currentValue > prevPoint.value) return 'up';
    if (currentValue < prevPoint.value) return 'down';
    return 'flat';
  }, [currentValue, prevPoint]);

  // ── Sparkline option (no axes — minimal impression chart) ──────────────────
  const sparkOption = useMemo(() => {
    const data = series.map((pt) => pt.value);
    return {
      backgroundColor: 'transparent',
      grid: { top: 4, right: 4, bottom: 4, left: 4 },
      xAxis: { show: false, type: 'category' as const, data: data.map((_, i) => i) },
      yAxis: { show: false, type: 'value' as const },
      series: [
        {
          type: 'line',
          data,
          smooth: true,
          symbol: 'none',
          lineStyle: { color: theme.color[0], width: 1.5 },
          areaStyle: {
            color: {
              type: 'linear',
              x: 0, y: 0, x2: 0, y2: 1,
              colorStops: [
                { offset: 0, color: `${theme.color[0]}40` },
                { offset: 1, color: 'transparent' },
              ],
            },
          },
        },
      ],
      tooltip: { show: false },
    };
  }, [series, theme]);

  // ── State: empty / unconfigured ────────────────────────────────────────────
  if (isEmpty) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 rounded border border-dashed border-border p-4">
        <p className="text-sm text-muted-foreground">No binding configured.</p>
        <button
          onClick={onOpenSettings}
          className="rounded border border-border px-3 py-1.5 text-xs text-muted-foreground transition-colors hover:border-foreground hover:text-foreground"
        >
          Configure Widget
        </button>
      </div>
    );
  }

  // ── State: loading ──────────────────────────────────────────────────────────
  if (isLoading) {
    return (
      <div className="flex h-full flex-col gap-2 p-4">
        <div className="h-10 w-3/4 animate-pulse rounded bg-muted" />
        <div className="h-4 w-1/3 animate-pulse rounded bg-muted" />
        <div className="mt-auto h-10 w-full animate-pulse rounded bg-muted" />
      </div>
    );
  }

  // ── State: no data ──────────────────────────────────────────────────────────
  if (currentValue === null) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2">
        <p className="font-mono text-5xl tracking-tight text-muted-foreground">
          --
        </p>
        <p className="text-xs text-muted-foreground">Awaiting telemetry…</p>
      </div>
    );
  }

  const formatted = Number.isInteger(currentValue)
    ? String(currentValue)
    : currentValue.toFixed(2);

  return (
    <div className="flex h-full flex-col px-4 py-3">
      {/* Primary numeric value */}
      <div className="flex items-baseline gap-2">
        <span className="font-mono text-5xl font-semibold tracking-tight text-foreground">
          {formatted}
        </span>
        {unit && (
          <span className="text-base text-muted-foreground">{unit}</span>
        )}
      </div>

      {/* Trend indicator */}
      <div className="mt-1 flex items-center gap-1">
        <TrendIcon direction={trend} />
        {prevPoint !== null && (
          <span className="text-xs text-muted-foreground">
            {trend === 'flat'
              ? 'No change'
              : `${trend === 'up' ? '+' : ''}${(currentValue - prevPoint.value).toFixed(2)} since last`}
          </span>
        )}
      </div>

      {/* Sparkline fills remaining space */}
      {series.length > 1 && (
        <div className="mt-auto h-14 w-full">
          <ReactECharts
            option={sparkOption}
            style={{ height: '100%', width: '100%' }}
            notMerge={false}
            lazyUpdate
          />
        </div>
      )}
    </div>
  );
}

export default NumericDisplayWidget;

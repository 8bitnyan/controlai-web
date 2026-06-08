'use client';

import ReactECharts from 'echarts-for-react';
import { useMemo } from 'react';
import type { GaugeWidgetConfig } from '@controlai-web/shared-types';
import { useWidgetData } from '@/hooks/use-widget-data';
import { getEChartsTheme } from '@/lib/echarts-theme';
import type { WidgetComponentProps } from '@/components/dashboard/widget-types';

// ── Gauge threshold zone constants (fraction of full range) ──────────────────
const ZONE_WARNING_FRAC = 0.6;
const ZONE_DANGER_FRAC = 0.8;

type Props = WidgetComponentProps<GaugeWidgetConfig>;

export function GaugeWidget({ config, orgId, siteId, onOpenSettings }: Props) {
  const { bindings, min, max } = config;
  const range = max - min;

  const { series, isLoading, isEmpty } = useWidgetData({
    orgId,
    siteId,
    bindings,
  });

  const theme = useMemo(() => getEChartsTheme(), []);

  const latestPoint = series[series.length - 1];
  const currentValue = latestPoint?.value ?? null;
  const metricLabel = bindings[0]?.metric ?? '';

  const option = useMemo(() => {
    return {
      backgroundColor: theme.backgroundColor,
      color: theme.color,
      series: [
        {
          type: 'gauge',
          min,
          max,
          radius: '90%',
          pointer: { show: true, width: 4, length: '60%' },
          progress: { show: false },
          axisLine: {
            lineStyle: {
              width: 14,
              color: [
                [ZONE_WARNING_FRAC, 'hsl(var(--primary) / 0.5)'],
                [ZONE_DANGER_FRAC, 'hsl(var(--destructive) / 0.8)'],
                [1, 'hsl(var(--destructive))'],
              ],
            },
          },
          axisTick: { show: false },
          splitLine: { show: false },
          axisLabel: {
            show: true,
            distance: 4,
            fontSize: 10,
            color: theme.textStyle.color,
            formatter: (v: number) => {
              const warningAt = min + range * ZONE_WARNING_FRAC;
              const dangerAt = min + range * ZONE_DANGER_FRAC;
              const snap = range / 20;
              if (
                v === min ||
                v === max ||
                Math.abs(v - warningAt) < snap ||
                Math.abs(v - dangerAt) < snap
              ) {
                return String(Math.round(v));
              }
              return '';
            },
          },
          detail: {
            show: currentValue !== null,
            fontSize: 22,
            fontWeight: 'bold',
            fontFamily: 'monospace',
            color: theme.title.textStyle.color,
            formatter: (v: number) => v.toFixed(1),
            offsetCenter: [0, '50%'],
          },
          title: {
            show: metricLabel.length > 0,
            fontSize: 11,
            color: theme.textStyle.color,
            offsetCenter: [0, '75%'],
          },
          data: [{ value: currentValue ?? 0, name: metricLabel }],
        },
      ],
      tooltip: {
        ...theme.tooltip,
        trigger: 'item',
        formatter: ({ name, value }: { name: string; value: number }) =>
          `${name}: ${value.toFixed(2)}`,
      },
    };
  }, [theme, min, max, range, currentValue, metricLabel]);

  // ── State: empty / unconfigured ──────────────────────────────────────────────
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

  // ── State: loading ────────────────────────────────────────────────────────────
  if (isLoading) {
    return (
      <div className="flex h-full items-center justify-center">
        <div className="h-32 w-32 animate-pulse rounded-full bg-muted" />
      </div>
    );
  }

  // ── State: no data ────────────────────────────────────────────────────────────
  if (currentValue === null) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2">
        <p className="text-3xl font-mono text-muted-foreground">--</p>
        <p className="text-xs text-muted-foreground">Awaiting telemetry…</p>
      </div>
    );
  }

  return (
    <div className="h-full w-full">
      <ReactECharts
        option={option}
        style={{ height: '100%', width: '100%' }}
        notMerge
        lazyUpdate
      />
    </div>
  );
}

export default GaugeWidget;

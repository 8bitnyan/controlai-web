'use client';

import type { SignalValue } from '@/stores/live-telemetry-store';
import { SeriesSparkline } from './series-sparkline';

/**
 * Thin adapter that delegates to SeriesSparkline.
 *
 * Previously read canvas-store telemetry directly by canvasNodeId. Now the
 * parent (device-node) owns the useLiveTelemetry subscription and passes the
 * already-resolved series down, keeping one store subscription per node.
 */
export function NodeSparkline({ series }: { series: SignalValue[] }) {
  return <SeriesSparkline series={series} />;
}

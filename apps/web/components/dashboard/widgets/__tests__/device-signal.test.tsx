import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { WidgetConfigSchema } from '@controlai-web/shared-types';
import type { LiveTelemetrySnapshot } from '@/hooks/use-live-telemetry';

// ─── Mocks ────────────────────────────────────────────────────────────────────

vi.mock('@/hooks/use-live-telemetry', () => ({
  useLiveTelemetry: vi.fn(),
}));

vi.mock('@/components/canvas/nodes/series-sparkline', () => ({
  SeriesSparkline: ({ series }: { series: Array<{ ts: number; value: number }> }) => (
    <div data-testid="series-sparkline" data-points={series.length} />
  ),
}));

import { useLiveTelemetry } from '@/hooks/use-live-telemetry';
import { DeviceSignal } from '../device-signal';

const mockUseLiveTelemetry = vi.mocked(useLiveTelemetry);

const FRESH_SNAPSHOT: LiveTelemetrySnapshot = {
  latest: { ts: Date.now() - 1_000, value: 23.45 },
  series: [
    { ts: Date.now() - 5_000, value: 20 },
    { ts: Date.now() - 3_000, value: 22 },
    { ts: Date.now() - 1_000, value: 23.45 },
  ],
  lastTs: Date.now() - 1_000,
  isFresh: true,
};

const STALE_SNAPSHOT: LiveTelemetrySnapshot = {
  latest: { ts: Date.now() - 60_000, value: 10 },
  series: [{ ts: Date.now() - 60_000, value: 10 }],
  lastTs: Date.now() - 60_000,
  isFresh: false,
};

const EMPTY_SNAPSHOT: LiveTelemetrySnapshot = {
  latest: null,
  series: [],
  lastTs: 0,
  isFresh: false,
};

// ─── Helpers ──────────────────────────────────────────────────────────────────

function makeWidget(overrides: Partial<Parameters<typeof WidgetConfigSchema.parse>[0]> = {}) {
  return WidgetConfigSchema.parse({
    id: 'widget-1',
    type: 'device-signal',
    title: 'Temp Sensor',
    config: {},
    ...overrides,
  });
}

// ─── Tests ────────────────────────────────────────────────────────────────────

beforeEach(() => {
  mockUseLiveTelemetry.mockReturnValue(EMPTY_SNAPSHOT);
});

describe('DeviceSignal — unbound state', () => {
  it('renders the unbound placeholder when no bindingV2 is set', () => {
    const widget = makeWidget();
    render(<DeviceSignal widget={widget} />);
    expect(screen.getByText('No device bound')).toBeInTheDocument();
  });

  it('does NOT call useLiveTelemetry when no deviceKey', () => {
    const widget = makeWidget();
    render(<DeviceSignal widget={widget} />);
    expect(mockUseLiveTelemetry).not.toHaveBeenCalled();
  });
});

describe('DeviceSignal — bound + fresh', () => {
  it('calls useLiveTelemetry with the correct deviceKey', () => {
    mockUseLiveTelemetry.mockReturnValue(FRESH_SNAPSHOT);
    const widget = makeWidget({ bindingV2: { deviceKey: 'dev-abc', metric: 'temperature' } });
    render(<DeviceSignal widget={widget} />);
    expect(mockUseLiveTelemetry).toHaveBeenCalledWith('dev-abc');
  });

  it('renders the live numeric value', () => {
    mockUseLiveTelemetry.mockReturnValue(FRESH_SNAPSHOT);
    const widget = makeWidget({ bindingV2: { deviceKey: 'dev-abc', metric: 'temperature' } });
    render(<DeviceSignal widget={widget} />);
    expect(screen.getByTestId('live-value')).toHaveTextContent('23.45');
  });

  it('renders the SeriesSparkline with the correct number of points', () => {
    mockUseLiveTelemetry.mockReturnValue(FRESH_SNAPSHOT);
    const widget = makeWidget({ bindingV2: { deviceKey: 'dev-abc', metric: 'temperature' } });
    render(<DeviceSignal widget={widget} />);
    const sparkline = screen.getByTestId('series-sparkline');
    expect(sparkline).toBeInTheDocument();
    expect(sparkline).toHaveAttribute('data-points', '3');
  });

  it('shows the green freshness dot when isFresh is true', () => {
    mockUseLiveTelemetry.mockReturnValue(FRESH_SNAPSHOT);
    const widget = makeWidget({ bindingV2: { deviceKey: 'dev-abc', metric: 'temperature' } });
    render(<DeviceSignal widget={widget} />);
    const dot = screen.getByTestId('freshness-dot');
    expect(dot).toHaveClass('bg-green-500');
  });

  it('renders the metric label', () => {
    mockUseLiveTelemetry.mockReturnValue(FRESH_SNAPSHOT);
    const widget = makeWidget({ bindingV2: { deviceKey: 'dev-abc', metric: 'temperature' } });
    render(<DeviceSignal widget={widget} />);
    expect(screen.getByText('temperature')).toBeInTheDocument();
  });
});

describe('DeviceSignal — stale state', () => {
  it('shows the gray freshness dot when isFresh is false', () => {
    mockUseLiveTelemetry.mockReturnValue(STALE_SNAPSHOT);
    const widget = makeWidget({ bindingV2: { deviceKey: 'dev-xyz', metric: 'pressure' } });
    render(<DeviceSignal widget={widget} />);
    const dot = screen.getByTestId('freshness-dot');
    expect(dot).toHaveClass('bg-gray-400');
  });
});

describe('DeviceSignal — no data yet', () => {
  it('shows a dash when latest is null', () => {
    mockUseLiveTelemetry.mockReturnValue(EMPTY_SNAPSHOT);
    const widget = makeWidget({ bindingV2: { deviceKey: 'dev-new', metric: 'value' } });
    render(<DeviceSignal widget={widget} />);
    expect(screen.getByTestId('live-value')).toHaveTextContent('—');
  });
});

// ─── bindingV2 round-trip through WidgetConfigSchema ──────────────────────────

describe('bindingV2 serialization round-trip', () => {
  it('survives a JSON serialize → parse cycle (simulating Dashboard.layout persistence)', () => {
    const original = makeWidget({ bindingV2: { deviceKey: 'dev-round-trip', metric: 'humidity' } });

    // Simulate what dashboard-grid does: JSON.stringify → JSON.parse (the layout is stored as JSON in Prisma)
    const serialized = JSON.parse(JSON.stringify(original)) as unknown;
    const restored = WidgetConfigSchema.parse(serialized);

    expect(restored.bindingV2?.deviceKey).toBe('dev-round-trip');
    expect(restored.bindingV2?.metric).toBe('humidity');
  });

  it('restores an unbound widget (no bindingV2) without error', () => {
    const original = makeWidget();
    const serialized = JSON.parse(JSON.stringify(original)) as unknown;
    const restored = WidgetConfigSchema.parse(serialized);
    expect(restored.bindingV2).toBeUndefined();
  });
});

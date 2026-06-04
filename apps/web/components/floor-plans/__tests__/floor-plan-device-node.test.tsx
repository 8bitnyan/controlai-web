import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { NodeProps } from '@xyflow/react';
import type { LiveTelemetrySnapshot } from '@/hooks/use-live-telemetry';

// ─── useLiveTelemetry mock ────────────────────────────────────────────────────

const mockUseLiveTelemetry = vi.fn();

vi.mock('@/hooks/use-live-telemetry', () => ({
  useLiveTelemetry: (deviceKey: string) => mockUseLiveTelemetry(deviceKey),
}));

// ─── SeriesSparkline mock ─────────────────────────────────────────────────────

vi.mock('@/components/canvas/nodes/series-sparkline', () => ({
  SeriesSparkline: ({ series }: { series: unknown[] }) => (
    <div data-testid="series-sparkline" data-series-length={series.length} />
  ),
}));

// ─── StatusDot mock ───────────────────────────────────────────────────────────

vi.mock('@/components/canvas/nodes/status-dot', () => ({
  StatusDot: ({ status, className }: { status: string; className?: string }) => (
    <span data-testid="status-dot" data-status={status} className={className} />
  ),
}));

// ─── Component import (after mocks) ──────────────────────────────────────────

import FloorPlanDeviceNode, { type FloorPlanDeviceNodeData } from '../floor-plan-device-node';

// ─── Helpers ──────────────────────────────────────────────────────────────────

function makeNodeProps(data: FloorPlanDeviceNodeData): NodeProps {
  return {
    id: 'test-node',
    data: data as unknown as Record<string, unknown>,
    type: 'floorPlanDevice',
    selected: false,
    isConnectable: true,
    zIndex: 0,
    positionAbsoluteX: 0,
    positionAbsoluteY: 0,
    dragging: false,
  } as unknown as NodeProps;
}

function makeFreshSnapshot(value: number, seriesLength = 3): LiveTelemetrySnapshot {
  const now = Date.now();
  const series = Array.from({ length: seriesLength }, (_, i) => ({
    ts: now - (seriesLength - i) * 1000,
    value: value + i,
  }));
  return {
    latest: { ts: now - 2_000, value },
    series,
    lastTs: now - 2_000,
    isFresh: true,
  };
}

function makeStaleSnapshot(): LiveTelemetrySnapshot {
  return {
    latest: null,
    series: [],
    lastTs: 0,
    isFresh: false,
  };
}

const DEVICE_KEY = 'dev-1';

// ─── Reset mock between tests ──────────────────────────────────────────────────

beforeEach(() => {
  vi.clearAllMocks();
  // Default: stale / no data
  mockUseLiveTelemetry.mockReturnValue(makeStaleSnapshot());
});

// ─── Simple mode ───────────────────────────────────────────────────────────────

describe('Simple mode', () => {
  it('renders green fill and solid outline when telemetry is fresh and REGISTERED', () => {
    mockUseLiveTelemetry.mockReturnValue(makeFreshSnapshot(42));

    render(
      <FloorPlanDeviceNode
        {...makeNodeProps({
          deviceKey: DEVICE_KEY,
          name: 'Sensor A',
          registrationState: 'REGISTERED',
          viewMode: 'simple',
        })}
      />,
    );

    const pill = screen.getByTestId('fp-node-pill');
    expect(pill).toHaveClass('bg-green-500');
    expect(pill).not.toHaveClass('border-dashed');
  });

  it('renders gray fill and dashed outline when telemetry is stale and state is ORPHANED', () => {
    mockUseLiveTelemetry.mockReturnValue(makeStaleSnapshot());

    render(
      <FloorPlanDeviceNode
        {...makeNodeProps({
          deviceKey: DEVICE_KEY,
          name: 'Dead Sensor',
          registrationState: 'ORPHANED',
          viewMode: 'simple',
        })}
      />,
    );

    const pill = screen.getByTestId('fp-node-pill');
    expect(pill).toHaveClass('bg-gray-400');
    expect(pill).toHaveClass('border-dashed');
  });

  it('renders gray fill and dashed outline for UNREGISTERED with no telemetry', () => {
    render(
      <FloorPlanDeviceNode
        {...makeNodeProps({
          deviceKey: DEVICE_KEY,
          name: 'New Device',
          registrationState: 'UNREGISTERED',
          viewMode: 'simple',
        })}
      />,
    );

    const pill = screen.getByTestId('fp-node-pill');
    expect(pill).toHaveClass('bg-gray-400');
    expect(pill).toHaveClass('border-dashed');
  });

  it('does NOT render SeriesSparkline in simple mode', () => {
    render(
      <FloorPlanDeviceNode
        {...makeNodeProps({
          deviceKey: DEVICE_KEY,
          name: 'Sensor',
          registrationState: 'REGISTERED',
          viewMode: 'simple',
        })}
      />,
    );

    expect(screen.queryByTestId('series-sparkline')).not.toBeInTheDocument();
  });

  it('calls useLiveTelemetry with the node deviceKey', () => {
    render(
      <FloorPlanDeviceNode
        {...makeNodeProps({
          deviceKey: DEVICE_KEY,
          name: 'Sensor',
          registrationState: 'REGISTERED',
          viewMode: 'simple',
        })}
      />,
    );

    expect(mockUseLiveTelemetry).toHaveBeenCalledWith(DEVICE_KEY);
  });
});

// ─── Detailed mode — live device shows value + sparkline ─────────────────────

describe('Detailed mode — live device', () => {
  it('shows live value from useLiveTelemetry in the detail view', () => {
    mockUseLiveTelemetry.mockReturnValue(makeFreshSnapshot(98));

    render(
      <FloorPlanDeviceNode
        {...makeNodeProps({
          deviceKey: DEVICE_KEY,
          name: 'Temp Sensor',
          registrationState: 'REGISTERED',
          viewMode: 'detailed',
        })}
      />,
    );

    expect(screen.getByText('98')).toBeInTheDocument();
  });

  it('renders SeriesSparkline with series from useLiveTelemetry', () => {
    mockUseLiveTelemetry.mockReturnValue(makeFreshSnapshot(42, 5));

    render(
      <FloorPlanDeviceNode
        {...makeNodeProps({
          deviceKey: DEVICE_KEY,
          name: 'Temp Sensor',
          registrationState: 'REGISTERED',
          viewMode: 'detailed',
        })}
      />,
    );

    const sparkline = screen.getByTestId('series-sparkline');
    expect(sparkline).toBeInTheDocument();
    expect(sparkline).toHaveAttribute('data-series-length', '5');
  });

  it('shows HEALTHY status dot when telemetry is fresh', () => {
    mockUseLiveTelemetry.mockReturnValue(makeFreshSnapshot(42));

    render(
      <FloorPlanDeviceNode
        {...makeNodeProps({
          deviceKey: DEVICE_KEY,
          name: 'Temp Sensor',
          registrationState: 'REGISTERED',
          viewMode: 'detailed',
        })}
      />,
    );

    const dot = screen.getByTestId('status-dot');
    expect(dot).toHaveAttribute('data-status', 'HEALTHY');
  });

  it('renders device name label', () => {
    mockUseLiveTelemetry.mockReturnValue(makeFreshSnapshot(42));

    render(
      <FloorPlanDeviceNode
        {...makeNodeProps({
          deviceKey: DEVICE_KEY,
          name: 'Humidity Unit',
          registrationState: 'REGISTERED',
          viewMode: 'detailed',
        })}
      />,
    );

    expect(screen.getByText('Humidity Unit')).toBeInTheDocument();
  });
});

// ─── Detailed mode — stale/offline device ─────────────────────────────────────

describe('Detailed mode — stale/offline device', () => {
  it('shows UNKNOWN status dot when isFresh is false', () => {
    mockUseLiveTelemetry.mockReturnValue(makeStaleSnapshot());

    render(
      <FloorPlanDeviceNode
        {...makeNodeProps({
          deviceKey: DEVICE_KEY,
          name: 'Offline Sensor',
          registrationState: 'REGISTERED',
          viewMode: 'detailed',
        })}
      />,
    );

    const dot = screen.getByTestId('status-dot');
    expect(dot).toHaveAttribute('data-status', 'UNKNOWN');
  });

  it('renders gray pill fill when isFresh is false', () => {
    mockUseLiveTelemetry.mockReturnValue(makeStaleSnapshot());

    render(
      <FloorPlanDeviceNode
        {...makeNodeProps({
          deviceKey: DEVICE_KEY,
          name: 'Offline Sensor',
          registrationState: 'REGISTERED',
          viewMode: 'detailed',
        })}
      />,
    );

    const pill = screen.getByTestId('fp-node-pill');
    expect(pill).toHaveClass('bg-gray-400');
  });

  it('does not render a numeric value when latest is null', () => {
    mockUseLiveTelemetry.mockReturnValue(makeStaleSnapshot());

    render(
      <FloorPlanDeviceNode
        {...makeNodeProps({
          deviceKey: DEVICE_KEY,
          name: 'No Signal',
          registrationState: 'REGISTERED',
          viewMode: 'detailed',
        })}
      />,
    );

    // No numeric value span — only the name "No Signal" is visible text
    expect(screen.queryByText(/^\d+(\.\d+)?$/)).not.toBeInTheDocument();
  });

  it('renders SeriesSparkline with empty series when stale', () => {
    mockUseLiveTelemetry.mockReturnValue(makeStaleSnapshot());

    render(
      <FloorPlanDeviceNode
        {...makeNodeProps({
          deviceKey: DEVICE_KEY,
          name: 'Offline',
          registrationState: 'REGISTERED',
          viewMode: 'detailed',
        })}
      />,
    );

    const sparkline = screen.getByTestId('series-sparkline');
    expect(sparkline).toHaveAttribute('data-series-length', '0');
  });
});

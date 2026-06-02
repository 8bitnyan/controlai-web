import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { NodeProps } from '@xyflow/react';

// Mock NodeSparkline so it renders a testable element without real store logic.
vi.mock('@/components/canvas/nodes/node-sparkline', () => ({
  NodeSparkline: ({ canvasNodeId }: { canvasNodeId: string }) => (
    <div data-testid="node-sparkline" data-canvas-node-id={canvasNodeId} />
  ),
}));

// StatusDot uses JSX without a direct React import (relies on the Next.js automatic
// JSX transform). In the vitest/jsdom environment that transform is not applied to
// third-party component files, so we stub it with a simple, self-contained element.
vi.mock('@/components/canvas/nodes/status-dot', () => ({
  StatusDot: ({ status, className }: { status: string; className?: string }) => (
    <span data-testid="status-dot" data-status={status} className={className} />
  ),
}));

import FloorPlanDeviceNode, { type FloorPlanDeviceNodeData } from '../floor-plan-device-node';
import { useCanvasStore } from '@/stores/canvas-store';
import type { DeviceRow } from '@/stores/canvas-store';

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

function makeDevice(overrides: Partial<DeviceRow> = {}): DeviceRow {
  return {
    deviceKey: 'dev-1',
    deviceTypeId: 'core-generic-sensor',
    registrationState: 'REGISTERED',
    shadowUuid: 'shadow-1',
    simulationDesired: false,
    config: {},
    telemetry: [],
    ...overrides,
  };
}

const DEVICE_KEY = 'dev-1';
const FRESH_TS = Date.now() - 5_000; // 5 s ago — within the 30 s window
const STALE_TS = Date.now() - 60_000; // 60 s ago — outside the window

// ─── Store reset between tests ─────────────────────────────────────────────────

beforeEach(() => {
  useCanvasStore.setState({ nodeDevices: new Map() });
});

// ─── Simple mode — fresh telemetry + REGISTERED ────────────────────────────────

describe('Simple mode', () => {
  it('renders green fill and solid outline when telemetry is fresh and state is REGISTERED', () => {
    useCanvasStore.getState().setNodeDevice(
      DEVICE_KEY,
      makeDevice({
        deviceKey: DEVICE_KEY,
        registrationState: 'REGISTERED',
        telemetry: [{ ts: FRESH_TS, value: 42 }],
      }),
    );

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

  it('renders green fill and solid outline when state is REGISTERING with fresh telemetry', () => {
    useCanvasStore.getState().setNodeDevice(
      DEVICE_KEY,
      makeDevice({
        deviceKey: DEVICE_KEY,
        registrationState: 'REGISTERING',
        telemetry: [{ ts: FRESH_TS, value: 1 }],
      }),
    );

    render(
      <FloorPlanDeviceNode
        {...makeNodeProps({
          deviceKey: DEVICE_KEY,
          name: 'Sensor B',
          registrationState: 'REGISTERING',
          viewMode: 'simple',
        })}
      />,
    );

    const pill = screen.getByTestId('fp-node-pill');
    expect(pill).toHaveClass('bg-green-500');
    expect(pill).not.toHaveClass('border-dashed');
  });

  it('renders gray fill and dashed outline when telemetry is stale and state is ORPHANED', () => {
    useCanvasStore.getState().setNodeDevice(
      DEVICE_KEY,
      makeDevice({
        deviceKey: DEVICE_KEY,
        registrationState: 'ORPHANED',
        telemetry: [{ ts: STALE_TS, value: 0 }],
      }),
    );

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
    useCanvasStore.getState().setNodeDevice(
      DEVICE_KEY,
      makeDevice({
        deviceKey: DEVICE_KEY,
        registrationState: 'UNREGISTERED',
        telemetry: [],
      }),
    );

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

  it('does NOT render NodeSparkline', () => {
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

    expect(screen.queryByTestId('node-sparkline')).not.toBeInTheDocument();
  });
});

// ─── Detailed mode ─────────────────────────────────────────────────────────────

describe('Detailed mode', () => {
  it('renders the fp-node-detailed container', () => {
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

    expect(screen.getByTestId('fp-node-detailed')).toBeInTheDocument();
  });

  it('renders NodeSparkline with the correct canvasNodeId', () => {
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

    const sparkline = screen.getByTestId('node-sparkline');
    expect(sparkline).toBeInTheDocument();
    expect(sparkline).toHaveAttribute('data-canvas-node-id', DEVICE_KEY);
  });

  it('shows the device name label', () => {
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

  it('shows the latest numeric value when telemetry is present', () => {
    useCanvasStore.getState().setNodeDevice(
      DEVICE_KEY,
      makeDevice({
        deviceKey: DEVICE_KEY,
        registrationState: 'REGISTERED',
        telemetry: [
          { ts: STALE_TS, value: 10 },
          { ts: FRESH_TS, value: 98 },
        ],
      }),
    );

    render(
      <FloorPlanDeviceNode
        {...makeNodeProps({
          deviceKey: DEVICE_KEY,
          name: 'Sensor',
          registrationState: 'REGISTERED',
          viewMode: 'detailed',
        })}
      />,
    );

    expect(screen.getByText('98')).toBeInTheDocument();
  });

  it('still renders the pill with correct fill and outline in detailed mode', () => {
    useCanvasStore.getState().setNodeDevice(
      DEVICE_KEY,
      makeDevice({
        deviceKey: DEVICE_KEY,
        registrationState: 'ORPHANED',
        telemetry: [{ ts: STALE_TS, value: 0 }],
      }),
    );

    render(
      <FloorPlanDeviceNode
        {...makeNodeProps({
          deviceKey: DEVICE_KEY,
          name: 'Offline',
          registrationState: 'ORPHANED',
          viewMode: 'detailed',
        })}
      />,
    );

    const pill = screen.getByTestId('fp-node-pill');
    expect(pill).toHaveClass('bg-gray-400');
    expect(pill).toHaveClass('border-dashed');
  });
});

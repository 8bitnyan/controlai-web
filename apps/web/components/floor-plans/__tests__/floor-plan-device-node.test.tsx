/**
 * Unit tests for FloorPlanDeviceNode component.
 *
 * Verifies:
 *  - Simple mode renders a compact pill with correct fill/outline
 *  - Detailed mode renders a card with sparkline
 *  - Online/offline state from telemetry window (30 s)
 *  - Registration state → outline style
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import React from 'react';

// ─── Mock xyflow ───────────────────────────────────────────────────────────────

vi.mock('@xyflow/react', () => ({
  useNodesState: vi.fn(() => [[], vi.fn(), vi.fn()]),
  Background: () => null,
  Controls: () => null,
  ReactFlow: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  ReactFlowProvider: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  useViewport: vi.fn(() => ({ x: 0, y: 0, zoom: 1 })),
}));

// ─── Mock canvas-store ─────────────────────────────────────────────────────────

const mockTelemetry = vi.fn(() => undefined);

vi.mock('@/stores/canvas-store', () => ({
  useCanvasStore: vi.fn((selector: (state: unknown) => unknown) => {
    const fakeStore = {
      nodeDevices: {
        get: (id: string) => {
          const t = mockTelemetry();
          return t ? { telemetry: t } : undefined;
        },
      },
    };
    return selector(fakeStore);
  }),
}));

// ─── Mock NodeSparkline ────────────────────────────────────────────────────────

vi.mock('@/components/canvas/nodes/node-sparkline', () => ({
  NodeSparkline: ({ canvasNodeId }: { canvasNodeId: string }) => (
    <div data-testid={`sparkline-${canvasNodeId}`}>Sparkline</div>
  ),
}));

// ─── Component under test ──────────────────────────────────────────────────────

import { FloorPlanDeviceNode, type FloorPlanNodeData } from '../floor-plan-device-node';

// ─── Helper to build NodeProps-like shape ──────────────────────────────────────

function makeNodeProps(data: Partial<FloorPlanNodeData> = {}): Parameters<typeof FloorPlanDeviceNode>[0] {
  return {
    id: 'node-1',
    selected: false,
    data: {
      deviceKey: 'dev-1',
      canvasNodeId: 'cnode-1',
      label: 'Sensor A',
      deviceTypeId: 'temp',
      registrationState: 'REGISTERED',
      viewMode: 'simple',
      ...data,
    } as FloorPlanNodeData,
  } as Parameters<typeof FloorPlanDeviceNode>[0];
}

describe('FloorPlanDeviceNode — simple mode', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockTelemetry.mockReturnValue(undefined);
  });

  it('renders a compact pill in simple mode', () => {
    const props = makeNodeProps({ viewMode: 'simple' });
    render(<FloorPlanDeviceNode {...props} />);

    const pill = screen.getByRole('img');
    expect(pill).toBeInTheDocument();
    // No sparkline in simple mode
    expect(screen.queryByTestId('sparkline-cnode-1')).not.toBeInTheDocument();
  });

  it('shows gray fill when offline (no recent telemetry)', () => {
    mockTelemetry.mockReturnValue([]);
    const props = makeNodeProps({ viewMode: 'simple' });
    render(<FloorPlanDeviceNode {...props} />);

    const pill = screen.getByRole('img');
    expect(pill.className).toContain('bg-gray');
  });

  it('shows green fill when online (telemetry within 30 s)', () => {
    mockTelemetry.mockReturnValue([{ ts: Date.now() - 5_000, value: 23.4 }]);
    const props = makeNodeProps({ viewMode: 'simple' });
    render(<FloorPlanDeviceNode {...props} />);

    const pill = screen.getByRole('img');
    expect(pill.className).toContain('bg-green');
  });

  it('shows gray fill when telemetry is older than 30 s', () => {
    mockTelemetry.mockReturnValue([{ ts: Date.now() - 35_000, value: 23.4 }]);
    const props = makeNodeProps({ viewMode: 'simple' });
    render(<FloorPlanDeviceNode {...props} />);

    const pill = screen.getByRole('img');
    expect(pill.className).toContain('bg-gray');
  });

  it('renders solid outline for REGISTERED device', () => {
    const props = makeNodeProps({ viewMode: 'simple', registrationState: 'REGISTERED' });
    render(<FloorPlanDeviceNode {...props} />);

    const pill = screen.getByRole('img');
    // Check the style attribute string (more reliable in jsdom than computed style)
    const styleAttr = pill.getAttribute('style') ?? '';
    expect(styleAttr).toContain('solid');
  });

  it('renders dashed outline for UNREGISTERED device', () => {
    const props = makeNodeProps({ viewMode: 'simple', registrationState: 'UNREGISTERED' });
    render(<FloorPlanDeviceNode {...props} />);

    const pill = screen.getByRole('img');
    const styleAttr = pill.getAttribute('style') ?? '';
    expect(styleAttr).toContain('dashed');
  });

  it('renders solid outline for REGISTERING device', () => {
    const props = makeNodeProps({ viewMode: 'simple', registrationState: 'REGISTERING' });
    render(<FloorPlanDeviceNode {...props} />);

    const pill = screen.getByRole('img');
    const styleAttr = pill.getAttribute('style') ?? '';
    expect(styleAttr).toContain('solid');
  });

  it('renders dashed outline for ORPHANED device', () => {
    const props = makeNodeProps({ viewMode: 'simple', registrationState: 'ORPHANED' });
    render(<FloorPlanDeviceNode {...props} />);

    const pill = screen.getByRole('img');
    const styleAttr = pill.getAttribute('style') ?? '';
    expect(styleAttr).toContain('dashed');
  });
});

describe('FloorPlanDeviceNode — detailed mode', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockTelemetry.mockReturnValue(undefined);
  });

  it('renders a card with sparkline in detailed mode', () => {
    const props = makeNodeProps({ viewMode: 'detailed' });
    render(<FloorPlanDeviceNode {...props} />);

    // Sparkline should be present
    expect(screen.getByTestId('sparkline-cnode-1')).toBeInTheDocument();
  });

  it('shows device label in detailed mode', () => {
    const props = makeNodeProps({ viewMode: 'detailed', label: 'Temperature Probe' });
    render(<FloorPlanDeviceNode {...props} />);

    expect(screen.getByText('Temperature Probe')).toBeInTheDocument();
  });

  it('shows latest numeric value in detailed mode when available', () => {
    mockTelemetry.mockReturnValue([{ ts: Date.now() - 1000, value: 23.456 }]);
    const props = makeNodeProps({ viewMode: 'detailed' });
    render(<FloorPlanDeviceNode {...props} />);

    // Value is formatted to 2 decimal places
    expect(screen.getByText('23.46')).toBeInTheDocument();
  });

  it('does not show value line when no telemetry', () => {
    mockTelemetry.mockReturnValue([]);
    const props = makeNodeProps({ viewMode: 'detailed' });
    render(<FloorPlanDeviceNode {...props} />);

    // No formatted number visible
    expect(screen.queryByText(/^\d+\.\d{2}$/)).not.toBeInTheDocument();
  });
});

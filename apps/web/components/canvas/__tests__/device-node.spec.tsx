import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import DeviceNode from '../nodes/device-node';

// ─── canvas-store mock ────────────────────────────────────────────────────────

const getDeviceByCanvasNodeId = vi.fn();

vi.mock('@/stores/canvas-store', () => ({
  useCanvasStore: (sel: (s: unknown) => unknown) => sel({ getDeviceByCanvasNodeId }),
}));

// ─── useLiveTelemetry mock ────────────────────────────────────────────────────

const mockUseLiveTelemetry = vi.fn();

vi.mock('@/hooks/use-live-telemetry', () => ({
  useLiveTelemetry: (deviceKey: string) => mockUseLiveTelemetry(deviceKey),
}));

// ─── Shared-types mock ───────────────────────────────────────────────────────

vi.mock('@controlai-web/shared-types', () => ({
  getDeviceType: () => ({
    visual: { iconRef: 'Box', accentColor: '#000' },
    category: 'sensor',
    displayName: 'Sensor',
    ports: [],
  }),
  getDeviceByCanvasNodeId: () => undefined,
}));

// ─── Other dependency mocks ───────────────────────────────────────────────────

vi.mock('../canvas-context', () => ({ useCanvasContext: () => ({ orgId: 'o1', siteGroupId: 's1' }) }));

vi.mock('@/lib/trpc/client', () => ({
  trpc: {
    deviceType: { get: { useQuery: () => ({ data: undefined }) } },
    broker: { list: { useQuery: () => ({ data: [] }) } },
    gateway: { byCanvasNode: { useQuery: () => ({ data: null }) } },
  },
}));

vi.mock('../nodes/node-config-dialog', () => ({ NodeConfigDialog: () => null }));
vi.mock('../nodes/node-detail-dialog', () => ({ NodeDetailDialog: () => null }));

vi.mock('../nodes/status-dot', () => ({
  StatusDot: ({ isFresh }: { isFresh?: boolean }) => (
    <span data-testid="status-dot" data-is-fresh={String(isFresh)} />
  ),
}));

vi.mock('../nodes/node-sparkline', () => ({
  NodeSparkline: ({ series }: { series: unknown[] }) => (
    <div data-testid="node-sparkline" data-series-length={series.length} />
  ),
}));

vi.mock('@/components/devices/connect-serial-dialog', () => ({
  ConnectSerialDialog: () => null,
}));

vi.mock('@xyflow/react', () => ({
  Handle: () => null,
  NodeResizer: () => null,
  Position: { Left: 'left', Right: 'right' },
  useUpdateNodeInternals: () => vi.fn(),
}));

// ─── Helpers ──────────────────────────────────────────────────────────────────

function makeNodeProps(overrides: Record<string, unknown> = {}) {
  return {
    id: 'n1',
    selected: false,
    data: { label: 'n' } as unknown,
    dragging: false,
    type: 'sensor',
    zIndex: 1,
    isConnectable: true,
    draggable: true,
    selectable: true,
    deletable: true,
    positionAbsoluteX: 0,
    positionAbsoluteY: 0,
    ...overrides,
  } as Parameters<typeof DeviceNode>[0];
}

const STALE_SNAPSHOT = { isFresh: false, latest: null, series: [], lastTs: 0 };

function freshSnapshot(value: number, seriesLength = 3) {
  const now = Date.now();
  return {
    isFresh: true,
    latest: { ts: now - 1000, value },
    series: Array.from({ length: seriesLength }, (_, i) => ({ ts: now - i * 1000, value: value + i })),
    lastTs: now - 1000,
  };
}

// ─── Reset mocks ──────────────────────────────────────────────────────────────

beforeEach(() => {
  vi.clearAllMocks();
  mockUseLiveTelemetry.mockReturnValue(STALE_SNAPSHOT);
});

// ─── Legacy registration state tests (unchanged) ──────────────────────────────

describe('DeviceNode — registration state', () => {
  it('shows dashed border + ghost icon when UNREGISTERED', () => {
    getDeviceByCanvasNodeId.mockReturnValue({ registrationState: 'UNREGISTERED', deviceKey: 'dev1' });
    const { container } = render(<DeviceNode {...makeNodeProps()} />);
    expect(container.querySelector('.border-dashed')).toBeTruthy();
    expect(container.querySelector('.opacity-40')).toBeTruthy();
  });

  it('shows solid border when REGISTERED', () => {
    getDeviceByCanvasNodeId.mockReturnValue({ registrationState: 'REGISTERED', deviceKey: 'dev1', realUuid: 'uuid' });
    const { container } = render(<DeviceNode {...makeNodeProps()} />);
    expect(container.querySelector('.border-solid')).toBeTruthy();
    expect(screen.getByText('uuid')).toBeInTheDocument();
  });

  it('shows Unregistered badge immediately for a fresh sensor node (no device row)', () => {
    // category: 'sensor' is the default in the shared-types mock above
    getDeviceByCanvasNodeId.mockReturnValue(undefined);
    const { container } = render(<DeviceNode {...makeNodeProps()} />);
    expect(container.querySelector('.border-dashed')).toBeTruthy();
    expect(screen.getByText('Unregistered')).toBeInTheDocument();
  });

  it('shows no Unregistered badge for a fresh infra node (no device row)', () => {
    // Use manifestOverride to simulate a broker (infra) category node
    getDeviceByCanvasNodeId.mockReturnValue(undefined);
    const brokerManifest = { visual: { iconRef: 'Box', accentColor: '#000' }, category: 'broker', displayName: 'Broker', ports: [] };
    render(<DeviceNode {...makeNodeProps({ data: { label: 'n', manifestOverride: brokerManifest } })} />);
    expect(screen.queryByText('Unregistered')).not.toBeInTheDocument();
  });
});

// ─── Simulated device cover tests ────────────────────────────────────────────

describe('DeviceNode — simulated device cover', () => {
  it('shows cover + "Simulated" badge for REGISTERED gateway device (gw- prefix)', () => {
    getDeviceByCanvasNodeId.mockReturnValue({
      registrationState: 'REGISTERED',
      deviceKey: 'dev1',
      realUuid: 'gw-5ec93fb6',
    });
    const { container } = render(<DeviceNode {...makeNodeProps()} />);
    expect(container.querySelector('.border-dashed')).toBeTruthy();
    expect(container.querySelector('.opacity-40')).toBeTruthy();
    expect(screen.getByText('Simulated')).toBeInTheDocument();
    expect(screen.queryByText('Unregistered')).not.toBeInTheDocument();
  });

  it('shows cover + "Simulated" badge for REGISTERED sensor device (sim- prefix)', () => {
    getDeviceByCanvasNodeId.mockReturnValue({
      registrationState: 'REGISTERED',
      deviceKey: 'dev2',
      realUuid: 'sim-0523a6fa',
    });
    const { container } = render(<DeviceNode {...makeNodeProps()} />);
    expect(container.querySelector('.border-dashed')).toBeTruthy();
    expect(container.querySelector('.opacity-40')).toBeTruthy();
    expect(screen.getByText('Simulated')).toBeInTheDocument();
    expect(screen.queryByText('Unregistered')).not.toBeInTheDocument();
  });

  it('shows NO cover for REGISTERED real board with hex realUuid', () => {
    getDeviceByCanvasNodeId.mockReturnValue({
      registrationState: 'REGISTERED',
      deviceKey: 'dev3',
      realUuid: '2E0042001351353230363438',
    });
    const { container } = render(<DeviceNode {...makeNodeProps()} />);
    expect(container.querySelector('.border-dashed')).toBeFalsy();
    expect(container.querySelector('.opacity-40')).toBeFalsy();
    expect(screen.queryByText('Simulated')).not.toBeInTheDocument();
    expect(screen.queryByText('Unregistered')).not.toBeInTheDocument();
  });

  it('shows "Unregistered" badge (not "Simulated") for UNREGISTERED device', () => {
    getDeviceByCanvasNodeId.mockReturnValue({
      registrationState: 'UNREGISTERED',
      deviceKey: 'dev4',
    });
    const { container } = render(<DeviceNode {...makeNodeProps()} />);
    expect(container.querySelector('.border-dashed')).toBeTruthy();
    expect(screen.getByText('Unregistered')).toBeInTheDocument();
    expect(screen.queryByText('Simulated')).not.toBeInTheDocument();
  });
});

// ─── Live-telemetry integration tests ────────────────────────────────────────

describe('DeviceNode — live telemetry', () => {
  it('calls useLiveTelemetry with the device deviceKey', () => {
    getDeviceByCanvasNodeId.mockReturnValue({ registrationState: 'REGISTERED', deviceKey: 'mykey' });
    render(<DeviceNode {...makeNodeProps()} />);
    expect(mockUseLiveTelemetry).toHaveBeenCalledWith('mykey');
  });

  it('calls useLiveTelemetry with empty string when no device', () => {
    getDeviceByCanvasNodeId.mockReturnValue(undefined);
    render(<DeviceNode {...makeNodeProps()} />);
    expect(mockUseLiveTelemetry).toHaveBeenCalledWith('');
  });

  it('passes isFresh=true to StatusDot when telemetry is fresh', () => {
    getDeviceByCanvasNodeId.mockReturnValue({ registrationState: 'REGISTERED', deviceKey: 'dev-fresh' });
    mockUseLiveTelemetry.mockReturnValue(freshSnapshot(42));
    render(<DeviceNode {...makeNodeProps()} />);
    expect(screen.getByTestId('status-dot')).toHaveAttribute('data-is-fresh', 'true');
  });

  it('passes isFresh=false to StatusDot when telemetry is stale', () => {
    getDeviceByCanvasNodeId.mockReturnValue({ registrationState: 'REGISTERED', deviceKey: 'dev-stale' });
    mockUseLiveTelemetry.mockReturnValue(STALE_SNAPSHOT);
    render(<DeviceNode {...makeNodeProps()} />);
    expect(screen.getByTestId('status-dot')).toHaveAttribute('data-is-fresh', 'false');
  });

  it('renders NodeSparkline with live series', () => {
    getDeviceByCanvasNodeId.mockReturnValue({ registrationState: 'REGISTERED', deviceKey: 'dev1' });
    mockUseLiveTelemetry.mockReturnValue(freshSnapshot(10, 5));
    render(<DeviceNode {...makeNodeProps()} />);
    expect(screen.getByTestId('node-sparkline')).toHaveAttribute('data-series-length', '5');
  });

  it('renders NodeSparkline with empty series when stale', () => {
    getDeviceByCanvasNodeId.mockReturnValue({ registrationState: 'REGISTERED', deviceKey: 'dev1' });
    mockUseLiveTelemetry.mockReturnValue(STALE_SNAPSHOT);
    render(<DeviceNode {...makeNodeProps()} />);
    expect(screen.getByTestId('node-sparkline')).toHaveAttribute('data-series-length', '0');
  });

  it('shows latest value when telemetry is fresh', () => {
    getDeviceByCanvasNodeId.mockReturnValue({ registrationState: 'REGISTERED', deviceKey: 'dev1' });
    mockUseLiveTelemetry.mockReturnValue(freshSnapshot(99));
    render(<DeviceNode {...makeNodeProps()} />);
    expect(screen.getByTestId('latest-value')).toHaveTextContent('99');
  });

  it('does not show latest value when telemetry is stale', () => {
    getDeviceByCanvasNodeId.mockReturnValue({ registrationState: 'REGISTERED', deviceKey: 'dev1' });
    mockUseLiveTelemetry.mockReturnValue(STALE_SNAPSHOT);
    render(<DeviceNode {...makeNodeProps()} />);
    expect(screen.queryByTestId('latest-value')).not.toBeInTheDocument();
  });
});

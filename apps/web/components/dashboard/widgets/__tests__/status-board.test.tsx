import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { LiveTelemetrySnapshot } from '@/hooks/use-live-telemetry';

// ─── Mocks ────────────────────────────────────────────────────────────────────

vi.mock('@/hooks/use-live-telemetry', () => ({
  useLiveTelemetry: vi.fn(),
}));

vi.mock('@/lib/trpc/client', () => ({
  trpc: {
    device: {
      list: {
        useQuery: vi.fn(),
      },
    },
  },
}));

vi.mock('@/components/canvas/nodes/status-dot', () => ({
  StatusDot: ({ isFresh }: { isFresh?: boolean }) => (
    <span
      data-testid="status-dot"
      data-fresh={String(isFresh ?? false)}
    />
  ),
}));

import { useLiveTelemetry } from '@/hooks/use-live-telemetry';
import { trpc } from '@/lib/trpc/client';
import { StatusBoard } from '../status-board';

const mockUseLiveTelemetry = vi.mocked(useLiveTelemetry);
const mockUseQuery = vi.mocked(trpc.device.list.useQuery);

const FRESH_SNAPSHOT: LiveTelemetrySnapshot = {
  latest: { ts: Date.now() - 1_000, value: 1 },
  series: [],
  lastTs: Date.now() - 1_000,
  isFresh: true,
};

const STALE_SNAPSHOT: LiveTelemetrySnapshot = {
  latest: null,
  series: [],
  lastTs: 0,
  isFresh: false,
};

function makeDevice(deviceKey: string, registrationState = 'REGISTERED') {
  return {
    deviceKey,
    registrationState,
    siteId: 'site-1',
    deviceTypeId: 'dtype-1',
    canvasNodeId: 'node-1',
    config: null,
    portBindings: null,
    simulationDesired: false,
    realUuid: null,
    registeredAt: null,
    registeredByUserId: null,
    createdAt: new Date(),
  };
}

// ─── Tests ────────────────────────────────────────────────────────────────────

beforeEach(() => {
  mockUseLiveTelemetry.mockReturnValue(STALE_SNAPSHOT);
  mockUseQuery.mockReturnValue({ data: undefined, isLoading: false } as ReturnType<typeof mockUseQuery>);
});

describe('StatusBoard — loading state', () => {
  it('renders loading indicator while query is in flight', () => {
    mockUseQuery.mockReturnValue({ data: undefined, isLoading: true } as ReturnType<typeof mockUseQuery>);
    render(<StatusBoard orgId="org-1" siteGroupId="sg-1" />);
    expect(screen.getByText('Loading…')).toBeInTheDocument();
  });
});

describe('StatusBoard — empty state', () => {
  it('renders empty message when device list is empty', () => {
    mockUseQuery.mockReturnValue({ data: [], isLoading: false } as ReturnType<typeof mockUseQuery>);
    render(<StatusBoard orgId="org-1" siteGroupId="sg-1" />);
    expect(screen.getByText('No devices in active configuration')).toBeInTheDocument();
  });

  it('renders empty message when data is undefined', () => {
    render(<StatusBoard orgId="org-1" siteGroupId="sg-1" />);
    expect(screen.getByText('No devices in active configuration')).toBeInTheDocument();
  });
});

describe('StatusBoard — device list rendered', () => {
  it('calls trpc.device.list.useQuery with correct args', () => {
    mockUseQuery.mockReturnValue({ data: [], isLoading: false } as ReturnType<typeof mockUseQuery>);
    render(<StatusBoard orgId="org-abc" siteGroupId="sg-xyz" />);
    expect(mockUseQuery).toHaveBeenCalledWith({ orgId: 'org-abc', siteGroupId: 'sg-xyz' });
  });

  it('renders a row for each device', () => {
    mockUseQuery.mockReturnValue({
      data: [makeDevice('dev-a'), makeDevice('dev-b')],
      isLoading: false,
    } as ReturnType<typeof mockUseQuery>);
    render(<StatusBoard orgId="org-1" siteGroupId="sg-1" />);
    const rows = screen.getAllByTestId('device-status-row');
    expect(rows).toHaveLength(2);
  });

  it('renders device keys as labels', () => {
    mockUseQuery.mockReturnValue({
      data: [makeDevice('dev-alpha')],
      isLoading: false,
    } as ReturnType<typeof mockUseQuery>);
    render(<StatusBoard orgId="org-1" siteGroupId="sg-1" />);
    expect(screen.getByText('dev-alpha')).toBeInTheDocument();
  });
});

describe('StatusBoard — freshness rendering', () => {
  it('passes isFresh=true to StatusDot for a live device', () => {
    mockUseLiveTelemetry.mockReturnValue(FRESH_SNAPSHOT);
    mockUseQuery.mockReturnValue({
      data: [makeDevice('dev-live')],
      isLoading: false,
    } as ReturnType<typeof mockUseQuery>);
    render(<StatusBoard orgId="org-1" siteGroupId="sg-1" />);
    const dot = screen.getByTestId('status-dot');
    expect(dot).toHaveAttribute('data-fresh', 'true');
  });

  it('passes isFresh=false to StatusDot for a stale device', () => {
    mockUseLiveTelemetry.mockReturnValue(STALE_SNAPSHOT);
    mockUseQuery.mockReturnValue({
      data: [makeDevice('dev-stale')],
      isLoading: false,
    } as ReturnType<typeof mockUseQuery>);
    render(<StatusBoard orgId="org-1" siteGroupId="sg-1" />);
    const dot = screen.getByTestId('status-dot');
    expect(dot).toHaveAttribute('data-fresh', 'false');
  });

  it('calls useLiveTelemetry with the device key', () => {
    mockUseQuery.mockReturnValue({
      data: [makeDevice('dev-sensor-1')],
      isLoading: false,
    } as ReturnType<typeof mockUseQuery>);
    render(<StatusBoard orgId="org-1" siteGroupId="sg-1" />);
    expect(mockUseLiveTelemetry).toHaveBeenCalledWith('dev-sensor-1');
  });

  it('renders fresh and stale dots independently per device', () => {
    mockUseLiveTelemetry
      .mockReturnValueOnce(FRESH_SNAPSHOT)
      .mockReturnValueOnce(STALE_SNAPSHOT);
    mockUseQuery.mockReturnValue({
      data: [makeDevice('dev-a'), makeDevice('dev-b')],
      isLoading: false,
    } as ReturnType<typeof mockUseQuery>);
    render(<StatusBoard orgId="org-1" siteGroupId="sg-1" />);
    const dots = screen.getAllByTestId('status-dot');
    expect(dots[0]).toHaveAttribute('data-fresh', 'true');
    expect(dots[1]).toHaveAttribute('data-fresh', 'false');
  });
});

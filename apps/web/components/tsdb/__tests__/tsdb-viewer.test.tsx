/**
 * Component tests for TsdbViewer.
 *
 * Tests the three explicit UI states driven by the telemetry.range discriminator:
 *   1. available:true + rows     → table + chart rendered
 *   2. available:true + rows:[]  → "No data in range"
 *   3. available:false           → "History unavailable" with reason detail
 */

import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

// ─── echarts-for-react mock ───────────────────────────────────────────────────
// ReactECharts requires a canvas context not available in jsdom.

vi.mock('echarts-for-react', () => ({
  default: () => <div data-testid="echarts-mock" />,
}));

// ─── trpc mock ────────────────────────────────────────────────────────────────

type RangeResult =
  | { available: true; rows: Array<{ deviceKey?: string; sensorId?: string; value: number; ts: string }> }
  | { available: false; reason: 'unprovisioned' | 'endpoint-missing' | 'error'; rows: [] };

let mockRangeResult: RangeResult | undefined = undefined;
let mockIsFetching = false;

vi.mock('@/lib/trpc/client', () => ({
  trpc: {
    device: {
      list: {
        useQuery: () => ({ data: [] }),
      },
    },
    telemetry: {
      range: {
        useQuery: (_input: unknown, options: { enabled: boolean }) => ({
          data: options.enabled ? mockRangeResult : undefined,
          isFetching: options.enabled ? mockIsFetching : false,
        }),
      },
    },
  },
}));

// ─── Component import (after mocks) ──────────────────────────────────────────

import { TsdbViewer } from '../tsdb-viewer';

// ─── Helpers ──────────────────────────────────────────────────────────────────

const SAMPLE_ROWS = [
  { deviceKey: 'dev-abc', value: 23.5, ts: '2026-06-04T00:00:00.000Z' },
  { deviceKey: 'dev-abc', value: 24.0, ts: '2026-06-04T00:01:00.000Z' },
];

function renderViewer() {
  return render(<TsdbViewer orgId="org-1" siteId="site-1" />);
}

function clickRunQuery() {
  fireEvent.click(screen.getByRole('button', { name: /Run Query/i }));
}

// ─── Tests ────────────────────────────────────────────────────────────────────

beforeEach(() => {
  mockRangeResult = undefined;
  mockIsFetching = false;
  vi.clearAllMocks();
});

describe('TsdbViewer — initial state', () => {
  it('shows the prompt to run a query before any query is executed', () => {
    renderViewer();
    expect(screen.getByText(/Select a time range/i)).toBeInTheDocument();
  });

  it('renders time preset buttons', () => {
    renderViewer();
    expect(screen.getByRole('button', { name: '1h' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '6h' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '24h' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '7d' })).toBeInTheDocument();
  });

  it('renders the Run Query button', () => {
    renderViewer();
    expect(screen.getByRole('button', { name: /Run Query/i })).toBeInTheDocument();
  });
});

describe('TsdbViewer — state 1: data available', () => {
  beforeEach(() => {
    mockRangeResult = { available: true, rows: SAMPLE_ROWS };
  });

  it('renders the data view (table + chart) after Run Query', () => {
    renderViewer();
    clickRunQuery();
    expect(screen.getByTestId('state-data')).toBeInTheDocument();
  });

  it('renders the ECharts mock', () => {
    renderViewer();
    clickRunQuery();
    expect(screen.getByTestId('echarts-mock')).toBeInTheDocument();
  });

  it('renders one table row per reading', () => {
    renderViewer();
    clickRunQuery();
    // Two data rows (tbody tr) for SAMPLE_ROWS
    const rows = screen.getAllByRole('row');
    // 1 header row + 2 data rows
    expect(rows).toHaveLength(3);
  });

  it('renders device key value in table', () => {
    renderViewer();
    clickRunQuery();
    expect(screen.getAllByText('dev-abc')).toHaveLength(2);
  });
});

describe('TsdbViewer — state 2: no data in range', () => {
  beforeEach(() => {
    mockRangeResult = { available: true, rows: [] };
  });

  it('renders the no-data message', () => {
    renderViewer();
    clickRunQuery();
    expect(screen.getByTestId('state-no-data')).toBeInTheDocument();
    expect(screen.getByText('No data in range')).toBeInTheDocument();
  });

  it('does not render the data view', () => {
    renderViewer();
    clickRunQuery();
    expect(screen.queryByTestId('state-data')).not.toBeInTheDocument();
  });
});

describe('TsdbViewer — state 3: history unavailable', () => {
  it('renders unavailable for reason endpoint-missing', () => {
    mockRangeResult = { available: false, reason: 'endpoint-missing', rows: [] };
    renderViewer();
    clickRunQuery();
    expect(screen.getByTestId('state-unavailable')).toBeInTheDocument();
    expect(screen.getByText('History unavailable')).toBeInTheDocument();
    expect(screen.getByText(/Daemon query endpoint not yet available/i)).toBeInTheDocument();
  });

  it('renders unavailable for reason unprovisioned', () => {
    mockRangeResult = { available: false, reason: 'unprovisioned', rows: [] };
    renderViewer();
    clickRunQuery();
    expect(screen.getByTestId('state-unavailable')).toBeInTheDocument();
    expect(screen.getByText(/not been provisioned/i)).toBeInTheDocument();
  });

  it('renders unavailable for reason error', () => {
    mockRangeResult = { available: false, reason: 'error', rows: [] };
    renderViewer();
    clickRunQuery();
    expect(screen.getByTestId('state-unavailable')).toBeInTheDocument();
    expect(screen.getByText(/unexpected error/i)).toBeInTheDocument();
  });

  it('does not render the data view or no-data view', () => {
    mockRangeResult = { available: false, reason: 'error', rows: [] };
    renderViewer();
    clickRunQuery();
    expect(screen.queryByTestId('state-data')).not.toBeInTheDocument();
    expect(screen.queryByTestId('state-no-data')).not.toBeInTheDocument();
  });
});

describe('TsdbViewer — controls', () => {
  it('highlights the selected preset button', () => {
    renderViewer();
    const btn6h = screen.getByRole('button', { name: '6h' });
    fireEvent.click(btn6h);
    expect(btn6h.className).toContain('bg-primary');
  });
});

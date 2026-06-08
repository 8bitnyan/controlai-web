/**
 * Component tests for TsdbViewer.
 *
 * Tests the three explicit UI states driven by the telemetry.range discriminator:
 *   1. available:true + rows     → table + chart rendered
 *   2. available:true + rows:[]  → "No data in range"
 *   3. available:false           → "History unavailable" with reason detail
 *
 * Also covers the Supabase-style grid features:
 *   - Sorting columns (click header changes row order)
 *   - Global search filter (narrows rows, updates count badge)
 *   - Pagination controls presence
 *   - Chart collapse toggle
 *   - CSV export button presence
 *
 * Catalog sidebar new tests:
 *   - Tree renders device node + sensor leaves from rows
 *   - Unchecking a device leaf removes its rows from the table
 *   - "Select a device or sensor" empty state appears after Clear
 */

import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within, act } from '@testing-library/react';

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
    deviceType: {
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
    // 1 header row + 2 data rows (filters are OUTSIDE <table>, default page size 100)
    expect(rows).toHaveLength(3);
  });

  it('renders device key value in table cells', () => {
    renderViewer();
    clickRunQuery();
    // Scope to the table to avoid picking up sidebar device nodes
    const table = screen.getByRole('table');
    expect(within(table).getAllByText('dev-abc')).toHaveLength(2);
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

// ─── NEW: Grid feature tests ──────────────────────────────────────────────────

describe('TsdbViewer — sorting', () => {
  const SORT_ROWS = [
    { deviceKey: 'dev-zzz', value: 10, ts: '2026-06-04T00:02:00.000Z' },
    { deviceKey: 'dev-aaa', value: 99, ts: '2026-06-04T00:00:00.000Z' },
  ];

  beforeEach(() => {
    mockRangeResult = { available: true, rows: SORT_ROWS };
  });

  it('sorts by Device Key ascending on first click', () => {
    renderViewer();
    clickRunQuery();

    const sortBtn = screen.getByRole('button', { name: /Sort by Device Key/i });
    fireEvent.click(sortBtn);

    const rows = screen.getAllByRole('row');
    // header + 2 data rows; first data row should be dev-aaa (ascending)
    expect(within(rows[1]!).getByText('dev-aaa')).toBeInTheDocument();
    expect(within(rows[2]!).getByText('dev-zzz')).toBeInTheDocument();
  });

  it('reverses sort order on second click (descending)', () => {
    renderViewer();
    clickRunQuery();

    const sortBtn = screen.getByRole('button', { name: /Sort by Device Key/i });
    fireEvent.click(sortBtn); // asc
    fireEvent.click(sortBtn); // desc

    const rows = screen.getAllByRole('row');
    expect(within(rows[1]!).getByText('dev-zzz')).toBeInTheDocument();
    expect(within(rows[2]!).getByText('dev-aaa')).toBeInTheDocument();
  });
});

describe('TsdbViewer — global search filter', () => {
  const MULTI_ROWS = [
    { deviceKey: 'sensor-alpha', value: 1, ts: '2026-06-04T00:00:00.000Z' },
    { deviceKey: 'sensor-beta',  value: 2, ts: '2026-06-04T00:01:00.000Z' },
    { deviceKey: 'sensor-gamma', value: 3, ts: '2026-06-04T00:02:00.000Z' },
  ];

  beforeEach(() => {
    mockRangeResult = { available: true, rows: MULTI_ROWS };
  });

  it('narrows displayed rows when a search term is entered', () => {
    renderViewer();
    clickRunQuery();

    const search = screen.getByRole('textbox', { name: /Global search/i });
    fireEvent.change(search, { target: { value: 'alpha' } });

    // Only 1 data row should remain (+ 1 header = 2 total)
    expect(screen.getAllByRole('row')).toHaveLength(2);
  });

  it('updates the row count badge to reflect filtered results', () => {
    renderViewer();
    clickRunQuery();

    const search = screen.getByRole('textbox', { name: /Global search/i });
    fireEvent.change(search, { target: { value: 'beta' } });

    // Badge shows "1 of 3 rows"
    expect(screen.getByText(/1 of 3 rows/i)).toBeInTheDocument();
  });

  it('shows all rows when search is cleared', () => {
    renderViewer();
    clickRunQuery();

    const search = screen.getByRole('textbox', { name: /Global search/i });
    fireEvent.change(search, { target: { value: 'alpha' } });
    fireEvent.change(search, { target: { value: '' } });

    expect(screen.getAllByRole('row')).toHaveLength(4); // 1 header + 3 data
  });
});

describe('TsdbViewer — pagination controls', () => {
  beforeEach(() => {
    mockRangeResult = { available: true, rows: SAMPLE_ROWS };
  });

  it('renders Prev and Next page buttons', () => {
    renderViewer();
    clickRunQuery();
    expect(screen.getByRole('button', { name: /Previous page/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Next page/i })).toBeInTheDocument();
  });

  it('renders the page size selector', () => {
    renderViewer();
    clickRunQuery();
    expect(screen.getByRole('combobox', { name: /Page size/i })).toBeInTheDocument();
  });

  it('shows a "Showing X–Y of N rows" indicator', () => {
    renderViewer();
    clickRunQuery();
    expect(screen.getByText(/Showing 1/i)).toBeInTheDocument();
  });
});

describe('TsdbViewer — chart collapse toggle', () => {
  beforeEach(() => {
    mockRangeResult = { available: true, rows: SAMPLE_ROWS };
  });

  it('shows the chart by default', () => {
    renderViewer();
    clickRunQuery();
    expect(screen.getByTestId('echarts-mock')).toBeInTheDocument();
  });

  it('hides the chart after clicking "Hide chart"', () => {
    renderViewer();
    clickRunQuery();

    fireEvent.click(screen.getByRole('button', { name: /Hide chart/i }));
    expect(screen.queryByTestId('echarts-mock')).not.toBeInTheDocument();
  });

  it('shows the chart again after toggling back', () => {
    renderViewer();
    clickRunQuery();

    fireEvent.click(screen.getByRole('button', { name: /Hide chart/i }));
    fireEvent.click(screen.getByRole('button', { name: /Show chart/i }));
    expect(screen.getByTestId('echarts-mock')).toBeInTheDocument();
  });
});

describe('TsdbViewer — CSV export', () => {
  beforeEach(() => {
    mockRangeResult = { available: true, rows: SAMPLE_ROWS };
  });

  it('renders the Export CSV button', () => {
    renderViewer();
    clickRunQuery();
    expect(screen.getByRole('button', { name: /Export CSV/i })).toBeInTheDocument();
  });
});

// ─── NEW: Catalog sidebar tests ───────────────────────────────────────────────

describe('TsdbViewer — catalog tree', () => {
  it('renders a device node in the catalog tree after Run Query', () => {
    mockRangeResult = { available: true, rows: SAMPLE_ROWS };
    renderViewer();
    clickRunQuery();

    // Device 'dev-abc' appears as a tree node (via aria-label on its expand button)
    expect(
      screen.getByRole('button', { name: /Expand device dev-abc|Collapse device dev-abc/i }),
    ).toBeInTheDocument();
  });

  it('renders sensor leaves in the catalog tree (implicit device-level leaf as "(value)")', () => {
    mockRangeResult = { available: true, rows: SAMPLE_ROWS };
    renderViewer();
    clickRunQuery();

    // Expand device (click the expand caret) then look for the leaf label
    const expandBtn = screen.queryByRole('button', { name: /Expand device dev-abc/i });
    if (expandBtn) fireEvent.click(expandBtn);

    // The implicit leaf for a device-level series (no sensorId) is labeled "(value)"
    expect(screen.getByText('(value)')).toBeInTheDocument();
  });

  it('unchecking a device removes its rows from the table', () => {
    const MULTI_ROWS = [
      { deviceKey: 'dev-one', value: 1, ts: '2026-06-04T00:00:00.000Z' },
      { deviceKey: 'dev-one', value: 2, ts: '2026-06-04T00:01:00.000Z' },
      { deviceKey: 'dev-two', value: 3, ts: '2026-06-04T00:02:00.000Z' },
    ];
    mockRangeResult = { available: true, rows: MULTI_ROWS };
    renderViewer();
    clickRunQuery();

    // Initially all 3 data rows are visible
    expect(screen.getAllByRole('row')).toHaveLength(4); // 1 header + 3 data

    // Uncheck dev-one via its device-level checkbox in the sidebar
    const devOneCheckbox = screen.getByRole('checkbox', { name: /Toggle device dev-one/i });
    fireEvent.click(devOneCheckbox);

    // Only dev-two row remains
    expect(screen.getAllByRole('row')).toHaveLength(2); // 1 header + 1 data
  });

  it('shows the "select a device" empty state after clicking Clear', () => {
    mockRangeResult = { available: true, rows: SAMPLE_ROWS };
    renderViewer();
    clickRunQuery();

    // Verify data is showing first
    expect(screen.getByTestId('state-data')).toBeInTheDocument();

    // Click the sidebar Clear button
    fireEvent.click(screen.getByRole('button', { name: /^Clear$/i }));

    // Now state-data should be gone and the empty-selection message should appear
    expect(screen.queryByTestId('state-data')).not.toBeInTheDocument();
    expect(screen.getByTestId('state-no-selection')).toBeInTheDocument();
    expect(
      screen.getByText(/Select a device or sensor from the catalog to view data/i),
    ).toBeInTheDocument();
  });
});

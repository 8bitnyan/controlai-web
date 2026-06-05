import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { TelemetryMessage } from '@controlai-web/shared-types';

// ─── Mocks ────────────────────────────────────────────────────────────────────

vi.mock('echarts-for-react', () => ({
  default: () => <div data-testid="echarts" />,
}));

vi.mock('@/lib/trpc/client', () => ({
  trpc: {
    telemetry: {
      range: {
        useQuery: vi.fn(() => ({ data: undefined })),
      },
    },
  },
}));

import { MsgRateChart } from '../msg-rate-chart';

// ─── Helpers ──────────────────────────────────────────────────────────────────

function makeMessage(ageMs: number): TelemetryMessage {
  return {
    nodeId: 'node-1',
    siteId: 'site-1',
    timestamp: new Date(Date.now() - ageMs).toISOString(),
    msgPerSec: 5,
  };
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe('MsgRateChart — freshness dot', () => {
  it('renders the freshness dot', () => {
    render(<MsgRateChart orgId="org-1" siteId="site-1" />);
    expect(screen.getByTestId('freshness-dot')).toBeInTheDocument();
  });

  it('shows green dot when latestMessage is within 30s', () => {
    render(
      <MsgRateChart
        orgId="org-1"
        siteId="site-1"
        latestMessage={makeMessage(5_000)}
      />,
    );
    const dot = screen.getByTestId('freshness-dot');
    expect(dot).toHaveClass('bg-green-500');
    expect(dot).not.toHaveClass('bg-gray-400');
  });

  it('shows gray dot when latestMessage is older than 30s', () => {
    render(
      <MsgRateChart
        orgId="org-1"
        siteId="site-1"
        latestMessage={makeMessage(35_000)}
      />,
    );
    const dot = screen.getByTestId('freshness-dot');
    expect(dot).toHaveClass('bg-gray-400');
    expect(dot).not.toHaveClass('bg-green-500');
  });

  it('shows gray dot when no latestMessage is provided', () => {
    render(<MsgRateChart orgId="org-1" siteId="site-1" />);
    const dot = screen.getByTestId('freshness-dot');
    expect(dot).toHaveClass('bg-gray-400');
  });

  it('has descriptive title for live stream', () => {
    render(
      <MsgRateChart
        orgId="org-1"
        siteId="site-1"
        latestMessage={makeMessage(1_000)}
      />,
    );
    expect(screen.getByTestId('freshness-dot')).toHaveAttribute('title', 'Stream live');
  });

  it('has descriptive title for stale stream', () => {
    render(<MsgRateChart orgId="org-1" siteId="site-1" />);
    expect(screen.getByTestId('freshness-dot')).toHaveAttribute('title', 'Stream stale');
  });
});

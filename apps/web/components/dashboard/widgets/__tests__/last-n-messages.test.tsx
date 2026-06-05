import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';

// ─── Mocks ────────────────────────────────────────────────────────────────────

vi.mock('@/lib/trpc/client', () => ({
  trpc: {
    telemetry: {
      recent: {
        useQuery: vi.fn(),
      },
    },
  },
}));

import { trpc } from '@/lib/trpc/client';
import { LastNMessages } from '../last-n-messages';

const mockUseQuery = vi.mocked(trpc.telemetry.recent.useQuery);

// ─── Helpers ──────────────────────────────────────────────────────────────────

function makeMessages(count: number, latestAgeMs: number) {
  return Array.from({ length: count }, (_, i) => ({
    id: `msg-${i}`,
    // newest first (matches router behaviour); first entry is the freshest
    timestamp: new Date(Date.now() - latestAgeMs - i * 5_000).toISOString(),
    topic: `topic/${i}`,
    payload: { value: i },
  }));
}

// ─── Tests ────────────────────────────────────────────────────────────────────

beforeEach(() => {
  mockUseQuery.mockReturnValue({
    data: undefined,
    isLoading: false,
    refetch: vi.fn(),
  } as unknown as ReturnType<typeof mockUseQuery>);
});

describe('LastNMessages — loading state', () => {
  it('renders loading indicator', () => {
    mockUseQuery.mockReturnValue({
      data: undefined,
      isLoading: true,
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof mockUseQuery>);
    render(<LastNMessages orgId="org-1" siteId="site-1" />);
    expect(screen.getByText('Loading…')).toBeInTheDocument();
  });
});

describe('LastNMessages — empty state', () => {
  it('renders no-messages placeholder when messages array is empty', () => {
    mockUseQuery.mockReturnValue({
      data: { messages: [] },
      isLoading: false,
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof mockUseQuery>);
    render(<LastNMessages orgId="org-1" siteId="site-1" />);
    expect(screen.getByText('No messages yet')).toBeInTheDocument();
  });
});

describe('LastNMessages — freshness dot', () => {
  it('shows green dot when most recent message is within 30s', () => {
    mockUseQuery.mockReturnValue({
      data: { messages: makeMessages(3, 5_000) },
      isLoading: false,
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof mockUseQuery>);
    render(<LastNMessages orgId="org-1" siteId="site-1" />);
    const dot = screen.getByTestId('freshness-dot');
    expect(dot).toHaveClass('bg-green-500');
    expect(dot).not.toHaveClass('bg-gray-400');
  });

  it('shows gray dot when most recent message is older than 30s', () => {
    mockUseQuery.mockReturnValue({
      data: { messages: makeMessages(3, 35_000) },
      isLoading: false,
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof mockUseQuery>);
    render(<LastNMessages orgId="org-1" siteId="site-1" />);
    const dot = screen.getByTestId('freshness-dot');
    expect(dot).toHaveClass('bg-gray-400');
    expect(dot).not.toHaveClass('bg-green-500');
  });

  it('freshness dot title reflects live stream', () => {
    mockUseQuery.mockReturnValue({
      data: { messages: makeMessages(1, 1_000) },
      isLoading: false,
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof mockUseQuery>);
    render(<LastNMessages orgId="org-1" siteId="site-1" />);
    expect(screen.getByTestId('freshness-dot')).toHaveAttribute('title', 'Stream live');
  });

  it('freshness dot title reflects stale stream', () => {
    mockUseQuery.mockReturnValue({
      data: { messages: makeMessages(1, 60_000) },
      isLoading: false,
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof mockUseQuery>);
    render(<LastNMessages orgId="org-1" siteId="site-1" />);
    expect(screen.getByTestId('freshness-dot')).toHaveAttribute('title', 'Stream stale');
  });
});

describe('LastNMessages — message table', () => {
  it('renders a row for each message', () => {
    mockUseQuery.mockReturnValue({
      data: { messages: makeMessages(5, 1_000) },
      isLoading: false,
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof mockUseQuery>);
    render(<LastNMessages orgId="org-1" siteId="site-1" />);
    const rows = screen.getAllByRole('row');
    // thead row + 5 tbody rows
    expect(rows).toHaveLength(6);
  });
});

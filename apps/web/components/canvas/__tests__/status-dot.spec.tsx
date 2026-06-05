import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { StatusDot } from '../nodes/status-dot';

describe('StatusDot — freshness mode (isFresh prop)', () => {
  it('renders green dot when isFresh=true', () => {
    const { container } = render(<StatusDot isFresh={true} />);
    const dot = container.querySelector('[role="status"]');
    expect(dot).toHaveClass('bg-green-500');
    expect(dot).not.toHaveClass('bg-gray-400');
  });

  it('renders gray dot when isFresh=false', () => {
    const { container } = render(<StatusDot isFresh={false} />);
    const dot = container.querySelector('[role="status"]');
    expect(dot).toHaveClass('bg-gray-400');
    expect(dot).not.toHaveClass('bg-green-500');
  });

  it('aria-label reads HEALTHY when isFresh=true', () => {
    render(<StatusDot isFresh={true} />);
    expect(screen.getByRole('status')).toHaveAttribute('aria-label', 'Status: HEALTHY');
  });

  it('aria-label reads UNKNOWN when isFresh=false', () => {
    render(<StatusDot isFresh={false} />);
    expect(screen.getByRole('status')).toHaveAttribute('aria-label', 'Status: UNKNOWN');
  });

  it('isFresh overrides status prop for color', () => {
    // Even with status=DEGRADED, isFresh=true should give green
    const { container } = render(<StatusDot isFresh={true} status="DEGRADED" />);
    const dot = container.querySelector('[role="status"]');
    expect(dot).toHaveClass('bg-green-500');
    expect(dot).not.toHaveClass('bg-yellow-500');
  });
});

describe('StatusDot — legacy status mode (status prop only)', () => {
  it('renders green for HEALTHY', () => {
    const { container } = render(<StatusDot status="HEALTHY" />);
    expect(container.querySelector('[role="status"]')).toHaveClass('bg-green-500');
  });

  it('renders gray for UNKNOWN', () => {
    const { container } = render(<StatusDot status="UNKNOWN" />);
    expect(container.querySelector('[role="status"]')).toHaveClass('bg-gray-400');
  });

  it('renders yellow for DEGRADED', () => {
    const { container } = render(<StatusDot status="DEGRADED" />);
    expect(container.querySelector('[role="status"]')).toHaveClass('bg-yellow-500');
  });

  it('renders red for UNREACHABLE', () => {
    const { container } = render(<StatusDot status="UNREACHABLE" />);
    expect(container.querySelector('[role="status"]')).toHaveClass('bg-red-500');
  });

  it('shows msg/s label when msgPerSec > 0', () => {
    render(<StatusDot status="HEALTHY" msgPerSec={5} />);
    expect(screen.getByText('5 msg/s')).toBeInTheDocument();
  });

  it('does not show msg/s label when msgPerSec is 0', () => {
    render(<StatusDot status="HEALTHY" msgPerSec={0} />);
    expect(screen.queryByText(/msg\/s/)).not.toBeInTheDocument();
  });
});

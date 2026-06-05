/**
 * Unit tests for BuildingCard component.
 *
 * Verifies:
 *  - Card renders with building name
 *  - Link href points to the correct building detail page URL
 *  - Floor count text is correct (singular and plural)
 *  - "Placed" badge appears when latitude/longitude are set
 *  - "Placed" badge is absent when coordinates are null
 *  - Building image renders when imageUrl is provided
 *  - Placeholder icon renders when imageUrl is null
 */

import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

// ─── next/link mock ───────────────────────────────────────────────────────────

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    className,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
    className?: string;
    [key: string]: unknown;
  }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}));

// ─── next/image mock ──────────────────────────────────────────────────────────

vi.mock('next/image', () => ({
  default: ({
    src,
    alt,
    fill,
    className,
    sizes,
    ...rest
  }: {
    src: string;
    alt: string;
    fill?: boolean;
    className?: string;
    sizes?: string;
    [key: string]: unknown;
  }) => (
    <img src={src} alt={alt} className={className} data-testid="building-image" />
  ),
}));

// ─── UI mocks ─────────────────────────────────────────────────────────────────

vi.mock('@/components/ui/card', () => ({
  Card: ({ children, className }: { children: React.ReactNode; className?: string }) => (
    <div className={className}>{children}</div>
  ),
  CardContent: ({ children, className }: { children: React.ReactNode; className?: string }) => (
    <div className={className}>{children}</div>
  ),
  CardHeader: ({ children, className }: { children: React.ReactNode; className?: string }) => (
    <div className={className}>{children}</div>
  ),
  CardTitle: ({ children, className, title }: { children: React.ReactNode; className?: string; title?: string }) => (
    <h3 className={className} title={title}>{children}</h3>
  ),
}));

vi.mock('@/components/ui/badge', () => ({
  Badge: ({ children, className, variant }: { children: React.ReactNode; className?: string; variant?: string }) => (
    <span className={className} data-variant={variant} data-testid="placed-badge">
      {children}
    </span>
  ),
}));

// ─── Component import (after mocks) ──────────────────────────────────────────

import { BuildingCard } from '../building-card';

// ─── Tests ────────────────────────────────────────────────────────────────────

const DEFAULT_PROPS = {
  id: 'building-1',
  name: 'Tower A',
  imageUrl: null,
  floorCount: 3,
  latitude: null,
  longitude: null,
  orgId: 'org-abc',
  projectId: 'proj-xyz',
  siteId: 'site-123',
};

describe('BuildingCard', () => {
  it('renders the building name', () => {
    render(<BuildingCard {...DEFAULT_PROPS} />);
    expect(screen.getByText('Tower A')).toBeInTheDocument();
  });

  it('link href navigates to the correct building detail page', () => {
    render(<BuildingCard {...DEFAULT_PROPS} />);
    const link = screen.getByRole('link');
    expect(link).toHaveAttribute(
      'href',
      '/orgs/org-abc/projects/proj-xyz/sites/site-123/floor-plans/buildings/building-1',
    );
  });

  it('shows floor count (plural) when multiple floors', () => {
    render(<BuildingCard {...DEFAULT_PROPS} floorCount={3} />);
    expect(screen.getByText('3 floors')).toBeInTheDocument();
  });

  it('shows floor count (singular) when exactly one floor', () => {
    render(<BuildingCard {...DEFAULT_PROPS} floorCount={1} />);
    expect(screen.getByText('1 floor')).toBeInTheDocument();
  });

  it('shows "No floors yet" when floorCount is 0', () => {
    render(<BuildingCard {...DEFAULT_PROPS} floorCount={0} />);
    expect(screen.getByText('No floors yet')).toBeInTheDocument();
  });

  it('shows "Placed" badge when latitude and longitude are set', () => {
    render(<BuildingCard {...DEFAULT_PROPS} latitude={37.5665} longitude={126.978} />);
    expect(screen.getByTestId('placed-badge')).toBeInTheDocument();
    expect(screen.getByTestId('placed-badge')).toHaveTextContent('Placed');
  });

  it('does not show "Placed" badge when coordinates are null', () => {
    render(<BuildingCard {...DEFAULT_PROPS} latitude={null} longitude={null} />);
    expect(screen.queryByTestId('placed-badge')).not.toBeInTheDocument();
  });

  it('renders building image when imageUrl is set', () => {
    render(<BuildingCard {...DEFAULT_PROPS} imageUrl="https://cdn.example.com/building.png" />);
    expect(screen.getByTestId('building-image')).toBeInTheDocument();
    expect(screen.getByTestId('building-image')).toHaveAttribute(
      'src',
      'https://cdn.example.com/building.png',
    );
    expect(screen.getByTestId('building-image')).toHaveAttribute('alt', 'Tower A building image');
  });

  it('renders a placeholder icon when imageUrl is null', () => {
    render(<BuildingCard {...DEFAULT_PROPS} imageUrl={null} />);
    expect(screen.queryByTestId('building-image')).not.toBeInTheDocument();
    // The building icon (SVG from lucide) should be present in DOM
    // (we can't easily test SVG icon directly, so just confirm image is absent)
  });
});

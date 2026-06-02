import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('next/link', () => ({
  default: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));

vi.mock('next/image', () => ({
  default: ({ src, alt }: { src: string; alt: string }) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={alt} />
  ),
}));

vi.mock('lucide-react', () => ({
  MapIcon: () => <svg data-testid="map-icon" />,
}));

vi.mock('@/components/ui/badge', () => ({
  Badge: ({ children }: { children: React.ReactNode }) => <span>{children}</span>,
}));

vi.mock('@/components/ui/card', () => ({
  Card: ({ children, className }: { children: React.ReactNode; className?: string }) => (
    <div className={className}>{children}</div>
  ),
  CardHeader: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  CardTitle: ({ children }: { children: React.ReactNode }) => <h3>{children}</h3>,
  CardContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

import { FloorPlanThumbnail } from '../floor-plan-thumbnail';

const BASE_PROPS = {
  id: 'fp-1',
  name: 'Ground Floor',
  kind: 'PLAN' as const,
  imageUrl: 'https://example.com/fp.png',
  updatedAt: new Date(Date.now() - 60 * 1000), // 1 minute ago
  placementCount: 3,
  orgId: 'org-1',
  projectId: 'proj-1',
  siteId: 'site-1',
};

describe('FloorPlanThumbnail', () => {
  it('renders the floor plan name', () => {
    render(<FloorPlanThumbnail {...BASE_PROPS} />);
    expect(screen.getByText('Ground Floor')).toBeInTheDocument();
  });

  it('renders the kind badge', () => {
    render(<FloorPlanThumbnail {...BASE_PROPS} />);
    expect(screen.getByText('Plan')).toBeInTheDocument();
  });

  it('renders the placement count', () => {
    render(<FloorPlanThumbnail {...BASE_PROPS} />);
    expect(screen.getByText('3 devices')).toBeInTheDocument();
  });

  it('renders singular device label when placementCount is 1', () => {
    render(<FloorPlanThumbnail {...BASE_PROPS} placementCount={1} />);
    expect(screen.getByText('1 device')).toBeInTheDocument();
  });

  it('renders a formatted relative date', () => {
    render(<FloorPlanThumbnail {...BASE_PROPS} />);
    // updatedAt is 1 min ago → Intl.RelativeTimeFormat produces "1 minute ago"
    expect(screen.getByText(/minute ago/i)).toBeInTheDocument();
  });

  it('links to the correct editor href', () => {
    render(<FloorPlanThumbnail {...BASE_PROPS} />);
    const link = screen.getByRole('link');
    expect(link).toHaveAttribute(
      'href',
      '/orgs/org-1/projects/proj-1/sites/site-1/floor-plans/fp-1',
    );
  });

  it('renders the thumbnail image when imageUrl is provided', () => {
    render(<FloorPlanThumbnail {...BASE_PROPS} />);
    expect(screen.getByRole('img', { name: 'Ground Floor' })).toHaveAttribute(
      'src',
      'https://example.com/fp.png',
    );
  });

  it('renders a placeholder icon when imageUrl is null', () => {
    render(<FloorPlanThumbnail {...BASE_PROPS} imageUrl={null} />);
    expect(screen.getByTestId('map-icon')).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: 'Ground Floor' })).not.toBeInTheDocument();
  });

  it('renders kind labels for all variants', () => {
    const cases = [
      { kind: 'PLAN', label: 'Plan' },
      { kind: 'SECTION', label: 'Section' },
      { kind: 'ELEVATION', label: 'Elevation' },
      { kind: 'OTHER', label: 'Other' },
    ] as const;
    cases.forEach(({ kind, label }) => {
      const { unmount } = render(<FloorPlanThumbnail {...BASE_PROPS} kind={kind} />);
      expect(screen.getByText(label)).toBeInTheDocument();
      unmount();
    });
  });
});

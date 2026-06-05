/**
 * Unit tests for ProjectMapView component.
 *
 * Verifies:
 *  - Sites with coordinates appear as markers
 *  - Sites without coordinates appear in unplaced panel
 *  - Marker click navigates to site's floor-plans route
 *  - Empty state renders when no sites are placed
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import React from 'react';

// ─── Mock next/navigation ──────────────────────────────────────────────────────

const mockPush = vi.fn();
const mockRefresh = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush, refresh: mockRefresh }),
}));

// ─── trpc mock ────────────────────────────────────────────────────────────────

const mockSiteUpdateMutate = vi.fn();
const mockSiteListInvalidate = vi.fn().mockResolvedValue(undefined);

vi.mock('@/lib/trpc/client', () => ({
  trpc: {
    site: {
      update: {
        useMutation: ({ onSuccess }: { onSuccess?: () => void } = {}) => ({
          mutate: mockSiteUpdateMutate,
          isPending: false,
        }),
      },
    },
    useUtils: () => ({
      site: {
        list: {
          invalidate: mockSiteListInvalidate,
        },
      },
    }),
  },
}));

// ─── Mock NaverMapsProvider + NaverMap ─────────────────────────────────────────

vi.mock('@/components/providers/navermaps-provider', () => ({
  useNaverMaps: () => ({ status: 'ready' }),
}));

// Mock NaverMap to render markers as accessible list items
vi.mock('@/components/maps/naver-map', () => ({
  NaverMap: ({
    markers,
    className,
  }: {
    markers?: Array<{
      id: string;
      title?: string;
      onClick?: () => void;
      draggable?: boolean;
      onDragEnd?: (lat: number, lng: number) => void;
    }>;
    className?: string;
  }) => (
    <div data-testid="naver-map" className={className}>
      {markers?.map((m) => (
        <button
          key={m.id}
          data-testid={`marker-${m.id}`}
          data-draggable={String(m.draggable)}
          onClick={m.onClick}
          onMouseUp={() => m.onDragEnd?.(10, 20)}
        >
          {m.title}
        </button>
      ))}
    </div>
  ),
}));

// ─── Component under test ──────────────────────────────────────────────────────

import { ProjectMapView, type ProjectSite } from '../project-map-view';

// ─── Test data ────────────────────────────────────────────────────────────────

const placedSite: ProjectSite = {
  id: 'site-1',
  name: 'Seoul HQ',
  latitude: 37.5665,
  longitude: 126.978,
  address: '서울특별시 중구',
  deviceCount: 5,
  onlineCount: 3,
};

const unplacedSite: ProjectSite = {
  id: 'site-2',
  name: 'Busan Branch',
  latitude: null,
  longitude: null,
  deviceCount: 2,
  onlineCount: 0,
};

describe('ProjectMapView', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders the map with a marker for each placed site', () => {
    render(
      <ProjectMapView
        orgId="org-1"
        projectId="proj-1"
        sites={[placedSite]}
      />,
    );

    expect(screen.getByTestId('naver-map')).toBeInTheDocument();
    expect(screen.getByTestId('marker-site-1')).toBeInTheDocument();
  });

  it('shows placed site name in the side panel', () => {
    render(
      <ProjectMapView
        orgId="org-1"
        projectId="proj-1"
        sites={[placedSite, unplacedSite]}
      />,
    );

    expect(screen.getAllByText('Seoul HQ').length).toBeGreaterThan(0);
  });

  it('lists unplaced sites in the unplaced panel', () => {
    render(
      <ProjectMapView
        orgId="org-1"
        projectId="proj-1"
        sites={[placedSite, unplacedSite]}
      />,
    );

    // "Unplaced" heading
    expect(screen.getByText('Unplaced')).toBeInTheDocument();
    // Unplaced site name
    expect(screen.getByText('Busan Branch')).toBeInTheDocument();
  });

  it('navigates to site floor plans on marker click', () => {
    render(
      <ProjectMapView
        orgId="org-1"
        projectId="proj-1"
        sites={[placedSite]}
      />,
    );

    fireEvent.click(screen.getByTestId('marker-site-1'));

    expect(mockPush).toHaveBeenCalledWith(
      '/orgs/org-1/projects/proj-1/sites/site-1/floor-plans',
    );
  });

  it('shows empty state when no sites have coordinates', () => {
    render(
      <ProjectMapView
        orgId="org-1"
        projectId="proj-1"
        sites={[unplacedSite]}
      />,
    );

    expect(screen.queryByTestId('naver-map')).not.toBeInTheDocument();
    expect(screen.getByText(/No sites placed on the map/i)).toBeInTheDocument();
  });

  it('shows 0 placed / N unplaced counts correctly', () => {
    render(
      <ProjectMapView
        orgId="org-1"
        projectId="proj-1"
        sites={[unplacedSite]}
      />,
    );

    expect(screen.getByText(/0 placed/)).toBeInTheDocument();
    expect(screen.getByText(/1 unplaced/)).toBeInTheDocument();
  });

  it('side panel links navigate to floor plans', () => {
    render(
      <ProjectMapView
        orgId="org-1"
        projectId="proj-1"
        sites={[placedSite, unplacedSite]}
      />,
    );

    const links = screen.getAllByRole('link');
    const siteLinks = links.filter((l) =>
      l.getAttribute('href')?.includes('/floor-plans'),
    );
    // Both sites should have floor-plan links
    expect(siteLinks.length).toBeGreaterThanOrEqual(2);
  });

  it('placed site markers are draggable', () => {
    render(
      <ProjectMapView
        orgId="org-1"
        projectId="proj-1"
        sites={[placedSite]}
      />,
    );

    expect(screen.getByTestId('marker-site-1')).toHaveAttribute('data-draggable', 'true');
  });

  it('calls site.update.mutate with correct args when a marker is dragged', () => {
    render(
      <ProjectMapView
        orgId="org-1"
        projectId="proj-1"
        sites={[placedSite]}
      />,
    );

    // Simulate drag-end via the onMouseUp handler wired in the mock
    fireEvent.mouseUp(screen.getByTestId('marker-site-1'));

    expect(mockSiteUpdateMutate).toHaveBeenCalledWith({
      orgId: 'org-1',
      siteGroupId: 'site-1',
      latitude: 10,
      longitude: 20,
    });
  });
});

/**
 * Unit tests for FloorPlanGeoMap component.
 *
 * Verifies:
 *  - When siteCoordinate is null: shows "Set the site location first" hint, no map rendered
 *  - When siteCoordinate set but no floor plans placed: map renders without markers
 *  - Placed floor plans appear as markers with correct title/id
 *  - Unplaced floor plans (null coords) are excluded from markers
 *  - Focused floor plan centers the map on that pin
 */

import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

// ─── next/navigation mock ─────────────────────────────────────────────────────

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

// ─── trpc mock ────────────────────────────────────────────────────────────────

const mockSetLocationMutate = vi.fn();
const mockBuildingSetLocationMutate = vi.fn();
const mockInvalidate = vi.fn().mockResolvedValue(undefined);

vi.mock('@/lib/trpc/client', () => ({
  trpc: {
    floorPlan: {
      setLocation: {
        useMutation: ({ onSuccess }: { onSuccess?: () => void } = {}) => ({
          mutate: mockSetLocationMutate,
          isPending: false,
          variables: undefined,
        }),
      },
    },
    building: {
      setLocation: {
        useMutation: ({ onSuccess }: { onSuccess?: () => void } = {}) => ({
          mutate: mockBuildingSetLocationMutate,
          isPending: false,
          variables: undefined,
        }),
      },
    },
    useUtils: () => ({
      floorPlan: {
        list: {
          invalidate: mockInvalidate,
        },
      },
      building: {
        list: {
          invalidate: mockInvalidate,
        },
      },
    }),
  },
}));

// ─── NaverMap mock (same pattern as project-map-view.test.tsx) ────────────────

vi.mock('@/components/maps/naver-map', () => ({
  NaverMap: ({
    markers,
    center,
    zoom,
    className,
  }: {
    markers?: Array<{ id: string; title?: string; lat: number; lng: number; draggable?: boolean; onDragEnd?: (lat: number, lng: number) => void }>;
    center?: { lat: number; lng: number };
    zoom?: number;
    className?: string;
  }) => (
    <div
      data-testid="naver-map"
      data-center-lat={center?.lat}
      data-center-lng={center?.lng}
      data-zoom={zoom}
      className={className}
    >
      {markers?.map((m) => (
        <div
          key={m.id}
          data-testid={`marker-${m.id}`}
          data-title={m.title}
          data-draggable={String(m.draggable)}
        />
      ))}
    </div>
  ),
}));

// ─── UI component mocks ───────────────────────────────────────────────────────

vi.mock('@/components/ui/button', () => ({
  Button: ({
    children,
    onClick,
    disabled,
    size,
    variant,
    ...rest
  }: {
    children: React.ReactNode;
    onClick?: () => void;
    disabled?: boolean;
    size?: string;
    variant?: string;
    [key: string]: unknown;
  }) => (
    <button onClick={onClick} disabled={disabled}>
      {children}
    </button>
  ),
}));

// ─── cn mock ─────────────────────────────────────────────────────────────────

vi.mock('@/lib/utils', () => ({
  cn: (...classes: (string | undefined | false)[]) => classes.filter(Boolean).join(' '),
}));

// ─── Component import (after mocks) ──────────────────────────────────────────

import { FloorPlanGeoMap } from '../floor-plan-geo-map';
import type { FloorPlanGeoItem, BuildingGeoItem } from '../floor-plan-geo-map';

// ─── Fixtures ─────────────────────────────────────────────────────────────────

const SITE_COORD = { lat: 37.5665, lng: 126.978 };

const placedFp: FloorPlanGeoItem = {
  id: 'fp-1',
  name: 'Ground Floor',
  latitude: 37.5670,
  longitude: 126.979,
};

const anotherPlacedFp: FloorPlanGeoItem = {
  id: 'fp-2',
  name: 'Rooftop',
  latitude: 37.5660,
  longitude: 126.977,
};

const unplacedFp: FloorPlanGeoItem = {
  id: 'fp-3',
  name: 'Basement',
  latitude: null,
  longitude: null,
};

// ─── Tests ────────────────────────────────────────────────────────────────────

describe('FloorPlanGeoMap', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows "Set the site location first" hint when siteCoordinate is null', () => {
    render(
      <FloorPlanGeoMap
        orgId="org-1"
        siteId="site-1"
        siteCoordinate={null}
        floorPlans={[placedFp, unplacedFp]}
        focusedFloorPlanId={null}
      />,
    );

    expect(screen.queryByTestId('naver-map')).not.toBeInTheDocument();
    expect(screen.getByText(/Set the site location first/i)).toBeInTheDocument();
  });

  it('renders NaverMap when siteCoordinate is provided', () => {
    render(
      <FloorPlanGeoMap
        orgId="org-1"
        siteId="site-1"
        siteCoordinate={SITE_COORD}
        floorPlans={[]}
        focusedFloorPlanId={null}
      />,
    );

    expect(screen.getByTestId('naver-map')).toBeInTheDocument();
  });

  it('renders markers only for placed floor plans (with lat/lng)', () => {
    render(
      <FloorPlanGeoMap
        orgId="org-1"
        siteId="site-1"
        siteCoordinate={SITE_COORD}
        floorPlans={[placedFp, unplacedFp]}
        focusedFloorPlanId={null}
      />,
    );

    expect(screen.getByTestId('marker-fp-1')).toBeInTheDocument();
    expect(screen.queryByTestId('marker-fp-3')).not.toBeInTheDocument();
  });

  it('renders multiple placed floor plan markers', () => {
    render(
      <FloorPlanGeoMap
        orgId="org-1"
        siteId="site-1"
        siteCoordinate={SITE_COORD}
        floorPlans={[placedFp, anotherPlacedFp, unplacedFp]}
        focusedFloorPlanId={null}
      />,
    );

    expect(screen.getByTestId('marker-fp-1')).toBeInTheDocument();
    expect(screen.getByTestId('marker-fp-2')).toBeInTheDocument();
    expect(screen.queryByTestId('marker-fp-3')).not.toBeInTheDocument();
  });

  it('markers are draggable', () => {
    render(
      <FloorPlanGeoMap
        orgId="org-1"
        siteId="site-1"
        siteCoordinate={SITE_COORD}
        floorPlans={[placedFp]}
        focusedFloorPlanId={null}
      />,
    );

    expect(screen.getByTestId('marker-fp-1')).toHaveAttribute('data-draggable', 'true');
  });

  it('centers map on focused floor plan when it has coordinates', () => {
    render(
      <FloorPlanGeoMap
        orgId="org-1"
        siteId="site-1"
        siteCoordinate={SITE_COORD}
        floorPlans={[placedFp, anotherPlacedFp]}
        focusedFloorPlanId="fp-2"
      />,
    );

    const map = screen.getByTestId('naver-map');
    expect(map).toHaveAttribute('data-center-lat', String(anotherPlacedFp.latitude));
    expect(map).toHaveAttribute('data-center-lng', String(anotherPlacedFp.longitude));
  });

  it('falls back to site coordinate as map center when focusedFloorPlanId is null', () => {
    render(
      <FloorPlanGeoMap
        orgId="org-1"
        siteId="site-1"
        siteCoordinate={SITE_COORD}
        floorPlans={[placedFp]}
        focusedFloorPlanId={null}
      />,
    );

    const map = screen.getByTestId('naver-map');
    expect(map).toHaveAttribute('data-center-lat', String(SITE_COORD.lat));
    expect(map).toHaveAttribute('data-center-lng', String(SITE_COORD.lng));
  });

  it('renders with no floor plans (empty markers list)', () => {
    render(
      <FloorPlanGeoMap
        orgId="org-1"
        siteId="site-1"
        siteCoordinate={SITE_COORD}
        floorPlans={[]}
        focusedFloorPlanId={null}
      />,
    );

    expect(screen.getByTestId('naver-map')).toBeInTheDocument();
    expect(screen.queryAllByTestId(/^marker-/)).toHaveLength(0);
  });

  it('shows "Set site location" button when siteCoordinate is null and onSetSiteLocation provided', () => {
    const onSetSiteLocation = vi.fn();
    render(
      <FloorPlanGeoMap
        orgId="org-1"
        siteId="site-1"
        siteCoordinate={null}
        floorPlans={[unplacedFp]}
        focusedFloorPlanId={null}
        onSetSiteLocation={onSetSiteLocation}
      />,
    );

    // Hint text still present
    expect(screen.getByText(/Set the site location first/i)).toBeInTheDocument();
    // Button is rendered and clickable
    const btn = screen.getByRole('button', { name: /Set site location/i });
    expect(btn).toBeInTheDocument();
    fireEvent.click(btn);
    expect(onSetSiteLocation).toHaveBeenCalledTimes(1);
  });

  it('does not show "Set site location" button when onSetSiteLocation is not provided', () => {
    render(
      <FloorPlanGeoMap
        orgId="org-1"
        siteId="site-1"
        siteCoordinate={null}
        floorPlans={[unplacedFp]}
        focusedFloorPlanId={null}
      />,
    );

    expect(screen.queryByRole('button', { name: /Set site location/i })).not.toBeInTheDocument();
  });

  // ─── Building pin tests ──────────────────────────────────────────────────────

  it('renders building pins alongside standalone floor-plan pins', () => {
    const placedBuilding: BuildingGeoItem = {
      id: 'b-1',
      name: 'Building A',
      latitude: 37.5672,
      longitude: 126.9780,
    };
    render(
      <FloorPlanGeoMap
        orgId="org-1"
        siteId="site-1"
        siteCoordinate={SITE_COORD}
        floorPlans={[placedFp]}
        buildings={[placedBuilding]}
        focusedFloorPlanId={null}
      />,
    );

    // Both standalone floor plan and building markers should render
    expect(screen.getByTestId('marker-fp-1')).toBeInTheDocument();
    expect(screen.getByTestId('marker-building-b-1')).toBeInTheDocument();
  });

  it('unplaced buildings (null coordinates) are not rendered as markers', () => {
    const unplacedBuilding: BuildingGeoItem = {
      id: 'b-2',
      name: 'Unplaced Building',
      latitude: null,
      longitude: null,
    };
    render(
      <FloorPlanGeoMap
        orgId="org-1"
        siteId="site-1"
        siteCoordinate={SITE_COORD}
        floorPlans={[]}
        buildings={[unplacedBuilding]}
        focusedFloorPlanId={null}
      />,
    );

    expect(screen.queryByTestId('marker-building-b-2')).not.toBeInTheDocument();
  });

  it('building markers are draggable', () => {
    const placedBuilding: BuildingGeoItem = {
      id: 'b-1',
      name: 'Building A',
      latitude: 37.5672,
      longitude: 126.9780,
    };
    render(
      <FloorPlanGeoMap
        orgId="org-1"
        siteId="site-1"
        siteCoordinate={SITE_COORD}
        floorPlans={[]}
        buildings={[placedBuilding]}
        focusedFloorPlanId={null}
      />,
    );

    const buildingMarker = screen.getByTestId('marker-building-b-1');
    expect(buildingMarker).toHaveAttribute('data-draggable', 'true');
  });
});

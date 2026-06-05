/**
 * Unit tests for FloorPlanSidebar component.
 *
 * Verifies:
 *  - Header shows "X placed · Y unplaced" count
 *  - Placed floor plans appear in "Placed" section with coordinates
 *  - Unplaced floor plans appear in "Unplaced" section
 *  - "Place" button is disabled when siteCoordinate is null
 *  - "Place" button is enabled when siteCoordinate is set and calls setLocation
 *  - "Remove" button calls setLocation with null/null
 *  - Empty state shows when no floor plans exist
 *  - Clicking a placed row calls onFocus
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

let mockSetLocationIsPending = false;
let mockSetLocationVariables: { floorPlanId: string } | undefined;

vi.mock('@/lib/trpc/client', () => ({
  trpc: {
    floorPlan: {
      setLocation: {
        useMutation: (_opts?: { onSuccess?: () => void }) => ({
          mutate: mockSetLocationMutate,
          get isPending() {
            return mockSetLocationIsPending;
          },
          get variables() {
            return mockSetLocationVariables;
          },
        }),
      },
    },
    building: {
      setLocation: {
        useMutation: (_opts?: { onSuccess?: () => void }) => ({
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

// ─── UI component mocks ───────────────────────────────────────────────────────

vi.mock('@/components/ui/button', () => ({
  Button: ({
    children,
    onClick,
    disabled,
    'aria-label': ariaLabel,
  }: {
    children: React.ReactNode;
    onClick?: () => void;
    disabled?: boolean;
    'aria-label'?: string;
    [key: string]: unknown;
  }) => (
    <button onClick={onClick} disabled={disabled} aria-label={ariaLabel}>
      {children}
    </button>
  ),
}));

// ─── cn mock ─────────────────────────────────────────────────────────────────

vi.mock('@/lib/utils', () => ({
  cn: (...classes: (string | undefined | false)[]) => classes.filter(Boolean).join(' '),
}));

// ─── Component import (after mocks) ──────────────────────────────────────────

import { FloorPlanSidebar } from '../floor-plan-sidebar';
import type { FloorPlanGeoItem } from '../floor-plan-geo-map';

// ─── Fixtures ─────────────────────────────────────────────────────────────────

const SITE_COORD = { lat: 37.5665, lng: 126.978 };

const placedFp: FloorPlanGeoItem = {
  id: 'fp-1',
  name: 'Ground Floor',
  latitude: 37.5670,
  longitude: 126.979,
};

const unplacedFp: FloorPlanGeoItem = {
  id: 'fp-2',
  name: 'Basement',
  latitude: null,
  longitude: null,
};

// ─── Tests ────────────────────────────────────────────────────────────────────

describe('FloorPlanSidebar', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSetLocationIsPending = false;
    mockSetLocationVariables = undefined;
  });

  it('shows placed/unplaced count in header', () => {
    render(
      <FloorPlanSidebar
        orgId="org-1"
        siteId="site-1"
        siteCoordinate={SITE_COORD}
        floorPlans={[placedFp, unplacedFp]}
        focusedFloorPlanId={null}
        onFocus={vi.fn()}
      />,
    );

    expect(screen.getByText(/1 placed/)).toBeInTheDocument();
    expect(screen.getByText(/1 unplaced/)).toBeInTheDocument();
  });

  it('shows "Placed" section header when placed floor plans exist', () => {
    render(
      <FloorPlanSidebar
        orgId="org-1"
        siteId="site-1"
        siteCoordinate={SITE_COORD}
        floorPlans={[placedFp]}
        focusedFloorPlanId={null}
        onFocus={vi.fn()}
      />,
    );

    expect(screen.getByText('Placed')).toBeInTheDocument();
    expect(screen.getByText('Ground Floor')).toBeInTheDocument();
  });

  it('shows coordinate in placed row', () => {
    render(
      <FloorPlanSidebar
        orgId="org-1"
        siteId="site-1"
        siteCoordinate={SITE_COORD}
        floorPlans={[placedFp]}
        focusedFloorPlanId={null}
        onFocus={vi.fn()}
      />,
    );

    // toFixed(4) formatted coords
    expect(screen.getByText(/37\.5670.*126\.9790/)).toBeInTheDocument();
  });

  it('shows "Unplaced" section header when unplaced floor plans exist', () => {
    render(
      <FloorPlanSidebar
        orgId="org-1"
        siteId="site-1"
        siteCoordinate={SITE_COORD}
        floorPlans={[unplacedFp]}
        focusedFloorPlanId={null}
        onFocus={vi.fn()}
      />,
    );

    expect(screen.getByText('Unplaced')).toBeInTheDocument();
    expect(screen.getByText('Basement')).toBeInTheDocument();
  });

  it('Place button is disabled when siteCoordinate is null', () => {
    render(
      <FloorPlanSidebar
        orgId="org-1"
        siteId="site-1"
        siteCoordinate={null}
        floorPlans={[unplacedFp]}
        focusedFloorPlanId={null}
        onFocus={vi.fn()}
      />,
    );

    const placeBtn = screen.getByRole('button', { name: /Place Basement on map/i });
    expect(placeBtn).toBeDisabled();
  });

  it('Place button is enabled when siteCoordinate is set', () => {
    render(
      <FloorPlanSidebar
        orgId="org-1"
        siteId="site-1"
        siteCoordinate={SITE_COORD}
        floorPlans={[unplacedFp]}
        focusedFloorPlanId={null}
        onFocus={vi.fn()}
      />,
    );

    const placeBtn = screen.getByRole('button', { name: /Place Basement on map/i });
    expect(placeBtn).not.toBeDisabled();
  });

  it('clicking Place calls setLocation.mutate with site coordinates', () => {
    render(
      <FloorPlanSidebar
        orgId="org-1"
        siteId="site-1"
        siteCoordinate={SITE_COORD}
        floorPlans={[unplacedFp]}
        focusedFloorPlanId={null}
        onFocus={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Place Basement on map/i }));

    expect(mockSetLocationMutate).toHaveBeenCalledWith({
      orgId: 'org-1',
      floorPlanId: 'fp-2',
      latitude: SITE_COORD.lat,
      longitude: SITE_COORD.lng,
    });
  });

  it('clicking Remove calls setLocation.mutate with null/null', () => {
    render(
      <FloorPlanSidebar
        orgId="org-1"
        siteId="site-1"
        siteCoordinate={SITE_COORD}
        floorPlans={[placedFp]}
        focusedFloorPlanId={null}
        onFocus={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Remove Ground Floor from map/i }));

    expect(mockSetLocationMutate).toHaveBeenCalledWith({
      orgId: 'org-1',
      floorPlanId: 'fp-1',
      latitude: null,
      longitude: null,
    });
  });

  it('clicking Remove clears focus when focused floor plan is removed', () => {
    const onFocus = vi.fn();
    render(
      <FloorPlanSidebar
        orgId="org-1"
        siteId="site-1"
        siteCoordinate={SITE_COORD}
        floorPlans={[placedFp]}
        focusedFloorPlanId="fp-1"
        onFocus={onFocus}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Remove Ground Floor from map/i }));

    expect(onFocus).toHaveBeenCalledWith(null);
  });

  it('clicking a placed row calls onFocus with that floor plan id', () => {
    const onFocus = vi.fn();
    render(
      <FloorPlanSidebar
        orgId="org-1"
        siteId="site-1"
        siteCoordinate={SITE_COORD}
        floorPlans={[placedFp]}
        focusedFloorPlanId={null}
        onFocus={onFocus}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Focus Ground Floor on map/i }));

    expect(onFocus).toHaveBeenCalledWith('fp-1');
  });

  it('clicking a focused row calls onFocus with null (toggle off)', () => {
    const onFocus = vi.fn();
    render(
      <FloorPlanSidebar
        orgId="org-1"
        siteId="site-1"
        siteCoordinate={SITE_COORD}
        floorPlans={[placedFp]}
        focusedFloorPlanId="fp-1"
        onFocus={onFocus}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Focus Ground Floor on map/i }));

    expect(onFocus).toHaveBeenCalledWith(null);
  });

  it('shows empty state when no floor plans exist', () => {
    render(
      <FloorPlanSidebar
        orgId="org-1"
        siteId="site-1"
        siteCoordinate={SITE_COORD}
        floorPlans={[]}
        focusedFloorPlanId={null}
        onFocus={vi.fn()}
      />,
    );

    expect(screen.getByText(/No plans yet/i)).toBeInTheDocument();
    expect(screen.queryByText('Placed')).not.toBeInTheDocument();
    expect(screen.queryByText('Unplaced')).not.toBeInTheDocument();
  });

  it('shows "Set site location first" hint in unplaced row when no coordinate', () => {
    render(
      <FloorPlanSidebar
        orgId="org-1"
        siteId="site-1"
        siteCoordinate={null}
        floorPlans={[unplacedFp]}
        focusedFloorPlanId={null}
        onFocus={vi.fn()}
      />,
    );

    expect(screen.getByText(/Set site location first/i)).toBeInTheDocument();
  });

  it('shows "No location set" hint when siteCoordinate exists but floor plan unplaced', () => {
    render(
      <FloorPlanSidebar
        orgId="org-1"
        siteId="site-1"
        siteCoordinate={SITE_COORD}
        floorPlans={[unplacedFp]}
        focusedFloorPlanId={null}
        onFocus={vi.fn()}
      />,
    );

    expect(screen.getByText('No location set')).toBeInTheDocument();
  });

  it('shows CTA banner and button when siteCoordinate is null and onSetSiteLocation provided', () => {
    const onSetSiteLocation = vi.fn();
    render(
      <FloorPlanSidebar
        orgId="org-1"
        siteId="site-1"
        siteCoordinate={null}
        floorPlans={[unplacedFp]}
        focusedFloorPlanId={null}
        onFocus={vi.fn()}
        onSetSiteLocation={onSetSiteLocation}
      />,
    );

    expect(
      screen.getByText(/Set this site's location to start placing floor plans on the map/i),
    ).toBeInTheDocument();
    const btn = screen.getByRole('button', { name: /Set site location/i });
    expect(btn).toBeInTheDocument();
    fireEvent.click(btn);
    expect(onSetSiteLocation).toHaveBeenCalledTimes(1);
  });

  it('does not show CTA banner when onSetSiteLocation is not provided', () => {
    render(
      <FloorPlanSidebar
        orgId="org-1"
        siteId="site-1"
        siteCoordinate={null}
        floorPlans={[unplacedFp]}
        focusedFloorPlanId={null}
        onFocus={vi.fn()}
      />,
    );

    expect(
      screen.queryByText(/Set this site's location to start placing floor plans on the map/i),
    ).not.toBeInTheDocument();
  });

  it('does not show CTA banner when siteCoordinate is already set', () => {
    const onSetSiteLocation = vi.fn();
    render(
      <FloorPlanSidebar
        orgId="org-1"
        siteId="site-1"
        siteCoordinate={SITE_COORD}
        floorPlans={[unplacedFp]}
        focusedFloorPlanId={null}
        onFocus={vi.fn()}
        onSetSiteLocation={onSetSiteLocation}
      />,
    );

    expect(
      screen.queryByText(/Set this site's location to start placing floor plans on the map/i),
    ).not.toBeInTheDocument();
  });
});

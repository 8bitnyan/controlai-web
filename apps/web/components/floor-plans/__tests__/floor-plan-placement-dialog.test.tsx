/**
 * Unit tests for FloorPlanPlacementDialog component.
 *
 * Verifies:
 *  (a) when siteCoordinate is null → shows "Set the site location first" + button calling onSetSiteLocation
 *  (b) when siteCoordinate set → renders sidebar with unplaced + placed sections and floor plan names
 *  (c) unplaced rows have draggable=true and dragStart sets dataTransfer with 'application/floor-plan-id'
 *  (d) a Placed row Remove button calls setLocation.mutate with latitude:null, longitude:null
 *  (e) dropEventToLatLng helper converts clientX/Y correctly
 */

import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

// ─── trpc mock ────────────────────────────────────────────────────────────────

const mockSetLocationMutate = vi.fn();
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
    useUtils: () => ({
      floorPlan: {
        list: {
          invalidate: mockInvalidate,
        },
      },
    }),
  },
}));

// ─── NaverMaps provider mock ───────────────────────────────────────────────────

vi.mock('@/components/providers/navermaps-provider', () => ({
  NaverMapsProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useNaverMaps: () => ({ status: 'ready' }),
}));

// ─── window.naver stub ────────────────────────────────────────────────────────

// Minimal naver.maps stubs sufficient for render (no real SDK in jsdom).
const mockMapGetElement = vi.fn(() => ({
  getBoundingClientRect: () => ({ left: 0, top: 0 }),
}));
const mockMapGetProjection = vi.fn(() => ({
  fromOffsetToCoord: vi.fn(({ x, y }: { x: number; y: number }) => ({
    lat: () => 37.5 + y * 0.0001,
    lng: () => 126.9 + x * 0.0001,
  })),
}));

class MockMap {
  getElement = mockMapGetElement;
  getProjection = mockMapGetProjection;
  setCenter = vi.fn();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  addListener = vi.fn(() => 'listener-handle');
}

class MockMarker {
  setMap = vi.fn();
  setPosition = vi.fn();
  setIcon = vi.fn();
}

class MockPoint {
  x: number;
  y: number;
  constructor(x: number, y: number) {
    this.x = x;
    this.y = y;
  }
}

class MockLatLng {
  _lat: number;
  _lng: number;
  constructor(lat: number, lng: number) {
    this._lat = lat;
    this._lng = lng;
  }
  lat() { return this._lat; }
  lng() { return this._lng; }
}

const MockEvent = {
  addListener: vi.fn((target: unknown, event: string, cb: unknown) => 'listener-handle'),
  removeListener: vi.fn(),
};

// Stub global naver.maps with minimal fakes sufficient for render.
// Cast through unknown to satisfy the strict SDK constructor signatures.
(window as unknown as { naver: unknown }).naver = {
  maps: {
    Map: MockMap as unknown as typeof naver.maps.Map,
    Marker: MockMarker as unknown as typeof naver.maps.Marker,
    Point: MockPoint as unknown as typeof naver.maps.Point,
    LatLng: MockLatLng as unknown as typeof naver.maps.LatLng,
    Event: MockEvent as unknown as typeof naver.maps.Event,
  },
};

// ─── Dialog / Button / UI mocks ───────────────────────────────────────────────

vi.mock('@/components/ui/dialog', () => ({
  Dialog: ({
    open,
    children,
  }: {
    open: boolean;
    onOpenChange?: (open: boolean) => void;
    children: React.ReactNode;
  }) => (open ? <div data-testid="dialog">{children}</div> : null),
  DialogContent: ({ children, className }: { children: React.ReactNode; className?: string }) => (
    <div data-testid="dialog-content" className={className}>{children}</div>
  ),
  DialogHeader: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="dialog-header">{children}</div>
  ),
  DialogTitle: ({ children }: { children: React.ReactNode }) => (
    <h2 data-testid="dialog-title">{children}</h2>
  ),
  DialogDescription: ({ children }: { children: React.ReactNode }) => (
    <p data-testid="dialog-description">{children}</p>
  ),
}));

vi.mock('@/components/ui/button', () => ({
  Button: ({
    children,
    onClick,
    disabled,
    'aria-label': ariaLabel,
    ...rest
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

vi.mock('@/lib/utils', () => ({
  cn: (...classes: (string | undefined | false)[]) => classes.filter(Boolean).join(' '),
}));

// ─── Component import (after mocks) ──────────────────────────────────────────

import { FloorPlanPlacementDialog, dropEventToLatLng } from '../floor-plan-placement-dialog';
import type { FloorPlanGeoItem } from '../floor-plan-geo-map';

// ─── Fixtures ─────────────────────────────────────────────────────────────────

const SITE_COORD = { lat: 37.5665, lng: 126.978 };

const placedFp: FloorPlanGeoItem = {
  id: 'fp-1',
  name: 'Ground Floor',
  latitude: 37.567,
  longitude: 126.979,
};

const unplacedFp: FloorPlanGeoItem = {
  id: 'fp-2',
  name: 'Basement',
  latitude: null,
  longitude: null,
};

const defaultProps = {
  orgId: 'org-1',
  siteId: 'site-1',
  floorPlans: [placedFp, unplacedFp],
  open: true,
  onOpenChange: vi.fn(),
};

// ─── Tests ────────────────────────────────────────────────────────────────────

describe('FloorPlanPlacementDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // (a) gating: no site coordinate
  describe('when siteCoordinate is null', () => {
    it('shows "Set the site location first" message', () => {
      render(<FloorPlanPlacementDialog {...defaultProps} siteCoordinate={null} />);
      expect(screen.getByText(/Set the site location first/i)).toBeInTheDocument();
    });

    it('shows "Set site location" button when onSetSiteLocation is provided', () => {
      const onSetSiteLocation = vi.fn();
      const onOpenChange = vi.fn();
      render(
        <FloorPlanPlacementDialog
          {...defaultProps}
          siteCoordinate={null}
          onSetSiteLocation={onSetSiteLocation}
          onOpenChange={onOpenChange}
        />,
      );
      const btn = screen.getByRole('button', { name: /Set site location/i });
      expect(btn).toBeInTheDocument();
      fireEvent.click(btn);
      expect(onSetSiteLocation).toHaveBeenCalledTimes(1);
      // Dialog should close when navigating to site-location flow.
      expect(onOpenChange).toHaveBeenCalledWith(false);
    });

    it('does not show "Set site location" button when onSetSiteLocation is absent', () => {
      render(<FloorPlanPlacementDialog {...defaultProps} siteCoordinate={null} />);
      expect(screen.queryByRole('button', { name: /Set site location/i })).not.toBeInTheDocument();
    });
  });

  // (b) with site coordinate
  describe('when siteCoordinate is set', () => {
    it('renders the sidebar with floor plan names', () => {
      render(<FloorPlanPlacementDialog {...defaultProps} siteCoordinate={SITE_COORD} />);
      expect(screen.getByText('Ground Floor')).toBeInTheDocument();
      expect(screen.getByText('Basement')).toBeInTheDocument();
    });

    it('shows Unplaced and Placed section headers', () => {
      render(<FloorPlanPlacementDialog {...defaultProps} siteCoordinate={SITE_COORD} />);
      expect(screen.getByText('Unplaced')).toBeInTheDocument();
      expect(screen.getByText('Placed')).toBeInTheDocument();
    });

    it('shows placed floor plan coordinates in sidebar', () => {
      render(<FloorPlanPlacementDialog {...defaultProps} siteCoordinate={SITE_COORD} />);
      expect(screen.getByText(/37\.5670.*126\.9790/)).toBeInTheDocument();
    });
  });

  // (c) draggable unplaced rows
  describe('unplaced row drag behaviour', () => {
    it('unplaced rows are draggable', () => {
      render(<FloorPlanPlacementDialog {...defaultProps} siteCoordinate={SITE_COORD} />);
      const row = screen.getByText('Basement').closest('[draggable]');
      expect(row).toHaveAttribute('draggable', 'true');
    });

    it('dragStart sets dataTransfer with application/floor-plan-id', () => {
      render(<FloorPlanPlacementDialog {...defaultProps} siteCoordinate={SITE_COORD} />);
      const row = screen.getByText('Basement').closest('[draggable]') as HTMLElement;
      const setData = vi.fn();
      fireEvent.dragStart(row, {
        dataTransfer: { setData, effectAllowed: '' },
      });
      expect(setData).toHaveBeenCalledWith('application/floor-plan-id', 'fp-2');
    });
  });

  // (d) placed row Remove button
  describe('placed row Remove button', () => {
    it('calls setLocation.mutate with null lat/lng when Remove is clicked', () => {
      render(<FloorPlanPlacementDialog {...defaultProps} siteCoordinate={SITE_COORD} />);
      const removeBtn = screen.getByRole('button', { name: /Remove Ground Floor from map/i });
      fireEvent.click(removeBtn);
      expect(mockSetLocationMutate).toHaveBeenCalledWith({
        orgId: 'org-1',
        floorPlanId: 'fp-1',
        latitude: null,
        longitude: null,
      });
    });
  });
});

// ─── dropEventToLatLng helper ─────────────────────────────────────────────────

describe('dropEventToLatLng', () => {
  it('computes container-relative offset and calls fromOffsetToCoord', () => {
    const mockFromOffsetToCoord = vi.fn(() => ({ lat: () => 37.57, lng: () => 126.98 }));
    const mockMap = {
      getElement: () => ({
        getBoundingClientRect: () => ({ left: 100, top: 50 }),
      }),
      getProjection: () => ({ fromOffsetToCoord: mockFromOffsetToCoord }),
    } as unknown as naver.maps.Map;

    const result = dropEventToLatLng(mockMap, { clientX: 300, clientY: 250 });

    expect(mockFromOffsetToCoord).toHaveBeenCalledWith(expect.objectContaining({ x: 200, y: 200 }));
    expect(result.lat()).toBe(37.57);
    expect(result.lng()).toBe(126.98);
  });
});

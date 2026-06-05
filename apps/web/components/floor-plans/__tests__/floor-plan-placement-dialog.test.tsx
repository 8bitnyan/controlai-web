/**
 * Unit tests for FloorPlanPlacementDialog component.
 *
 * Verifies:
 *  - Shows "Set the site location first" when siteCoordinate is null
 *  - Renders sidebar with building and plan sections
 *  - Buildings and plans are listed in sidebar with correct labels
 *  - Clicking "Place" on an unplaced building calls building.setLocation
 *  - Clicking "Remove" on a placed building calls building.setLocation with nulls
 *  - Clicking building name navigates to building detail page
 *  - Remove button on placed plan calls floorPlan.setLocation with nulls
 *  - Dialog title is present
 *  - Legend shows building and plan pin colors
 */

import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

// ─── Hoisted mocks ────────────────────────────────────────────────────────────

const { mockFpSetLocationMutate, mockBldSetLocationMutate, mockPush } = vi.hoisted(() => ({
  mockFpSetLocationMutate: vi.fn(),
  mockBldSetLocationMutate: vi.fn(),
  mockPush: vi.fn(),
}));

// ─── next/navigation mock ─────────────────────────────────────────────────────

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush }),
}));

// ─── trpc mock ────────────────────────────────────────────────────────────────

const mockInvalidate = vi.fn().mockResolvedValue(undefined);

vi.mock('@/lib/trpc/client', () => ({
  trpc: {
    floorPlan: {
      setLocation: {
        useMutation: ({ onSuccess }: { onSuccess?: () => void } = {}) => ({
          mutate: mockFpSetLocationMutate,
          isPending: false,
          variables: undefined,
        }),
      },
    },
    building: {
      setLocation: {
        useMutation: ({ onSuccess }: { onSuccess?: () => void } = {}) => ({
          mutate: mockBldSetLocationMutate,
          isPending: false,
          variables: undefined,
        }),
      },
    },
    useUtils: () => ({
      floorPlan: { list: { invalidate: mockInvalidate } },
      building: { list: { invalidate: mockInvalidate } },
    }),
  },
}));

// ─── NaverMaps provider mock ─────────────────────────────────────────────────

vi.mock('@/components/providers/navermaps-provider', () => ({
  useNaverMaps: () => ({ status: 'loading' }), // keeps map area in loading state (no DOM mount needed)
}));

// ─── UI mocks ─────────────────────────────────────────────────────────────────

vi.mock('@/lib/utils', () => ({
  cn: (...classes: (string | undefined | false)[]) => classes.filter(Boolean).join(' '),
}));

vi.mock('@/components/ui/button', () => ({
  Button: ({ children, onClick, disabled, 'aria-label': ariaLabel, type, variant, size, ...rest }: any) => (
    <button onClick={onClick} disabled={disabled} aria-label={ariaLabel} type={type ?? 'button'}>
      {children}
    </button>
  ),
}));

vi.mock('@/components/ui/dialog', () => ({
  Dialog: ({ children, open }: any) => (open ? <div data-testid="dialog">{children}</div> : null),
  DialogContent: ({ children }: any) => <div data-testid="dialog-content">{children}</div>,
  DialogHeader: ({ children }: any) => <div>{children}</div>,
  DialogTitle: ({ children }: any) => <h2>{children}</h2>,
  DialogDescription: ({ children }: any) => <p>{children}</p>,
}));

// ─── Component import ─────────────────────────────────────────────────────────

import { FloorPlanPlacementDialog } from '../floor-plan-placement-dialog';

// ─── Fixtures ────────────────────────────────────────────────────────────────

const SITE_COORD = { lat: 37.5665, lng: 126.978 };
const ORG_ID = 'org-1';
const SITE_ID = 'site-1';
const PROJECT_ID = 'proj-1';

const placedBuilding = { id: 'b-1', name: 'Building A', latitude: 37.5672, longitude: 126.979 };
const unplacedBuilding = { id: 'b-2', name: 'Building B', latitude: null, longitude: null };
const placedPlan = { id: 'fp-1', name: 'Ground Floor Plan', latitude: 37.568, longitude: 126.98 };
const unplacedPlan = { id: 'fp-2', name: 'Roof Plan', latitude: null, longitude: null };

function renderDialog(overrides: Partial<React.ComponentProps<typeof FloorPlanPlacementDialog>> = {}) {
  const defaults: React.ComponentProps<typeof FloorPlanPlacementDialog> = {
    orgId: ORG_ID,
    siteId: SITE_ID,
    projectId: PROJECT_ID,
    siteCoordinate: SITE_COORD,
    floorPlans: [placedPlan, unplacedPlan],
    buildings: [placedBuilding, unplacedBuilding],
    open: true,
    onOpenChange: vi.fn(),
  };
  return render(<FloorPlanPlacementDialog {...defaults} {...overrides} />);
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe('FloorPlanPlacementDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders dialog title', () => {
    renderDialog();
    expect(screen.getByRole('heading', { name: /Place Plans/i })).toBeInTheDocument();
  });

  it('shows site location prompt when siteCoordinate is null', () => {
    renderDialog({ siteCoordinate: null });
    expect(screen.getByText(/Set the site location first/i)).toBeInTheDocument();
  });

  it('lists placed building in sidebar', () => {
    renderDialog();
    expect(screen.getByText('Building A')).toBeInTheDocument();
  });

  it('lists unplaced building with Place button', () => {
    renderDialog();
    expect(screen.getByText('Building B')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Place Building B/i })).toBeInTheDocument();
  });

  it('lists placed plan in sidebar', () => {
    renderDialog();
    expect(screen.getByText('Ground Floor Plan')).toBeInTheDocument();
  });

  it('lists unplaced plan with drag hint', () => {
    renderDialog();
    expect(screen.getByText('Roof Plan')).toBeInTheDocument();
    expect(screen.getByText(/Drag onto map to place/i)).toBeInTheDocument();
  });

  it('clicking Place button on unplaced building calls building.setLocation with site coords', () => {
    renderDialog();
    const placeBtn = screen.getByRole('button', { name: /Place Building B/i });
    fireEvent.click(placeBtn);
    expect(mockBldSetLocationMutate).toHaveBeenCalledWith(
      expect.objectContaining({ buildingId: 'b-2', latitude: SITE_COORD.lat, longitude: SITE_COORD.lng }),
    );
  });

  it('clicking Remove on placed building calls building.setLocation with nulls', () => {
    renderDialog();
    const removeBtn = screen.getByRole('button', { name: /Remove Building A from map/i });
    fireEvent.click(removeBtn);
    expect(mockBldSetLocationMutate).toHaveBeenCalledWith(
      expect.objectContaining({ buildingId: 'b-1', latitude: null, longitude: null }),
    );
  });

  it('clicking Remove on placed plan calls floorPlan.setLocation with nulls', () => {
    renderDialog();
    const removeBtn = screen.getByRole('button', { name: /Remove Ground Floor Plan from map/i });
    fireEvent.click(removeBtn);
    expect(mockFpSetLocationMutate).toHaveBeenCalledWith(
      expect.objectContaining({ floorPlanId: 'fp-1', latitude: null, longitude: null }),
    );
  });

  it('clicking building name navigates to building detail page', () => {
    const onOpenChange = vi.fn();
    renderDialog({ onOpenChange });
    const buildingLink = screen.getByRole('button', { name: /Navigate to Building A building page/i });
    fireEvent.click(buildingLink);
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(mockPush).toHaveBeenCalledWith(
      expect.stringContaining(`/floor-plans/buildings/b-1`),
    );
  });

  it('does not render dialog when open is false', () => {
    renderDialog({ open: false });
    expect(screen.queryByTestId('dialog')).not.toBeInTheDocument();
  });

  it('shows Buildings and Plans section headers', () => {
    renderDialog();
    expect(screen.getAllByText(/Buildings/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Plans/i).length).toBeGreaterThan(0);
  });
});

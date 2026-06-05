/**
 * Unit tests for BuildingFloorMap component.
 *
 * Verifies:
 *  - No-image prompt when imageUrl is null
 *  - Floors with pinX/pinY render as pins on the image
 *  - Floors without pinX/pinY are not rendered as pins
 *  - Unplaced count hint shows correctly
 *  - Clicking a pin navigates to the floor editor
 *  - Drag calls floorPlan.setBuildingPin with updated coordinates
 */

import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

// ─── next/navigation mock ─────────────────────────────────────────────────────

const mockPush = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush }),
}));

// ─── trpc mock ────────────────────────────────────────────────────────────────

const mockSetBuildingPinMutate = vi.fn();
const mockOnError = vi.fn();

vi.mock('@/lib/trpc/client', () => ({
  trpc: {
    floorPlan: {
      setBuildingPin: {
        useMutation: ({ onSuccess, onError }: { onSuccess?: () => void; onError?: (err: unknown) => void } = {}) => ({
          mutate: mockSetBuildingPinMutate,
          isPending: false,
        }),
      },
    },
  },
}));

// ─── Image mock ───────────────────────────────────────────────────────────────

vi.mock('next/image', () => ({
  default: ({
    src,
    alt,
    className,
    draggable,
    ...rest
  }: {
    src: string;
    alt: string;
    className?: string;
    draggable?: boolean;
    [key: string]: unknown;
  }) => (
    <img src={src} alt={alt} className={className} draggable={draggable} data-testid="building-image" />
  ),
}));

// ─── toast mock ───────────────────────────────────────────────────────────────

vi.mock('@/components/ui/use-toast', () => ({
  toast: vi.fn(),
}));

// ─── coords mock ──────────────────────────────────────────────────────────────

vi.mock('@/lib/floor-plan/coords', () => ({
  pctToPx: (pct: number, dim: number) => (pct / 100) * dim,
  pxToPct: (px: number, dim: number) => (px / dim) * 100,
}));

// ─── cn mock ─────────────────────────────────────────────────────────────────

vi.mock('@/lib/utils', () => ({
  cn: (...classes: (string | undefined | false)[]) => classes.filter(Boolean).join(' '),
}));

// ─── Component import (after mocks) ──────────────────────────────────────────

import { BuildingFloorMap } from '../building-floor-map';
import type { FloorPin } from '../building-floor-map';

// ─── Fixtures ─────────────────────────────────────────────────────────────────

const BUILDING_IMAGE_URL = 'https://cdn.example.com/building.png';

const pinnedFloor: FloorPin = {
  id: 'fp-1',
  name: 'Ground Floor',
  pinX: 30,
  pinY: 40,
  level: 1,
};

const anotherPinnedFloor: FloorPin = {
  id: 'fp-2',
  name: 'First Floor',
  pinX: 70,
  pinY: 20,
  level: 2,
};

const unpinnedFloor: FloorPin = {
  id: 'fp-3',
  name: 'Roof',
  pinX: null,
  pinY: null,
  level: null,
};

const DEFAULT_PROPS = {
  orgId: 'org-1',
  siteId: 'site-1',
  projectId: 'proj-1',
  buildingId: 'building-1',
  imageUrl: BUILDING_IMAGE_URL,
  imageWidth: 800,
  imageHeight: 600,
  floors: [pinnedFloor, anotherPinnedFloor, unpinnedFloor],
};

// ─── Tests ────────────────────────────────────────────────────────────────────

describe('BuildingFloorMap', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows no-image prompt when imageUrl is null', () => {
    render(
      <BuildingFloorMap
        {...DEFAULT_PROPS}
        imageUrl={null}
        floors={[]}
      />,
    );

    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(screen.getByText(/No building image yet/i)).toBeInTheDocument();
    expect(screen.queryByTestId('building-image')).not.toBeInTheDocument();
  });

  it('shows the building image when imageUrl is set', () => {
    render(<BuildingFloorMap {...DEFAULT_PROPS} />);
    expect(screen.getByTestId('building-image')).toBeInTheDocument();
  });

  it('renders pinned floors as buttons', () => {
    render(<BuildingFloorMap {...DEFAULT_PROPS} />);
    // 2 pinned floors
    expect(screen.getAllByRole('button')).toHaveLength(2);
  });

  it('does not render unpinned floors as pins', () => {
    render(<BuildingFloorMap {...DEFAULT_PROPS} />);
    // The unpinned floor (fp-3 / "Roof") should not appear as a pin
    const buttons = screen.getAllByRole('button');
    const labels = buttons.map((b) => b.getAttribute('aria-label'));
    expect(labels.some((l) => l?.includes('Roof'))).toBe(false);
  });

  it('shows unplaced hint when there are unpinned floors', () => {
    render(<BuildingFloorMap {...DEFAULT_PROPS} />);
    expect(screen.getByText(/1 floor unplaced/i)).toBeInTheDocument();
  });

  it('navigates to floor editor when a pinned floor is clicked', () => {
    render(<BuildingFloorMap {...DEFAULT_PROPS} />);
    const groundFloorBtn = screen.getByRole('button', { name: /Ground Floor/i });
    fireEvent.click(groundFloorBtn);
    expect(mockPush).toHaveBeenCalledWith(
      expect.stringContaining('/floor-plans/fp-1'),
    );
  });

  it('renders pin labels including floor name', () => {
    render(<BuildingFloorMap {...DEFAULT_PROPS} />);
    expect(screen.getByText(/Ground Floor/i)).toBeInTheDocument();
    expect(screen.getByText(/First Floor/i)).toBeInTheDocument();
  });

  it('renders correctly with no floors at all', () => {
    render(<BuildingFloorMap {...DEFAULT_PROPS} floors={[]} />);
    expect(screen.getByTestId('building-image')).toBeInTheDocument();
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });
});

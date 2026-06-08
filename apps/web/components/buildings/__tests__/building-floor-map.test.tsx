/**
 * Unit tests for BuildingFloorMap component.
 *
 * Verifies:
 *  - No-image prompt when imageUrl is null; dropzone suppressed
 *  - Floors with pinX/pinY render as placed pins on the image
 *  - Floors without pinX/pinY are NOT rendered as pins (drag source lives in the page, not here)
 *  - Dropping a floor dragged from the page's Floors list calls setBuildingPin.mutate with drop coordinates
 *  - Clicking a placed pin navigates to the floor editor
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

vi.mock('@/lib/trpc/client', () => ({
  trpc: {
    floorPlan: {
      setBuildingPin: {
        useMutation: (_opts?: { onSuccess?: () => void; onError?: (err: unknown) => void }) => ({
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
  }: {
    src: string;
    alt: string;
    className?: string;
    draggable?: boolean;
    [key: string]: unknown;
  }) => (
    // eslint-disable-next-line @next/next/no-img-element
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

  it('renders placed floors as pin buttons (not tray chips)', () => {
    render(<BuildingFloorMap {...DEFAULT_PROPS} />);
    // Exactly 2 placed pin role="button" elements (the unplaced tray chip's
    // "Place at center" button is a separate element — scoped out by aria-label)
    const pinButtons = screen
      .getAllByRole('button')
      .filter((b) => b.getAttribute('aria-label')?.startsWith('Floor pin:'));
    expect(pinButtons).toHaveLength(2);
    expect(pinButtons[0]).toHaveAttribute('aria-label', expect.stringContaining('Ground Floor'));
    expect(pinButtons[1]).toHaveAttribute('aria-label', expect.stringContaining('First Floor'));
  });

  it('does not render unpinned floors as placed pins', () => {
    render(<BuildingFloorMap {...DEFAULT_PROPS} />);
    // 'Roof' (unpinned) must NOT appear as a floor pin on the map.
    // Draggable rows for unplaced floors live in the page's Floors list, not here.
    expect(screen.queryByLabelText(/Floor pin: Roof/i)).not.toBeInTheDocument();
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

  it('drop on the map calls setBuildingPin.mutate with clamped percent coordinates', () => {
    render(<BuildingFloorMap {...DEFAULT_PROPS} />);
    const container = screen.getByLabelText('Building floor map');

    // Simulate drag-over so the dropzone accepts the drop
    fireEvent.dragOver(container, {
      dataTransfer: { types: ['application/floor-plan-id'], dropEffect: '' },
    });

    // Simulate drop: jsdom doesn't propagate dataTransfer.getData from setData,
    // so we synthesize the event with getData returning the floor id.
    const dropEvent = new Event('drop', { bubbles: true });
    Object.defineProperty(dropEvent, 'clientX', { value: 400 });
    Object.defineProperty(dropEvent, 'clientY', { value: 300 });
    Object.defineProperty(dropEvent, 'dataTransfer', {
      value: {
        getData: (key: string) => (key === 'application/floor-plan-id' ? 'fp-3' : ''),
        types: ['application/floor-plan-id'],
      },
    });

    // Stub getBoundingClientRect so percent math is deterministic
    vi.spyOn(container, 'getBoundingClientRect').mockReturnValue({
      left: 0, top: 0, width: 800, height: 600, right: 800, bottom: 600, x: 0, y: 0,
      toJSON: () => ({}),
    });

    container.dispatchEvent(dropEvent);

    // clientX 400 / width 800 = 50%, clientY 300 / height 600 = 50%
    expect(mockSetBuildingPinMutate).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: 'org-1', floorPlanId: 'fp-3', pinX: 50, pinY: 50 }),
      expect.anything(),
    );
  });

  it('does not render the dropzone when imageUrl is null', () => {
    render(
      <BuildingFloorMap {...DEFAULT_PROPS} imageUrl={null} floors={[unpinnedFloor]} />,
    );
    // No-image prompt renders; the dropzone container (Building floor map) must not be present
    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(screen.queryByLabelText('Building floor map')).not.toBeInTheDocument();
  });
});

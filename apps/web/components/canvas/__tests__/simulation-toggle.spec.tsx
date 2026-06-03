import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { SimulationToggle } from '../simulation-toggle';

const { toastSuccess, toastError, mutate, invalidate, state } = vi.hoisted(() => ({
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
  mutate: vi.fn(),
  invalidate: vi.fn(),
  state: {
    allDesired: false,
    allNotDesired: false,
    mixed: false,
  },
}));

vi.mock('sonner', () => ({
  toast: {
    success: toastSuccess,
    error: toastError,
  },
}));

// Build a nodeDevices Map from the aggregate state so the useMemo in SimulationToggle
// derives the correct aggregate values reactively.
function buildNodeDevices(agg: { allDesired: boolean; allNotDesired: boolean; mixed: boolean }) {
  const nodeDevices = new Map();
  if (agg.allDesired) {
    nodeDevices.set('node-1', { simulationDesired: true });
    nodeDevices.set('node-2', { simulationDesired: true });
  } else if (agg.allNotDesired) {
    nodeDevices.set('node-1', { simulationDesired: false });
    nodeDevices.set('node-2', { simulationDesired: false });
  } else if (agg.mixed) {
    nodeDevices.set('node-1', { simulationDesired: true });
    nodeDevices.set('node-2', { simulationDesired: false });
  }
  return nodeDevices;
}

vi.mock('@/stores/canvas-store', () => ({
  useCanvasStore: (selector: (s: { nodeDevices: Map<string, { simulationDesired: boolean }> }) => unknown) =>
    selector({ nodeDevices: buildNodeDevices(state) }),
}));

vi.mock('@/lib/trpc/client', () => ({
  trpc: {
    device: {
      setSiteGroupSimulation: {
        useMutation: (opts?: { onSuccess?: () => void; onError?: () => void }) => ({
          mutate: (input: { orgId: string; siteGroupId: string; desired: boolean }) => {
            mutate(input);
            opts?.onSuccess?.();
          },
          isPending: false,
        }),
      },
    },
    useUtils: () => ({
      device: {
        list: {
          invalidate: invalidate,
        },
      },
    }),
  },
}));

describe('SimulationToggle', () => {
  beforeEach(() => {
    state.allDesired = false;
    state.allNotDesired = false;
    state.mixed = false;
    mutate.mockReset();
    invalidate.mockReset();
    toastSuccess.mockReset();
    toastError.mockReset();
  });

  it('renders Play icon when allNotDesired', () => {
    state.allNotDesired = true;
    render(<SimulationToggle orgId="org-1" siteGroupId="sg-1" />);
    expect(screen.getByTestId('simulation-icon-play')).toBeInTheDocument();
  });

  it('renders Pause icon when allDesired', () => {
    state.allDesired = true;
    render(<SimulationToggle orgId="org-1" siteGroupId="sg-1" />);
    expect(screen.getByTestId('simulation-icon-pause')).toBeInTheDocument();
  });

  it('renders amber dot when mixed', () => {
    state.mixed = true;
    render(<SimulationToggle orgId="org-1" siteGroupId="sg-1" />);
    expect(screen.getByTestId('simulation-mixed-dot')).toBeInTheDocument();
  });

  it('click triggers mutation with desired opposite current', () => {
    state.allDesired = true;
    render(<SimulationToggle orgId="org-1" siteGroupId="sg-1" />);
    fireEvent.click(screen.getByTestId('simulation-toggle'));
    expect(mutate).toHaveBeenCalledWith({ orgId: 'org-1', siteGroupId: 'sg-1', desired: false });
  });

  it('invalidates device.list on mutation success', () => {
    state.allDesired = true;
    render(<SimulationToggle orgId="org-1" siteGroupId="sg-1" />);
    fireEvent.click(screen.getByTestId('simulation-toggle'));
    expect(invalidate).toHaveBeenCalledWith({ orgId: 'org-1', siteGroupId: 'sg-1' });
  });
});

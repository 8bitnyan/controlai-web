import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { SimulationToggle } from '../simulation-toggle';

const { toastSuccess, toastError, mutate, invalidate, deviceList } = vi.hoisted(() => ({
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
  mutate: vi.fn(),
  invalidate: vi.fn(),
  deviceList: { data: [] as { simulationDesired: boolean }[] },
}));

vi.mock('sonner', () => ({
  toast: {
    success: toastSuccess,
    error: toastError,
  },
}));

vi.mock('@/lib/trpc/client', () => ({
  trpc: {
    device: {
      list: {
        useQuery: (_input: { orgId: string; siteGroupId: string }) => ({
          data: deviceList.data,
        }),
      },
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
    deviceList.data = [];
    mutate.mockReset();
    invalidate.mockReset();
    toastSuccess.mockReset();
    toastError.mockReset();
  });

  it('renders Play icon when all devices have simulationDesired=false', () => {
    deviceList.data = [{ simulationDesired: false }, { simulationDesired: false }];
    render(<SimulationToggle orgId="org-1" siteGroupId="sg-1" />);
    expect(screen.getByTestId('simulation-icon-play')).toBeInTheDocument();
  });

  it('renders Pause icon when all devices have simulationDesired=true', () => {
    deviceList.data = [{ simulationDesired: true }, { simulationDesired: true }];
    render(<SimulationToggle orgId="org-1" siteGroupId="sg-1" />);
    expect(screen.getByTestId('simulation-icon-pause')).toBeInTheDocument();
  });

  it('renders amber dot when devices are mixed', () => {
    deviceList.data = [{ simulationDesired: true }, { simulationDesired: false }];
    render(<SimulationToggle orgId="org-1" siteGroupId="sg-1" />);
    expect(screen.getByTestId('simulation-mixed-dot')).toBeInTheDocument();
  });

  it('click triggers mutation with desired opposite current', () => {
    deviceList.data = [{ simulationDesired: true }, { simulationDesired: true }];
    render(<SimulationToggle orgId="org-1" siteGroupId="sg-1" />);
    fireEvent.click(screen.getByTestId('simulation-toggle'));
    expect(mutate).toHaveBeenCalledWith({ orgId: 'org-1', siteGroupId: 'sg-1', desired: false });
  });

  it('invalidates device.list on mutation success', () => {
    deviceList.data = [{ simulationDesired: true }, { simulationDesired: true }];
    render(<SimulationToggle orgId="org-1" siteGroupId="sg-1" />);
    fireEvent.click(screen.getByTestId('simulation-toggle'));
    expect(invalidate).toHaveBeenCalledWith({ orgId: 'org-1', siteGroupId: 'sg-1' });
  });

  it('renders Play icon when no devices are present (empty state)', () => {
    deviceList.data = [];
    render(<SimulationToggle orgId="org-1" siteGroupId="sg-1" />);
    expect(screen.getByTestId('simulation-icon-play')).toBeInTheDocument();
  });
});

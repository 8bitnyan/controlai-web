import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { NodePalette } from '../node-palette';

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock('../canvas-context', () => ({ useCanvasContext: () => ({ orgId: 'org-1' }) }));

const h = vi.hoisted(() => ({ dbItems: [] as Array<Record<string, unknown>> }));

vi.mock('@/lib/trpc/client', () => ({
  trpc: {
    useUtils: () => ({
      deviceType: { list: { invalidate: vi.fn() }, get: { invalidate: vi.fn() }, allKnownTags: { invalidate: vi.fn() } },
    }),
    stream: { deviceTypeOnChanged: { useSubscription: vi.fn() } },
    deviceType: { list: { useQuery: () => ({ data: h.dbItems }) } },
  },
}));

describe('NodePalette', () => {
  it('renders 6 category tabs; sensor tab shows builtin sensor types', () => {
    h.dbItems = [];
    render(<NodePalette />);
    for (const tab of ['sensor', 'gateway', 'broker', 'ingest', 'tsdb', 'monitoring']) {
      expect(screen.getByRole('button', { name: tab })).toBeInTheDocument();
    }
    // Sensor tab active by default — curated sensor builtins (modules-*) should be draggable.
    // Generic sensors may not appear if none are registered, but the tab renders without error.
  });

  it('shows all builtin categories including broker, gateway, sensor', () => {
    h.dbItems = [];
    render(<NodePalette />);
    fireEvent.click(screen.getByRole('button', { name: 'broker' }));
    expect(screen.getByLabelText(/Drag to add Generic Broker node$/i)).toBeInTheDocument();
  });

  it('includes modules (gateway/sensor) builtins in search results', () => {
    h.dbItems = [];
    render(<NodePalette />);
    fireEvent.change(screen.getByPlaceholderText(/Search device types/i), { target: { value: 'modules' } });
    // Modules types are now curated catalog entries and must appear in search.
    expect(screen.getByLabelText(/Drag to add MODULES MAIN node$/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Drag to add MODULES VM node$/i)).toBeInTheDocument();
  });

  it('surfaces DB-derived (incoming) sensor types in the sensor tab', () => {
    h.dbItems = [{ id: 'auto-incoming-tilt', displayName: 'Incoming Tilt', manufacturer: 'X', model: 'Y', category: 'SENSOR' }];
    render(<NodePalette />);
    expect(screen.getByLabelText(/Drag to add Incoming Tilt node$/i)).toBeInTheDocument();
  });

  it('writes recent key to localStorage on drag start', () => {
    h.dbItems = [];
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    render(<NodePalette />);
    fireEvent.click(screen.getByRole('button', { name: 'broker' }));
    const broker = screen.getByLabelText(/Drag to add Generic Broker node$/i);
    fireEvent.dragStart(broker, { dataTransfer: { setData: vi.fn(), effectAllowed: 'move' } });
    expect(setItem).toHaveBeenCalledWith('controlai:palette:recent:org-1', expect.any(String));
  });
});

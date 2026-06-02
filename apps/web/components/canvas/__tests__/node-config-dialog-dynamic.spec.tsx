import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ReactFlowProvider } from '@xyflow/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { NodeConfigDialog } from '../nodes/node-config-dialog';

const updateNodeData = vi.fn();
const mutate = vi.fn();
let manifestMock: unknown;

vi.mock('../canvas-context', () => ({ useCanvasContext: () => ({ orgId: 'o1', siteGroupId: 's1' }) }));
vi.mock('@/stores/canvas-store', () => ({
  useCanvasStore: (selector: (s: any) => any) => selector({ updateNodeData, getDeviceByCanvasNodeId: () => undefined }),
}));
vi.mock('@/lib/trpc/client', () => ({
  trpc: {
    device: { update: { useMutation: () => ({ mutate, isPending: false }) } },
    deviceType: { get: { useQuery: () => ({ data: manifestMock }) } },
  },
}));

function renderDialog(data: any) {
  return render(
    <ReactFlowProvider>
      <NodeConfigDialog open onClose={() => {}} nodeId="n1" nodeType={'sensor' as any} data={data} />
    </ReactFlowProvider>,
  );
}

describe('node-config-dialog dynamic', () => {
  beforeEach(() => {
    updateNodeData.mockReset();
    mutate.mockReset();
    manifestMock = undefined;
  });

  it('renders fields and submits mode+rate config', async () => {
    manifestMock = {
      manifest: {
        configSchema: {
          fields: [
            { name: 'mode', label: 'Mode', type: 'enum', options: ['a', 'b'], required: true },
            { name: 'rate', label: 'Rate', type: 'number', min: 1, max: 60, required: true },
          ],
        },
      },
    };

    renderDialog({ label: 'Node', deviceTypeId: 'type-1', config: { mode: 'a', rate: 50 } });

    expect(screen.getByText('Mode')).toBeInTheDocument();
    expect(screen.getByText('Rate')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('combobox'));
    fireEvent.click(screen.getByRole('option', { name: 'a' }));
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '50' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(updateNodeData).toHaveBeenCalledWith('n1', { config: { mode: 'a', rate: 50 } });
    });
  });

  it('shows required error and blocks submit when rate is missing', async () => {
    manifestMock = {
      manifest: {
        configSchema: {
          fields: [
            { name: 'mode', label: 'Mode', type: 'enum', options: ['a', 'b'], required: true },
            { name: 'rate', label: 'Rate', type: 'number', min: 1, max: 60, required: true },
          ],
        },
      },
    };

    renderDialog({ label: 'Node', deviceTypeId: 'type-1', config: {} });

    fireEvent.click(screen.getByRole('combobox'));
    fireEvent.click(screen.getByRole('option', { name: 'a' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(updateNodeData).not.toHaveBeenCalled();
    });
    expect(screen.getByText(/number|required|invalid/i)).toBeInTheDocument();
  });

  it('renders all fields for legacy-migrated configSchema shape', () => {
    manifestMock = {
      manifest: {
        configSchema: {
          fields: [
            { name: 'id', label: 'ID', type: 'string', required: true },
            { name: 'signalKind', label: 'Signal Kind', type: 'enum', options: ['sine', 'square'], required: true },
            { name: 'interval', label: 'Interval', type: 'number', min: 1, max: 60, required: true },
            { name: 'enabled', label: 'Enabled', type: 'boolean', required: false },
          ],
        },
      },
    };

    renderDialog({ label: 'Legacy Sensor', deviceTypeId: 'sensor-legacy', config: { id: 'x', signalKind: 'sine', interval: 10, enabled: true } });

    expect(screen.getByText('ID')).toBeInTheDocument();
    expect(screen.getByText('Signal Kind')).toBeInTheDocument();
    expect(screen.getByText('Interval')).toBeInTheDocument();
    expect(screen.getByText('Enabled')).toBeInTheDocument();
  });
});
  it('renders no configuration fallback without configSchema', () => {
    manifestMock = { manifest: {} };
    renderDialog({ label: 'Legacy Sensor', deviceTypeId: 'sensor-legacy', config: {} });
    expect(screen.getByText('No configuration')).toBeInTheDocument();
  });

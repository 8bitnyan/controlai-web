import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import DeviceNode from '../nodes/device-node';

const getDeviceByCanvasNodeId = vi.fn();

vi.mock('@controlai-web/shared-types', () => ({
  getDeviceType: () => ({ visual: { iconRef: 'Box', accentColor: '#000' }, category: 'sensor', displayName: 'Sensor', firmwareTypeIds: [] }),
}));
vi.mock('../canvas-context', () => ({ useCanvasContext: () => ({ orgId: 'o1', siteGroupId: 's1' }) }));
vi.mock('@/lib/trpc/client', () => ({
  trpc: {
    deviceType: { get: { useQuery: () => ({ data: undefined }) } },
    site: { list: { useQuery: () => ({ data: [] }) } },
    broker: { list: { useQuery: () => ({ data: [] }) } },
    gateway: { byCanvasNode: { useQuery: () => ({ data: undefined }) } },
  },
}));
vi.mock('@/stores/canvas-store', () => ({ useCanvasStore: (sel: any) => sel({ getDeviceByCanvasNodeId }) }));
vi.mock('../nodes/node-config-dialog', () => ({ NodeConfigDialog: () => null }));
vi.mock('../nodes/node-detail-dialog', () => ({ NodeDetailDialog: () => null }));
vi.mock('../nodes/status-dot', () => ({ StatusDot: () => null }));
vi.mock('../nodes/node-sparkline', () => ({ NodeSparkline: () => null }));
vi.mock('@/components/devices/connect-serial-dialog', () => ({ ConnectSerialDialog: () => null }));
vi.mock('@xyflow/react', () => ({
  Handle: () => null,
  NodeResizer: () => null,
  Position: { Left: 'left', Right: 'right' },
  useUpdateNodeInternals: () => vi.fn(),
}));

const BASE_PROPS = {
  id: 'n1',
  selected: false,
  data: { label: 'n' } as any,
  dragging: false,
  type: 'sensor',
  zIndex: 1,
  isConnectable: true,
  draggable: true,
  selectable: true,
  deletable: true,
  positionAbsoluteX: 0,
  positionAbsoluteY: 0,
};

describe('DeviceNode', () => {
  it('shows dashed border + ghost icon when UNREGISTERED', () => {
    getDeviceByCanvasNodeId.mockReturnValue({ registrationState: 'UNREGISTERED', deviceKey: 'dev1' });
    const { container } = render(<DeviceNode {...BASE_PROPS} />);
    expect(container.querySelector('.border-dashed')).toBeTruthy();
    expect(container.querySelector('.opacity-40')).toBeTruthy();
  });

  it('shows solid border when REGISTERED', () => {
    getDeviceByCanvasNodeId.mockReturnValue({ registrationState: 'REGISTERED', deviceKey: 'dev1', realUuid: 'uuid' });
    const { container } = render(<DeviceNode {...BASE_PROPS} />);
    expect(container.querySelector('.border-solid')).toBeTruthy();
    expect(screen.getByText('uuid')).toBeInTheDocument();
  });

  it('renders construction-line hatch overlay for UNREGISTERED node', () => {
    getDeviceByCanvasNodeId.mockReturnValue({ registrationState: 'UNREGISTERED', deviceKey: 'dev1' });
    const { container } = render(<DeviceNode {...BASE_PROPS} />);
    // The hatch overlay must be pointer-events-none and aria-hidden
    const overlay = container.querySelector('[aria-hidden="true"].pointer-events-none');
    expect(overlay).toBeTruthy();
    // Must use repeating-linear-gradient for the diagonal hatch
    const style = (overlay as HTMLElement | null)?.getAttribute('style') ?? '';
    expect(style).toContain('repeating-linear-gradient');
  });

  it('does NOT render construction-line hatch overlay for REGISTERED node', () => {
    getDeviceByCanvasNodeId.mockReturnValue({ registrationState: 'REGISTERED', deviceKey: 'dev1', realUuid: 'uuid' });
    const { container } = render(<DeviceNode {...BASE_PROPS} />);
    // No hatch overlay element should exist
    const overlay = container.querySelector('[aria-hidden="true"].pointer-events-none');
    expect(overlay).toBeFalsy();
  });

  it('does NOT render construction-line hatch overlay for REGISTERING node', () => {
    getDeviceByCanvasNodeId.mockReturnValue({ registrationState: 'REGISTERING', deviceKey: 'dev1' });
    const { container } = render(<DeviceNode {...BASE_PROPS} />);
    const overlay = container.querySelector('[aria-hidden="true"].pointer-events-none');
    expect(overlay).toBeFalsy();
  });

  it('shows Unregistered status label for UNREGISTERED node', () => {
    getDeviceByCanvasNodeId.mockReturnValue({ registrationState: 'UNREGISTERED', deviceKey: 'dev1' });
    render(<DeviceNode {...BASE_PROPS} />);
    expect(screen.getByText('Unregistered')).toBeInTheDocument();
  });

  it('shows Registering status label for REGISTERING node', () => {
    getDeviceByCanvasNodeId.mockReturnValue({ registrationState: 'REGISTERING', deviceKey: 'dev1' });
    render(<DeviceNode {...BASE_PROPS} />);
    expect(screen.getByText('Registering…')).toBeInTheDocument();
  });
});

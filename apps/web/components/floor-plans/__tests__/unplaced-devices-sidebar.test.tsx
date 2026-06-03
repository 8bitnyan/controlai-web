import React from 'react';
import { describe, it, expect } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { DeviceRegistrationState } from '@controlai-web/db';
import { UnplacedDevicesSidebar } from '../unplaced-devices-sidebar';

function makeDevice(
  deviceKey: string,
  canvasNodeId: string,
  registrationState: DeviceRegistrationState,
) {
  return {
    deviceKey,
    canvasNodeId,
    registrationState,
    siteId: 'site-1',
    brokerId: null,
    deviceTypeId: 'dt-1',
    deviceTypePinnedVersion: '',
    shadowUuid: 'shadow-uuid',
    realUuid: null,
    parentDeviceKey: null,
    portBindings: null,
    config: {},
    simulationDesired: true,
    registeredAt: null,
    registeredByUserId: null,
    lastSeenAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  } as any;
}

const devices = [
  makeDevice('key-a', 'node-alpha', DeviceRegistrationState.REGISTERED),
  makeDevice('key-b', 'node-beta', DeviceRegistrationState.REGISTERING),
  makeDevice('key-c', 'node-gamma', DeviceRegistrationState.UNREGISTERED),
  makeDevice('key-d', 'node-delta', DeviceRegistrationState.ORPHANED),
];

/** Stable deviceTypeLabels map used across tests. All four devices use 'dt-1'. */
const DEVICE_TYPE_LABELS = new Map([
  ['dt-1', { displayName: 'Temperature Sensor', category: 'sensor' }],
]);

describe('UnplacedDevicesSidebar', () => {
  it('shows device TYPE displayName as primary label', () => {
    render(
      <UnplacedDevicesSidebar
        devices={devices}
        placedDeviceKeys={new Set()}
        deviceTypeLabels={DEVICE_TYPE_LABELS}
      />,
    );
    // All four devices share dt-1 → 'Temperature Sensor' appears 4 times
    const labels = screen.getAllByText('Temperature Sensor');
    expect(labels).toHaveLength(4);
  });

  it('shows canvasNodeId as secondary label', () => {
    render(
      <UnplacedDevicesSidebar
        devices={devices}
        placedDeviceKeys={new Set()}
        deviceTypeLabels={DEVICE_TYPE_LABELS}
      />,
    );
    expect(screen.getByText('node-alpha')).toBeInTheDocument();
    expect(screen.getByText('node-beta')).toBeInTheDocument();
    expect(screen.getByText('node-gamma')).toBeInTheDocument();
    expect(screen.getByText('node-delta')).toBeInTheDocument();
  });

  it('falls back to deviceTypeId when no label is available', () => {
    render(
      <UnplacedDevicesSidebar
        devices={devices}
        placedDeviceKeys={new Set()}
        deviceTypeLabels={new Map()}
      />,
    );
    // Falls back to deviceTypeId 'dt-1' as primary
    const fallbacks = screen.getAllByText('dt-1');
    expect(fallbacks).toHaveLength(4);
  });

  it('hides devices whose keys are in placedDeviceKeys (Set)', () => {
    render(
      <UnplacedDevicesSidebar
        devices={devices}
        placedDeviceKeys={new Set(['key-a', 'key-c'])}
        deviceTypeLabels={DEVICE_TYPE_LABELS}
      />,
    );
    expect(screen.queryByText('node-alpha')).not.toBeInTheDocument();
    expect(screen.queryByText('node-gamma')).not.toBeInTheDocument();
    expect(screen.getByText('node-beta')).toBeInTheDocument();
    expect(screen.getByText('node-delta')).toBeInTheDocument();
  });

  it('hides devices whose keys are in placedDeviceKeys (string[])', () => {
    render(
      <UnplacedDevicesSidebar
        devices={devices}
        placedDeviceKeys={['key-b', 'key-d']}
        deviceTypeLabels={DEVICE_TYPE_LABELS}
      />,
    );
    expect(screen.queryByText('node-beta')).not.toBeInTheDocument();
    expect(screen.queryByText('node-delta')).not.toBeInTheDocument();
    expect(screen.getByText('node-alpha')).toBeInTheDocument();
    expect(screen.getByText('node-gamma')).toBeInTheDocument();
  });

  it('shows "All devices placed" when every device is placed', () => {
    render(
      <UnplacedDevicesSidebar
        devices={devices}
        placedDeviceKeys={new Set(['key-a', 'key-b', 'key-c', 'key-d'])}
        deviceTypeLabels={DEVICE_TYPE_LABELS}
      />,
    );
    expect(screen.getByText('All devices placed')).toBeInTheDocument();
  });

  it('renders all four registration state indicators', () => {
    render(
      <UnplacedDevicesSidebar
        devices={devices}
        placedDeviceKeys={new Set()}
        deviceTypeLabels={DEVICE_TYPE_LABELS}
      />,
    );
    expect(screen.getByLabelText('Registered')).toBeInTheDocument();
    expect(screen.getByLabelText('Registering')).toBeInTheDocument();
    expect(screen.getByLabelText('Unregistered')).toBeInTheDocument();
    expect(screen.getByLabelText('Orphaned')).toBeInTheDocument();
  });

  it('sets correct dataTransfer key on dragStart', () => {
    render(
      <UnplacedDevicesSidebar
        devices={devices}
        placedDeviceKeys={new Set()}
        deviceTypeLabels={DEVICE_TYPE_LABELS}
      />,
    );
    // Find the row by its secondary (canvasNodeId) label
    const row = screen.getByText('node-alpha').closest('[data-device-key]')!;
    const dt: Record<string, string> = {};
    const event = {
      dataTransfer: {
        setData: (key: string, value: string) => { dt[key] = value; },
        effectAllowed: '',
      },
    };
    fireEvent.dragStart(row, event);
    expect(dt['application/floor-plan-device-key']).toBe('key-a');
  });

  it('rows are draggable by default', () => {
    render(
      <UnplacedDevicesSidebar
        devices={devices}
        placedDeviceKeys={new Set()}
        deviceTypeLabels={DEVICE_TYPE_LABELS}
      />,
    );
    const row = screen.getByText('node-alpha').closest('[data-device-key]')!;
    expect(row).toHaveAttribute('draggable', 'true');
  });

  it('rows are not draggable when enabled=false', () => {
    render(
      <UnplacedDevicesSidebar
        devices={devices}
        placedDeviceKeys={new Set()}
        enabled={false}
        deviceTypeLabels={DEVICE_TYPE_LABELS}
      />,
    );
    const row = screen.getByText('node-alpha').closest('[data-device-key]')!;
    expect(row).toHaveAttribute('draggable', 'false');
  });

  it('dragStart does nothing when disabled', () => {
    render(
      <UnplacedDevicesSidebar
        devices={devices}
        placedDeviceKeys={new Set()}
        enabled={false}
        deviceTypeLabels={DEVICE_TYPE_LABELS}
      />,
    );
    const row = screen.getByText('node-alpha').closest('[data-device-key]')!;
    const dt: Record<string, string> = {};
    const event = {
      dataTransfer: {
        setData: (key: string, value: string) => { dt[key] = value; },
        effectAllowed: '',
      },
    };
    fireEvent.dragStart(row, event);
    // no setData should have been called
    expect(dt['application/floor-plan-device-key']).toBeUndefined();
  });
});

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

describe('UnplacedDevicesSidebar', () => {
  it('renders all devices when none are placed', () => {
    render(
      <UnplacedDevicesSidebar devices={devices} placedDeviceKeys={new Set()} />,
    );
    expect(screen.getByText('node-alpha')).toBeInTheDocument();
    expect(screen.getByText('node-beta')).toBeInTheDocument();
    expect(screen.getByText('node-gamma')).toBeInTheDocument();
    expect(screen.getByText('node-delta')).toBeInTheDocument();
  });

  it('hides devices whose keys are in placedDeviceKeys (Set)', () => {
    render(
      <UnplacedDevicesSidebar
        devices={devices}
        placedDeviceKeys={new Set(['key-a', 'key-c'])}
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
      />,
    );
    expect(screen.getByText('All devices placed')).toBeInTheDocument();
  });

  it('renders all four registration state indicators', () => {
    render(
      <UnplacedDevicesSidebar devices={devices} placedDeviceKeys={new Set()} />,
    );
    expect(screen.getByLabelText('Registered')).toBeInTheDocument();
    expect(screen.getByLabelText('Registering')).toBeInTheDocument();
    expect(screen.getByLabelText('Unregistered')).toBeInTheDocument();
    expect(screen.getByLabelText('Orphaned')).toBeInTheDocument();
  });

  it('sets correct dataTransfer key on dragStart', () => {
    render(
      <UnplacedDevicesSidebar devices={devices} placedDeviceKeys={new Set()} />,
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
    expect(dt['application/floor-plan-device-key']).toBe('key-a');
  });

  it('rows are draggable by default', () => {
    render(
      <UnplacedDevicesSidebar devices={devices} placedDeviceKeys={new Set()} />,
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

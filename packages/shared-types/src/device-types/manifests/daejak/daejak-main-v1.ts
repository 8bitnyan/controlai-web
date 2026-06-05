import { registerDeviceType } from '../../registry';

registerDeviceType({
  id: 'daejak-main-v1',
  displayName: 'DAEJAK MAIN v1',
  manufacturer: 'DAEJAK',
  model: 'MAIN-V1',
  category: 'gateway',
  firmwareTypeIds: ['DAEJAK_MAIN_V1'],
  visual: { iconRef: 'router', accentColor: '#2563eb' },
  ports: [
    { id: 'rs485-1', direction: 'in', portType: 'rs485-bus', maxCount: 16, provides: [], accepts: ['rs485-uplink'] },
    { id: 'mqtt-out', direction: 'out', portType: 'mqtt-topic', maxCount: 1, provides: ['mqtt-stream'], accepts: [] },
  ],
  constraints: { minIntervalMs: 100 },
});

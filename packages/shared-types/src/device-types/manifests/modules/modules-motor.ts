import { registerDeviceType } from '../../registry';

registerDeviceType({
  id: 'modules-motor',
  displayName: 'MODULES MOTOR',
  manufacturer: 'MODULES',
  model: 'MOTOR',
  category: 'sensor',
  firmwareTypeIds: ['MODULES_MOTOR', 'DAEJAK_MOTOR'],
  visual: { iconRef: 'gauge', accentColor: '#ef4444' },
  ports: [
    { id: 'rs485-out', direction: 'out', portType: 'rs485-bus', maxCount: 1, provides: ['rs485-uplink'], accepts: [] },
  ],
  defaultSignal: { rateMs: 1000, format: 'cbor', units: 'mm', range: { min: 0, max: 10000 } },
  constraints: { minIntervalMs: 100 },
});

import { registerDeviceType } from '../../registry';

registerDeviceType({
  id: 'modules-sensor',
  displayName: 'MODULES SENSOR',
  manufacturer: 'MODULES',
  model: 'SENSOR',
  category: 'sensor',
  firmwareTypeIds: ['MODULES_SENSOR', 'DAEJAK_SENSOR'],
  visual: { iconRef: 'gauge', accentColor: '#22c55e' },
  ports: [
    { id: 'rs485-out', direction: 'out', portType: 'rs485-bus', maxCount: 1, provides: ['rs485-uplink'], accepts: [] },
  ],
  defaultSignal: { rateMs: 100, format: 'cbor', units: 'mm', range: { min: -50, max: 50 } },
  constraints: { minIntervalMs: 100 },
});

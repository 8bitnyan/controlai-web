import { registerDeviceType } from '../../registry';

registerDeviceType({
  id: 'modules-control',
  displayName: 'MODULES CONTROL',
  manufacturer: 'MODULES',
  model: 'CONTROL',
  category: 'sensor',
  firmwareTypeIds: ['MODULES_CONTROL', 'DAEJAK_CONTROL'],
  visual: { iconRef: 'gauge', accentColor: '#a855f7' },
  ports: [
    { id: 'rs485-out', direction: 'out', portType: 'rs485-bus', maxCount: 1, provides: ['rs485-uplink'], accepts: [] },
  ],
  defaultSignal: { rateMs: 1000, format: 'cbor', units: 'count', range: { min: 0, max: 65535 } },
  constraints: { minIntervalMs: 100 },
});

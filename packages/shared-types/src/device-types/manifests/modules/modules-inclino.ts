import { registerDeviceType } from '../../registry';

registerDeviceType({
  id: 'modules-inclino',
  displayName: 'MODULES INCLINO',
  manufacturer: 'MODULES',
  model: 'INCLINO',
  category: 'sensor',
  firmwareTypeIds: ['MODULES_INCLINO', 'DAEJAK_INCLINO'],
  visual: { iconRef: 'gauge', accentColor: '#f59e0b' },
  ports: [
    { id: 'rs485-out', direction: 'out', portType: 'rs485-bus', maxCount: 1, provides: ['rs485-uplink'], accepts: [] },
  ],
  defaultSignal: { rateMs: 500, format: 'cbor', units: 'deg', range: { min: -180, max: 180 } },
  constraints: { minIntervalMs: 100 },
});

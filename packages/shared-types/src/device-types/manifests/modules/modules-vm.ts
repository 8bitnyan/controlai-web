import { registerDeviceType } from '../../registry';

registerDeviceType({
  id: 'modules-vm',
  displayName: 'MODULES VM',
  manufacturer: 'MODULES',
  model: 'VM',
  category: 'sensor',
  firmwareTypeIds: ['MODULES_VM', 'DAEJAK_VM'],
  visual: { iconRef: 'gauge', accentColor: '#0ea5e9' },
  ports: [
    { id: 'rs485-out', direction: 'out', portType: 'rs485-bus', maxCount: 1, provides: ['rs485-uplink'], accepts: [] },
  ],
  defaultSignal: { rateMs: 500, format: 'cbor', units: 'g', range: { min: 0, max: 16 } },
  constraints: { minIntervalMs: 100 },
});

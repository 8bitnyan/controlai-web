import { registerDeviceType } from '../../registry';

registerDeviceType({
  id: 'modules-mux',
  displayName: 'MODULES MUX',
  manufacturer: 'MODULES',
  model: 'MUX',
  category: 'sensor',
  firmwareTypeIds: ['MODULES_MUX', 'DAEJAK_MUX'],
  visual: { iconRef: 'gauge', accentColor: '#06b6d4' },
  ports: [
    { id: 'rs485-out', direction: 'out', portType: 'rs485-bus', maxCount: 1, provides: ['rs485-uplink'], accepts: [] },
  ],
  defaultSignal: { rateMs: 1000, format: 'cbor', units: 'value', range: { min: 0, max: 100 } },
  constraints: { minIntervalMs: 100 },
});

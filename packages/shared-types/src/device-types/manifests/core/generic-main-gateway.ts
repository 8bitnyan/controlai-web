import { registerDeviceType } from '../../registry';

registerDeviceType({
  id: 'core-generic-main-gateway',
  displayName: 'Generic Main Gateway / 범용 메인 게이트웨이',
  manufacturer: 'ControlAI',
  model: 'GEN-MAIN-GATEWAY',
  category: 'gateway',
  visual: { iconRef: 'router', accentColor: '#2563eb' },
  ports: [
    { id: 'rs485-1', direction: 'in', portType: 'rs485-bus', maxCount: 16, provides: [], accepts: ['rs485-uplink'] },
    { id: 'rs485-2', direction: 'in', portType: 'rs485-bus', maxCount: 16, provides: [], accepts: ['rs485-uplink'] },
    { id: 'mqtt-listen', direction: 'in', portType: 'mqtt-topic', maxCount: 1, provides: [], accepts: ['mqtt-stream'] },
    { id: 'mqtt-out', direction: 'out', portType: 'mqtt-topic', maxCount: 1, provides: ['mqtt-stream'], accepts: [] },
  ],
  constraints: { minIntervalMs: 100 },
});

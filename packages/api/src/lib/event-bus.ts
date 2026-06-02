import { EventEmitter } from 'node:events';

export type DeviceTypeChangedEvent = {
  kind: 'device-type-changed';
  deviceTypeId: string;
  version?: string;
  action: 'created' | 'updated' | 'deleted' | 'restored';
  actorUserId: string;
  timestamp: string;
};

const bus = new EventEmitter();
const EVENT_NAME = 'device-type-changed';

export function emitDeviceTypeChanged(payload: DeviceTypeChangedEvent) {
  bus.emit(EVENT_NAME, payload);
}

export function onDeviceTypeChanged(cb: (payload: DeviceTypeChangedEvent) => void) {
  bus.on(EVENT_NAME, cb);
  return () => bus.off(EVENT_NAME, cb);
}

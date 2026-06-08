import { describe, expect, it } from 'vitest';
import { injectImplicitPipelinePorts } from '../registry';
import { DeviceType } from '../schema';

const base = {
  id: 'x', displayName: 'X', manufacturer: 'M', model: 'V', firmwareTypeIds: [], visual: { iconRef: 'gauge', accentColor: '#10b981' }, datasheet: { certifications: [] }, registrationHints: { expectedChildTypeIds: [] }, constraints: { minIntervalMs: 100 },
};

describe('injectImplicitPipelinePorts', () => {
  it('injects ingest/tsdb/monitoring ports when empty', () => {
    const ingest = injectImplicitPipelinePorts({ ...base, id: 'i', category: 'ingest', ports: [], defaultSignal: undefined } as DeviceType);
    const tsdb = injectImplicitPipelinePorts({ ...base, id: 't', category: 'tsdb', ports: [], defaultSignal: undefined } as DeviceType);
    const mon = injectImplicitPipelinePorts({ ...base, id: 'm', category: 'monitoring', ports: [], defaultSignal: undefined } as DeviceType);
    expect(ingest.ports.map((p) => p.id)).toEqual(['_mqtt_in', '_metric_out']);
    expect(tsdb.ports.map((p) => p.id)).toEqual(['_metric_in', '_metric_out']);
    expect(mon.ports.map((p) => p.id)).toEqual(['_metric_in']);
  });

  it('injects sensor upstream out-port for zero-port sensor', () => {
    const sensor = injectImplicitPipelinePorts({ ...base, id: 's', category: 'sensor', ports: [], defaultSignal: { rateMs: 1000, format: 'json', units: 'V', range: { min: 0, max: 24 } } } as DeviceType);
    expect(sensor.ports.map((p) => p.id)).toEqual(['_sensor_out']);
    expect(sensor.ports[0]?.direction).toBe('out');
    expect(sensor.ports[0]?.provides).toEqual(['rs485-uplink']);
  });

  it('keeps declared non-empty ports untouched', () => {
    const manifest = injectImplicitPipelinePorts({ ...base, id: 'a', category: 'ingest', ports: [{ id: 'custom', direction: 'in', portType: 'mqtt-topic', maxCount: 1, provides: [], accepts: ['mqtt-stream'] }], defaultSignal: undefined } as DeviceType);
    expect(manifest.ports).toHaveLength(1);
    expect(manifest.ports[0]?.id).toBe('custom');
  });
});

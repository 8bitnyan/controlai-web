import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { listDeviceTypes } from '../registry';
import { RESERVED_TAGS } from '../reserved-tags';

const TagSchema = z.string().regex(/^[a-z][a-z0-9-]*$/);

describe('tags', () => {
  it('validates kebab-case tags', () => {
    expect(() => TagSchema.parse('mqtt-stream')).not.toThrow();
    expect(() => TagSchema.parse('MQTT_Stream')).toThrow();
    expect(() => TagSchema.parse('1-bad')).toThrow();
    expect(() => TagSchema.parse('-bad')).toThrow();
  });

  it('exports reserved tags', () => {
    expect(RESERVED_TAGS).toEqual({ pipeline: ['mqtt-stream', 'metric-stream', 'rs485-uplink'], wildcard: '*' });
  });

  it('has non-empty provides/accepts where direction allows', () => {
    for (const manifest of listDeviceTypes()) {
      for (const port of manifest.ports) {
        if (port.direction === 'out' || port.direction === 'bidir') {
          expect(port.provides.length, `${manifest.id}.${port.id} should provide tags`).toBeGreaterThan(0);
        }
        if (port.direction === 'in' || port.direction === 'bidir') {
          expect(port.accepts.length, `${manifest.id}.${port.id} should accept tags`).toBeGreaterThan(0);
        }
      }
    }
  });
});

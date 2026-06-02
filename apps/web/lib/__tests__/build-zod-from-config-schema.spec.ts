import { describe, expect, it } from 'vitest';

import { buildZodSchemaFromConfigSchema } from '../build-zod-from-config-schema';

describe('buildZodSchemaFromConfigSchema', () => {
  it('supports string regex, number min/max, enum, boolean, tags, multi-select', () => {
    const schema = buildZodSchemaFromConfigSchema({
      fields: [
        { name: 'key', type: 'string', pattern: '^[A-Z]{2}-\\d+$', required: true },
        { name: 'interval', type: 'number', min: 1, max: 60, required: true },
        { name: 'mode', type: 'enum', options: ['fast', 'slow'], required: true },
        { name: 'enabled', type: 'boolean', required: true },
        { name: 'tags', type: 'tags', required: true },
        { name: 'outputs', type: 'multi-select', options: ['mqtt', 'metric'], required: true },
      ],
    });

    const ok = schema.parse({
      key: 'AB-42',
      interval: 30,
      mode: 'fast',
      enabled: true,
      tags: ['tag-one', 'tag-two'],
      outputs: ['mqtt'],
    });
    expect(ok).toEqual({
      key: 'AB-42',
      interval: 30,
      mode: 'fast',
      enabled: true,
      tags: ['tag-one', 'tag-two'],
      outputs: ['mqtt'],
    });

    expect(() => schema.parse({ ...ok, key: 'invalid' })).toThrow();
    expect(() => schema.parse({ ...ok, interval: 0 })).toThrow();
    expect(() => schema.parse({ ...ok, interval: 61 })).toThrow();
    expect(() => schema.parse({ ...ok, mode: 'medium' })).toThrow();
    expect(() => schema.parse({ ...ok, tags: ['BAD_TAG'] })).toThrow();
    expect(() => schema.parse({ ...ok, outputs: ['invalid'] })).toThrow();
  });

  it('handles required vs optional and applies defaults', () => {
    const schema = buildZodSchemaFromConfigSchema({
      fields: [
        { name: 'requiredName', type: 'string', required: true },
        { name: 'optionalName', type: 'string', required: false },
        { name: 'mode', type: 'enum', options: ['fast', 'slow'], default: 'slow', required: true },
      ],
    });

    const parsed = schema.parse({ requiredName: 'node-1' });
    expect(parsed).toEqual({ requiredName: 'node-1', mode: 'slow' });
    expect(() => schema.parse({})).toThrow();
  });
});

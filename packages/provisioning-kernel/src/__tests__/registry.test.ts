import { describe, it, expect, beforeEach } from 'vitest';
import { z } from 'zod';
import {
  register,
  get,
  list,
  __resetRegistryForTests,
} from '../registry';
import { parseModuleId, isValidModuleId } from '../schema';
import type { ProvisioningModule, ProjectContext, ProvisionRef, ProvisionResult, StatusResult, HealthResult } from '../index';

// ---------------------------------------------------------------------------
// Minimal no-op module factory
// ---------------------------------------------------------------------------
function makeModule(id: string, overrides?: Partial<ProvisioningModule>): ProvisioningModule {
  const { category, implementation } = parseModuleId(id);
  return {
    id,
    category,
    implementation,
    displayName: `Test module ${id}`,
    configSchema: z.object({}),
    provision: async (_ctx: ProjectContext, _config: unknown): Promise<ProvisionResult> => ({}),
    start: async (_ctx: ProjectContext, _ref: ProvisionRef): Promise<void> => {},
    stop: async (_ctx: ProjectContext, _ref: ProvisionRef): Promise<void> => {},
    status: async (_ctx: ProjectContext, _ref: ProvisionRef): Promise<StatusResult> => ({ state: 'running' }),
    healthCheck: async (_ctx: ProjectContext, _ref: ProvisionRef): Promise<HealthResult> => ({ healthy: true }),
    update: async (_ctx: ProjectContext, _ref: ProvisionRef, _config: unknown): Promise<ProvisionResult> => ({}),
    deprovision: async (_ctx: ProjectContext, _ref: ProvisionRef): Promise<void> => {},
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Reset before each test
// ---------------------------------------------------------------------------
beforeEach(() => {
  __resetRegistryForTests();
});

// ---------------------------------------------------------------------------
// parseModuleId + isValidModuleId
// ---------------------------------------------------------------------------
describe('parseModuleId', () => {
  it('parses mqtt/emqx correctly', () => {
    expect(parseModuleId('mqtt/emqx')).toEqual({ category: 'mqtt', implementation: 'emqx' });
  });

  it('parses multi-char segments', () => {
    expect(parseModuleId('kafka/redpanda')).toEqual({ category: 'kafka', implementation: 'redpanda' });
  });

  it('parses hyphenated segments', () => {
    expect(parseModuleId('mqtt-v2/emqx-ce')).toEqual({ category: 'mqtt-v2', implementation: 'emqx-ce' });
  });

  it('throws INVALID_MODULE_ID for missing slash', () => {
    const err = (() => { try { parseModuleId('emqx'); } catch (e) { return e; } })() as Error & { code?: string };
    expect(err.code).toBe('INVALID_MODULE_ID');
    expect(err.message).toMatch('emqx');
  });

  it('throws INVALID_MODULE_ID for uppercase', () => {
    const err = (() => { try { parseModuleId('MQTT/EMQX'); } catch (e) { return e; } })() as Error & { code?: string };
    expect(err.code).toBe('INVALID_MODULE_ID');
  });

  it('throws INVALID_MODULE_ID for leading digit', () => {
    const err = (() => { try { parseModuleId('1mqtt/emqx'); } catch (e) { return e; } })() as Error & { code?: string };
    expect(err.code).toBe('INVALID_MODULE_ID');
  });

  it('throws INVALID_MODULE_ID for empty string', () => {
    const err = (() => { try { parseModuleId(''); } catch (e) { return e; } })() as Error & { code?: string };
    expect(err.code).toBe('INVALID_MODULE_ID');
  });
});

describe('isValidModuleId', () => {
  it('returns true for valid ids', () => {
    expect(isValidModuleId('mqtt/emqx')).toBe(true);
    expect(isValidModuleId('kafka/redpanda')).toBe(true);
  });

  it('returns false for invalid ids', () => {
    expect(isValidModuleId('emqx')).toBe(false);
    expect(isValidModuleId('MQTT/EMQX')).toBe(false);
    expect(isValidModuleId('')).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Registry: register / get / list
// ---------------------------------------------------------------------------
describe('registry.register', () => {
  it('registers and returns a module', () => {
    const mod = makeModule('mqtt/emqx');
    const result = register(mod);
    expect(result.id).toBe('mqtt/emqx');
  });

  it('throws DUPLICATE_MODULE_ID on second registration with same id', () => {
    register(makeModule('mqtt/emqx'));
    const err = (() => { try { register(makeModule('mqtt/emqx')); } catch (e) { return e; } })() as Error & { code?: string };
    expect(err.code).toBe('DUPLICATE_MODULE_ID');
    expect(err.message).toContain('mqtt/emqx');
  });

  it('throws INVALID_MODULE_ID if module id is malformed', () => {
    const bad = { ...makeModule('mqtt/emqx'), id: 'badid' } as unknown as ProvisioningModule;
    const err = (() => { try { register(bad); } catch (e) { return e; } })() as Error & { code?: string };
    expect(err.code).toBe('INVALID_MODULE_ID');
  });
});

describe('registry.get', () => {
  it('retrieves a registered module', () => {
    const mod = makeModule('mqtt/emqx');
    register(mod);
    expect(get('mqtt/emqx').id).toBe('mqtt/emqx');
  });

  it('throws UNKNOWN_MODULE_ID for an unregistered id', () => {
    const err = (() => { try { get('mqtt/emqx'); } catch (e) { return e; } })() as Error & { code?: string };
    expect(err.code).toBe('UNKNOWN_MODULE_ID');
  });
});

describe('registry.list', () => {
  beforeEach(() => {
    register(makeModule('mqtt/emqx'));
    register(makeModule('mqtt/mosquitto'));
    register(makeModule('kafka/redpanda'));
  });

  it('lists all modules with no filter', () => {
    expect(list().length).toBe(3);
  });

  it('filters by category', () => {
    const mqtt = list({ category: 'mqtt' });
    expect(mqtt.length).toBe(2);
    expect(mqtt.every((m) => m.category === 'mqtt')).toBe(true);
  });

  it('returns empty array for unknown category', () => {
    expect(list({ category: 'storage' })).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// ProjectContext shape: module-specific config stays out of context
// ---------------------------------------------------------------------------
describe('ProjectContext neutrality', () => {
  it('module lifecycle receives context with no broker-specific fields', () => {
    const ctx: import('../context').ProjectContext = {
      orgId: 'org-1',
      projectId: 'proj-1',
      env: 'prod',
      subdomain: 'acme-prod',
      secrets: {
        get: async () => 'secret',
        put: async () => 'arn:aws:secretsmanager:us-east-1:123:secret:foo',
        delete: async () => {},
      },
    };

    // No broker-specific properties are accessible on the type
    expect(ctx.orgId).toBe('org-1');
    expect(ctx.projectId).toBe('proj-1');
    expect(ctx.env).toBe('prod');
    expect(ctx.subdomain).toBe('acme-prod');
    expect((ctx as unknown as Record<string, unknown>)['mqttPort']).toBeUndefined();
    expect((ctx as unknown as Record<string, unknown>)['brokerKind']).toBeUndefined();
  });
});

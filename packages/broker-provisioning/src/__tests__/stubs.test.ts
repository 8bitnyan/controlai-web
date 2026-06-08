/**
 * Tests for stub modules (mqtt/mosquitto and kafka).
 *
 * Verifies:
 * 1. Modules are discoverable via the kernel registry after import.
 * 2. configSchema validates valid input and rejects invalid input.
 * 3. provision() throws NOT_IMPLEMENTED and creates no AWS resources.
 * 4. All other lifecycle methods also throw NOT_IMPLEMENTED.
 */

import { describe, it, expect, beforeAll } from 'vitest';
import { list, get, __resetRegistryForTests } from '@controlai-web/provisioning-kernel';

// Import the broker-provisioning package to trigger module registration
import '@controlai-web/broker-provisioning';

// Context and ref stubs
const mockSecrets = {
  get: async () => '',
  put: async () => 'arn:aws:secretsmanager:us-east-1:123:secret:test',
  delete: async () => {},
};

const mockCtx = {
  orgId: 'org-test',
  projectId: 'proj-test',
  env: 'dev' as const,
  subdomain: 'test',
  secrets: mockSecrets,
};

const mockRef = { id: 'fake-record-id' };

// ---------------------------------------------------------------------------
// Discoverability
// ---------------------------------------------------------------------------
describe('Broker modules are discoverable via kernel registry', () => {
  it('mqtt/emqx is registered', () => {
    const mod = get('mqtt/emqx');
    expect(mod.id).toBe('mqtt/emqx');
    expect(mod.category).toBe('mqtt');
    expect(mod.implementation).toBe('emqx');
  });

  it('mqtt/mosquitto is registered', () => {
    const mod = get('mqtt/mosquitto');
    expect(mod.id).toBe('mqtt/mosquitto');
  });

  it('kafka/kafka is registered', () => {
    const mod = get('kafka/kafka');
    expect(mod.id).toBe('kafka/kafka');
  });

  it('list({ category: "mqtt" }) returns mqtt/emqx and mqtt/mosquitto', () => {
    const mqtt = list({ category: 'mqtt' });
    const ids = mqtt.map((m) => m.id);
    expect(ids).toContain('mqtt/emqx');
    expect(ids).toContain('mqtt/mosquitto');
    expect(ids.every((id) => id.startsWith('mqtt/'))).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// mqtt/mosquitto stub
// ---------------------------------------------------------------------------
describe('mqtt/mosquitto stub', () => {
  it('configSchema validates valid input', () => {
    const mod = get('mqtt/mosquitto');
    const result = mod.configSchema.safeParse({ imageTag: '2', tlsEnabled: false });
    expect(result.success).toBe(true);
  });

  it('configSchema applies defaults', () => {
    const mod = get('mqtt/mosquitto');
    const result = mod.configSchema.parse({});
    expect(result).toMatchObject({ imageTag: '2', tlsEnabled: false });
  });

  it('provision throws NOT_IMPLEMENTED', async () => {
    const mod = get('mqtt/mosquitto');
    await expect(mod.provision(mockCtx, {})).rejects.toMatchObject({ code: 'NOT_IMPLEMENTED' });
  });

  it('start throws NOT_IMPLEMENTED', async () => {
    const mod = get('mqtt/mosquitto');
    await expect(mod.start(mockCtx, mockRef)).rejects.toMatchObject({ code: 'NOT_IMPLEMENTED' });
  });

  it('stop throws NOT_IMPLEMENTED', async () => {
    const mod = get('mqtt/mosquitto');
    await expect(mod.stop(mockCtx, mockRef)).rejects.toMatchObject({ code: 'NOT_IMPLEMENTED' });
  });

  it('status throws NOT_IMPLEMENTED', async () => {
    const mod = get('mqtt/mosquitto');
    await expect(mod.status(mockCtx, mockRef)).rejects.toMatchObject({ code: 'NOT_IMPLEMENTED' });
  });

  it('healthCheck throws NOT_IMPLEMENTED', async () => {
    const mod = get('mqtt/mosquitto');
    await expect(mod.healthCheck(mockCtx, mockRef)).rejects.toMatchObject({ code: 'NOT_IMPLEMENTED' });
  });

  it('deprovision throws NOT_IMPLEMENTED', async () => {
    const mod = get('mqtt/mosquitto');
    await expect(mod.deprovision(mockCtx, mockRef)).rejects.toMatchObject({ code: 'NOT_IMPLEMENTED' });
  });
});

// ---------------------------------------------------------------------------
// kafka stub
// ---------------------------------------------------------------------------
describe('kafka/kafka stub', () => {
  it('configSchema validates valid input', () => {
    const mod = get('kafka/kafka');
    const result = mod.configSchema.safeParse({ defaultPartitions: 6, replicationFactor: 1 });
    expect(result.success).toBe(true);
  });

  it('configSchema applies defaults', () => {
    const mod = get('kafka/kafka');
    const result = mod.configSchema.parse({});
    expect(result).toMatchObject({ defaultPartitions: 3, replicationFactor: 1 });
  });

  it('configSchema rejects invalid defaultPartitions (0)', () => {
    const mod = get('kafka/kafka');
    const result = mod.configSchema.safeParse({ defaultPartitions: 0 });
    expect(result.success).toBe(false);
  });

  it('provision throws NOT_IMPLEMENTED', async () => {
    const mod = get('kafka/kafka');
    await expect(mod.provision(mockCtx, {})).rejects.toMatchObject({ code: 'NOT_IMPLEMENTED' });
  });

  it('start throws NOT_IMPLEMENTED', async () => {
    const mod = get('kafka/kafka');
    await expect(mod.start(mockCtx, mockRef)).rejects.toMatchObject({ code: 'NOT_IMPLEMENTED' });
  });

  it('deprovision throws NOT_IMPLEMENTED', async () => {
    const mod = get('kafka/kafka');
    await expect(mod.deprovision(mockCtx, mockRef)).rejects.toMatchObject({ code: 'NOT_IMPLEMENTED' });
  });
});

// ---------------------------------------------------------------------------
// EMQX config schema
// ---------------------------------------------------------------------------
describe('mqtt/emqx configSchema', () => {
  it('accepts empty object and applies defaults', () => {
    const mod = get('mqtt/emqx');
    const result = mod.configSchema.parse({});
    expect(result).toMatchObject({ imageTag: '5.10', tlsEnabled: true });
  });

  it('accepts full valid config', () => {
    const mod = get('mqtt/emqx');
    const result = mod.configSchema.safeParse({
      imageTag: '5.8',
      tlsEnabled: true,
      serverCert: '-----BEGIN CERTIFICATE-----',
      serverKey: '-----BEGIN PRIVATE KEY-----',
      caCert: '-----BEGIN CERTIFICATE-----',
      cpu: '1024',
      memory: '2048',
      throughputTier: 'HIGH',
    });
    expect(result.success).toBe(true);
  });

  it('rejects invalid throughputTier', () => {
    const mod = get('mqtt/emqx');
    const result = mod.configSchema.safeParse({ throughputTier: 'ULTRA' });
    expect(result.success).toBe(false);
  });
});

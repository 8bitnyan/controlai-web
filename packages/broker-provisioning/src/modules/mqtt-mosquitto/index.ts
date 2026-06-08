/**
 * mqtt/mosquitto provisioning module — STUB.
 *
 * Mosquitto has no REST management API (only static config files),
 * making dynamic auth/ACL management on ECS impractical without a sidecar.
 * This stub is registered so the module catalog is complete; provision() throws NotImplemented.
 *
 * Future work: mqtt/mosquitto implementation tracked separately.
 */

import { z } from 'zod';
import type {
  ProvisioningModule,
  ProjectContext,
  ProvisionRef,
  ProvisionResult,
  StatusResult,
  HealthResult,
} from '@controlai-web/provisioning-kernel';

export const MosquittoConfigSchema = z.object({
  /** Mosquitto image tag */
  imageTag: z.string().default('2'),
  /** Enable TLS listener on 8883 */
  tlsEnabled: z.boolean().default(false),
  /** ECS task CPU units */
  cpu: z.string().default('256'),
  /** ECS task memory in MiB */
  memory: z.string().default('512'),
});

export type MosquittoConfig = z.infer<typeof MosquittoConfigSchema>;

function notImplemented(): never {
  const err = new Error(
    'mqtt/mosquitto provisioning is not yet implemented. ' +
      'Mosquitto requires a sidecar for dynamic auth/ACL management — tracked as a future change.',
  );
  (err as Error & { code?: string }).code = 'NOT_IMPLEMENTED';
  throw err;
}

const MqttMosquittoModule: ProvisioningModule<MosquittoConfig> = {
  id: 'mqtt/mosquitto',
  category: 'mqtt',
  implementation: 'mosquitto',
  displayName: 'Mosquitto (MQTT broker, stub)',
  configSchema: MosquittoConfigSchema,

  async provision(_ctx: ProjectContext, config: MosquittoConfig): Promise<ProvisionResult> {
    // configSchema validates input even though provisioning is not implemented
    MosquittoConfigSchema.parse(config);
    notImplemented();
  },

  async start(_ctx: ProjectContext, _ref: ProvisionRef): Promise<void> {
    notImplemented();
  },

  async stop(_ctx: ProjectContext, _ref: ProvisionRef): Promise<void> {
    notImplemented();
  },

  async status(_ctx: ProjectContext, _ref: ProvisionRef): Promise<StatusResult> {
    notImplemented();
  },

  async healthCheck(_ctx: ProjectContext, _ref: ProvisionRef): Promise<HealthResult> {
    notImplemented();
  },

  async update(_ctx: ProjectContext, _ref: ProvisionRef, config: MosquittoConfig): Promise<ProvisionResult> {
    MosquittoConfigSchema.parse(config);
    notImplemented();
  },

  async deprovision(_ctx: ProjectContext, _ref: ProvisionRef): Promise<void> {
    notImplemented();
  },
};

export default MqttMosquittoModule;

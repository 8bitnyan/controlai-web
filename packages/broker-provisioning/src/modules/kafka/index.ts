/**
 * kafka provisioning module — STUB.
 *
 * Kafka requires `advertised.listeners` to be configured with the final externally-reachable
 * address before the broker starts. On dynamic ECS with auto-assigned ports this is non-trivial
 * and requires either a fixed port mapping or an SNI-routing proxy. Out of scope for this change.
 *
 * This stub is registered so the module catalog is complete; provision() throws NotImplemented.
 *
 * Future work: kafka implementation tracked separately.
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

export const KafkaConfigSchema = z.object({
  /** Kafka / Redpanda image tag */
  imageTag: z.string().default('latest'),
  /** Number of partitions per topic (advisory) */
  defaultPartitions: z.number().int().positive().default(3),
  /** Replication factor (advisory, irrelevant for single-node) */
  replicationFactor: z.number().int().positive().default(1),
  /** ECS task CPU units */
  cpu: z.string().default('1024'),
  /** ECS task memory in MiB */
  memory: z.string().default('2048'),
});

export type KafkaConfig = z.infer<typeof KafkaConfigSchema>;

function notImplemented(): never {
  const err = new Error(
    'kafka provisioning is not yet implemented. ' +
      'The advertised.listeners/dynamic-port challenge on ECS is tracked as a future change.',
  );
  (err as Error & { code?: string }).code = 'NOT_IMPLEMENTED';
  throw err;
}

const KafkaModule: ProvisioningModule<KafkaConfig> = {
  id: 'kafka/kafka',
  category: 'kafka',
  implementation: 'kafka',
  displayName: 'Kafka (stub)',
  configSchema: KafkaConfigSchema,

  async provision(_ctx: ProjectContext, config: KafkaConfig): Promise<ProvisionResult> {
    KafkaConfigSchema.parse(config);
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

  async update(_ctx: ProjectContext, _ref: ProvisionRef, config: KafkaConfig): Promise<ProvisionResult> {
    KafkaConfigSchema.parse(config);
    notImplemented();
  },

  async deprovision(_ctx: ProjectContext, _ref: ProvisionRef): Promise<void> {
    notImplemented();
  },
};

export default KafkaModule;

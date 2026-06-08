/**
 * @controlai-web/provisioning-kernel
 *
 * Capability-neutral provisioning contract for the modular node architecture.
 * Broker, device, storage, and ingest modules all depend on this package.
 * This package MUST NOT import anything capability-specific.
 */

// Context
export type { ProjectContext, SecretResolver } from './context';

// Module interface + result types
export type {
  ProvisioningModule,
  ProvisionRef,
  ProvisionResult,
  StatusResult,
  HealthResult,
} from './module';

// Module id schema helpers
export { parseModuleId, isValidModuleId } from './schema';
export type { ParsedModuleId } from './schema';

// Registry
export { register, get, list, __resetRegistryForTests } from './registry';
export type { ListOptions } from './registry';

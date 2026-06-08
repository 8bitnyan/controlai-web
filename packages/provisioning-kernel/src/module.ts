import type { z } from 'zod';
import type { ProjectContext } from './context';

/**
 * Persisted handle returned after a successful `provision` call.
 * Stored in the database and passed back to subsequent lifecycle methods.
 */
export interface ProvisionRef {
  /** The database row id of the persisted provisioning record (e.g. ProvisionedBroker.id). */
  id: string;
}

/**
 * Runtime handles returned from `provision`.
 * Callers persist these into their module-specific DB record.
 */
export interface ProvisionResult {
  /**
   * The database record ID of the persisted provisioning record (e.g. ProvisionedBroker.id).
   * Callers MUST capture and store this ID — it is the stable reference for all subsequent
   * lifecycle operations (start/stop/status/healthCheck/update/deprovision).
   */
  recordId?: string;
  /** ECS service name (or equivalent cloud resource identifier) */
  ecsServiceName?: string;
  /** ECS task ARN (or equivalent) */
  ecsTaskArn?: string;
  /** Public endpoint hostname for the provisioned resource */
  endpointHost?: string;
  /** Primary plain-text port */
  primaryPort?: number;
  /** TLS-secured port */
  tlsPort?: number;
  /** NLB target group ARN */
  nlbTargetGroupArn?: string;
  /** Secrets Manager secret ARN holding sensitive material */
  secretArn?: string;
  /** Free-form map for module-specific handles not covered by the fields above */
  handles?: Record<string, string>;
}

/**
 * Aggregated status of a provisioned resource.
 */
export interface StatusResult {
  /** Coarse lifecycle state */
  state: 'provisioning' | 'running' | 'stopped' | 'failed' | 'deprovisioning' | 'deleted' | 'unknown';
  /** Human-readable message (optional) */
  message?: string;
  /** Raw underlying provider status (e.g. ECS lastStatus) */
  raw?: unknown;
}

/**
 * Health probe result.
 */
export interface HealthResult {
  /** Whether the resource responded healthily */
  healthy: boolean;
  /** Latency in ms (optional) */
  latencyMs?: number;
  /** Raw response or error detail */
  detail?: unknown;
}

/**
 * The capability-neutral provisioning module contract.
 * All future capability modules (broker, device, storage, ingest) MUST implement this interface.
 *
 * @typeParam TConfig - Module-specific configuration type validated by `configSchema`.
 */
export interface ProvisioningModule<TConfig = unknown> {
  /** Full namespaced id: `"<category>/<implementation>"` (e.g. `"mqtt/emqx"`). */
  readonly id: string;

  /** Category component of the id (e.g. `"mqtt"`). */
  readonly category: string;

  /** Implementation component of the id (e.g. `"emqx"`). */
  readonly implementation: string;

  /** Human-readable display name for UI / listings. */
  readonly displayName: string;

  /** Zod schema for validating module-specific configuration. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  readonly configSchema: z.ZodType<TConfig, z.ZodTypeDef, any>;

  /**
   * Allocate cloud resources for this capability.
   * Returns runtime handles that the caller MUST persist (e.g. into ProvisionedBroker).
   */
  provision(ctx: ProjectContext, config: TConfig): Promise<ProvisionResult>;

  /**
   * Start / resume a previously provisioned resource (e.g. scale service to 1).
   */
  start(ctx: ProjectContext, ref: ProvisionRef): Promise<void>;

  /**
   * Stop / pause a provisioned resource without deleting persistent state (e.g. scale to 0).
   */
  stop(ctx: ProjectContext, ref: ProvisionRef): Promise<void>;

  /**
   * Return the current lifecycle state of the resource.
   */
  status(ctx: ProjectContext, ref: ProvisionRef): Promise<StatusResult>;

  /**
   * Probe the resource for liveness / readiness.
   */
  healthCheck(ctx: ProjectContext, ref: ProvisionRef): Promise<HealthResult>;

  /**
   * Apply a configuration change to an already-running resource.
   * Returns updated handles (in case e.g. a task def revision changed).
   */
  update(ctx: ProjectContext, ref: ProvisionRef, config: TConfig): Promise<ProvisionResult>;

  /**
   * Permanently delete all cloud resources associated with the provisioned ref.
   * After this call the `ProvisionRef` should be considered invalid.
   */
  deprovision(ctx: ProjectContext, ref: ProvisionRef): Promise<void>;
}

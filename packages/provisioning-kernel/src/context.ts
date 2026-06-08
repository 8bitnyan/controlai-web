/**
 * Capability-neutral project context passed to every module lifecycle method.
 * No broker-, device-, or storage-specific fields may be added here.
 * Module-specific configuration must be carried in the module's validated `config`.
 */

export interface SecretResolver {
  /**
   * Retrieve a secret value by its Secrets Manager ARN or name.
   * Returns the plaintext string; callers must handle rotation / caching.
   */
  get(secretId: string): Promise<string>;

  /**
   * Store or update a secret. Returns the new ARN.
   */
  put(secretId: string, value: string, kmsKeyId?: string): Promise<string>;

  /**
   * Delete a secret (force-deletes without recovery window by default).
   */
  delete(secretId: string): Promise<void>;
}

export interface ProjectContext {
  /** Organization identifier */
  readonly orgId: string;

  /** Project identifier */
  readonly projectId: string;

  /** Deployment environment */
  readonly env: 'prod' | 'staging' | 'dev';

  /**
   * Subdomain component used for endpoint naming
   * (e.g. `acme-prod` → broker MQTT endpoint `acme-prod.mqtt.example.com`).
   */
  readonly subdomain: string;

  /**
   * Free-form resource hints bag. Modules interpret keys they understand
   * (e.g. `throughputTier`, `retentionPeriod`) and ignore the rest,
   * avoiding leaking module-specific fields into the shared interface.
   */
  readonly resourceHints?: Record<string, unknown>;

  /** KMS-backed Secrets Manager resolver for credential injection. */
  readonly secrets: SecretResolver;
}

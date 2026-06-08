import type { ProvisioningModule } from './module';
import { parseModuleId } from './schema';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const registry = new Map<string, ProvisioningModule<any>>();
const registrationCallSite = new Map<string, string>();

function captureCaller(): string {
  const stack = new Error().stack ?? '';
  const lines = stack.split('\n');
  return lines[3]?.trim() ?? '<unknown>';
}

/**
 * Register a provisioning module with the kernel.
 *
 * @throws {Error} with code `DUPLICATE_MODULE_ID` if an id is already registered.
 * @throws {Error} with code `INVALID_MODULE_ID` if the module id does not match the id convention.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function register<T = unknown>(module: ProvisioningModule<T>): ProvisioningModule<T> {
  // Validates format — throws INVALID_MODULE_ID if malformed
  parseModuleId(module.id);

  if (registry.has(module.id)) {
    const err = new Error(
      `Duplicate provisioning module id: "${module.id}". First registered at: ${registrationCallSite.get(module.id) ?? '<unknown>'}`,
    );
    (err as Error & { code?: string }).code = 'DUPLICATE_MODULE_ID';
    throw err;
  }

  registry.set(module.id, module);
  registrationCallSite.set(module.id, captureCaller());
  return module;
}

/**
 * Retrieve a registered module by its namespaced id.
 *
 * @throws {Error} with code `UNKNOWN_MODULE_ID` if no module with that id is registered.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function get<T = unknown>(id: string): ProvisioningModule<T> {
  const mod = registry.get(id);
  if (!mod) {
    const err = new Error(`Unknown provisioning module id: "${id}"`);
    (err as Error & { code?: string }).code = 'UNKNOWN_MODULE_ID';
    throw err;
  }
  return mod as ProvisioningModule<T>;
}

export interface ListOptions {
  /** Filter to a specific category (e.g. `"mqtt"`). Returns all categories if omitted. */
  category?: string;
}

/**
 * List all registered modules, optionally filtered by category.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function list(opts?: ListOptions): ProvisioningModule<any>[] {
  const all = Array.from(registry.values());
  if (!opts?.category) return all;
  const cat = opts.category;
  return all.filter((m) => m.category === cat);
}

/**
 * @internal Test-only: reset the registry between tests.
 * Do NOT call in production code.
 */
export function __resetRegistryForTests(): void {
  registry.clear();
  registrationCallSite.clear();
}

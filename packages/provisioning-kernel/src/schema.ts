/**
 * Module id convention: `"<category>/<implementation>"`
 * e.g. `"mqtt/emqx"`, `"kafka/redpanda"`, `"storage/s3"`
 *
 * Both segments must be lowercase alphanumeric + hyphens, starting with a letter.
 */
const MODULE_ID_REGEX = /^[a-z][a-z0-9-]*\/[a-z][a-z0-9-]*$/;

export interface ParsedModuleId {
  category: string;
  implementation: string;
}

/**
 * Parse a module id into its `category` and `implementation` components.
 *
 * @throws {Error} with code `INVALID_MODULE_ID` if the id does not match the required pattern.
 */
export function parseModuleId(id: string): ParsedModuleId {
  if (!MODULE_ID_REGEX.test(id)) {
    const err = new Error(
      `Invalid module id: "${id}". Expected format: "<category>/<implementation>" matching ${MODULE_ID_REGEX.source}`,
    );
    (err as Error & { code?: string }).code = 'INVALID_MODULE_ID';
    throw err;
  }
  const slashIdx = id.indexOf('/');
  return {
    category: id.slice(0, slashIdx),
    implementation: id.slice(slashIdx + 1),
  };
}

/**
 * Return `true` if the string is a valid module id (non-throwing).
 */
export function isValidModuleId(id: string): boolean {
  return MODULE_ID_REGEX.test(id);
}

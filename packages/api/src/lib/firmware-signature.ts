import { createHash } from 'node:crypto';

/**
 * Normalizes a firmware type code for signature computation.
 * Steps: uppercase → trim → strip a single trailing version suffix (`_V\d+` or `-V\d+`).
 * Examples: 'modules_main_v1 ' → 'MODULES_MAIN', 'MODULES_INCLINO-V2' → 'MODULES_INCLINO'.
 */
export function normalizeFirmwareCode(code: string): string {
  return code.trim().toUpperCase().replace(/[_-]V\d+$/, '');
}

/**
 * Computes a 16-char lowercase hex signature for a firmware code + category pair.
 * Idempotent: version-suffixed codes hash identically to their normalized base.
 */
export function firmwareSignatureHash(code: string, category: string): string {
  const normalized = normalizeFirmwareCode(code);
  return createHash('sha256')
    .update(`${normalized}:${category}`)
    .digest('hex')
    .slice(0, 16);
}

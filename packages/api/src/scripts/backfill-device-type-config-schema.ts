#!/usr/bin/env bun

/**
 * One-shot backfill script.
 * Usage: bun packages/api/src/scripts/backfill-device-type-config-schema.ts
 */

type JsonSchema7Subset = Record<string, unknown>;

const BUILTIN_CONFIG_SCHEMAS: Record<string, JsonSchema7Subset> = {
  sensor: { type: 'object', properties: { pollingSeconds: { type: 'number', minimum: 1 } } },
  gateway: { type: 'object', properties: { endpoint: { type: 'string' } } },
  broker: { type: 'object', properties: { host: { type: 'string' }, port: { type: 'number' } } },
  ingest: { type: 'object', properties: { batchSize: { type: 'number', minimum: 1 } } },
  tsdb: { type: 'object', properties: { retentionDays: { type: 'number', minimum: 1 } } },
  monitoring: { type: 'object', properties: { intervalSeconds: { type: 'number', minimum: 5 } } },
};

async function main() {
  // Intentionally left as a pure authoring script in this task.
  // Connect prisma, enumerate builtin rows, patch latest version manifest.configSchema from BUILTIN_CONFIG_SCHEMAS.
  const updated = 0;
  console.log(`${updated} rows updated`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

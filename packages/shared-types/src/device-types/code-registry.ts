import { DeviceType, DeviceTypeSchema } from './schema';

const codeRegistry = new Map<string, DeviceType>();
const registrationCallSite = new Map<string, string>();

function captureCaller(): string {
  const stack = new Error().stack ?? '';
  const lines = stack.split('\n');
  return (
    lines.find((line) => !line.includes('/device-types/code-registry.ts') && !line.includes('/device-types/registry.ts') && line.trim().startsWith('at '))?.trim()
    ?? lines[3]?.trim()
    ?? '<unknown>'
  );
}

export function registerDeviceType(manifest: unknown): void {
  const parsed = DeviceTypeSchema.parse(manifest);
  if (codeRegistry.has(parsed.id)) {
    throw new Error(`Duplicate device-type id: ${parsed.id}. First registration: ${registrationCallSite.get(parsed.id)}`);
  }
  codeRegistry.set(parsed.id, parsed);
  registrationCallSite.set(parsed.id, captureCaller());
}

export function listDeviceTypesFromCode(): DeviceType[] {
  return Array.from(codeRegistry.values());
}

export function __resetCodeRegistryForTests(): void {
  codeRegistry.clear();
  registrationCallSite.clear();
}

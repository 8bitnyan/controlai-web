import { DeviceType } from './schema';
import { __resetCodeRegistryForTests, listDeviceTypesFromCode, registerDeviceType as registerCodeDeviceType } from './code-registry';
import { assertKnownDeviceType, clearRuntimeRegistry, getDeviceType, injectImplicitPipelinePorts, listDeviceTypes, registerRuntimeDeviceType, seedRuntimeFromCode } from './runtime-registry';

export type ConnectionValidationResult =
  | { ok: true }
  | { ok: false; code: 'UNKNOWN_DEVICE_TYPE' | 'INVALID_CATEGORY_PAIR' | 'PROTOCOL_MISMATCH' | 'CAPACITY_EXCEEDED' | 'TAG_MISMATCH' | 'DIRECTION_MISMATCH'; reason: string };

function validateConnectionViaTags(input: {
  sourceId: string;
  sourcePortId?: string;
  sourceCurrentChildren: number;
  targetId: string;
  targetPortId?: string;
  targetCurrentParents: number;
}): ConnectionValidationResult {
  const source = getDeviceType(input.sourceId);
  const target = getDeviceType(input.targetId);
  if (!source || !target) {
    return { ok: false, code: 'UNKNOWN_DEVICE_TYPE', reason: `Unknown device type in connection: source=${input.sourceId}, target=${input.targetId}` };
  }

  const directionOk = (sourceDirection: 'in' | 'out' | 'bidir', targetDirection: 'in' | 'out' | 'bidir') =>
    (sourceDirection === 'out' && targetDirection === 'in')
    || (sourceDirection === 'bidir' && ['in', 'out', 'bidir'].includes(targetDirection))
    || (targetDirection === 'bidir' && ['in', 'out'].includes(sourceDirection));

  const sourcePorts = input.sourcePortId ? source.ports.filter((p) => p.id === input.sourcePortId) : source.ports;
  const targetPorts = input.targetPortId ? target.ports.filter((p) => p.id === input.targetPortId) : target.ports;

  const canMatch = (sourcePort: DeviceType['ports'][number], targetPort: DeviceType['ports'][number]) => {
    if (!directionOk(sourcePort.direction, targetPort.direction)) return { ok: false as const, reason: 'direction' };
    const sourceProvides = sourcePort.provides;
    const targetAccepts = targetPort.accepts;
    const hasTagMatch = sourceProvides.includes('*') || targetAccepts.includes('*') || sourceProvides.some((tag) => targetAccepts.includes(tag));
    if (!hasTagMatch) return { ok: false as const, reason: 'tag' };
    if (input.sourceCurrentChildren + 1 > sourcePort.maxCount || input.targetCurrentParents + 1 > targetPort.maxCount) return { ok: false as const, reason: 'capacity' };
    return { ok: true as const };
  };

  if (sourcePorts.length === 0 || targetPorts.length === 0) {
    return { ok: false, code: 'PROTOCOL_MISMATCH', reason: 'Specified source/target port was not found' };
  }

  let sawDirectionMismatch = false;
  let sawCapacityExceeded = false;
  let sawTagMismatch = false;
  for (const sp of sourcePorts) {
    for (const tp of targetPorts) {
      const result = canMatch(sp, tp);
      if (result.ok) return { ok: true };
      if (result.reason === 'direction') sawDirectionMismatch = true;
      if (result.reason === 'capacity') sawCapacityExceeded = true;
      if (result.reason === 'tag') sawTagMismatch = true;
    }
  }

  if (sawCapacityExceeded) {
    return { ok: false, code: 'CAPACITY_EXCEEDED', reason: 'Port capacity exceeded' };
  }
  if (sawDirectionMismatch && input.targetPortId) {
    return { ok: false, code: 'DIRECTION_MISMATCH', reason: 'Illegal direction pairing' };
  }
  if (input.targetPortId) {
    return { ok: false, code: sawTagMismatch ? 'TAG_MISMATCH' : 'PROTOCOL_MISMATCH', reason: 'Target port does not accept source tags/protocols' };
  }
  return { ok: false, code: 'INVALID_CATEGORY_PAIR', reason: `No shared tags between ${source.id} and ${target.id}` };
}

export function validateConnection(input: {
  sourceId: string;
  sourcePortId?: string;
  sourceCurrentChildren: number;
  targetId: string;
  targetPortId?: string;
  targetCurrentParents: number;
}): ConnectionValidationResult {
  return validateConnectionViaTags(input);
}

export function registerDeviceType(manifest: unknown): void {
  registerCodeDeviceType(manifest);
  const last = listDeviceTypesFromCode().at(-1);
  if (last) registerRuntimeDeviceType(injectImplicitPipelinePorts(last));
}

/** test-only helper */
export function __resetRegistryForTests(): void {
  clearRuntimeRegistry();
  __resetCodeRegistryForTests();
}

/**
 * Resolve a firmware type code (the `type` field in `IncomingDevice.lastPayloadSnippet`)
 * to a device-type ID via the device-type registry's `firmwareTypeIds` arrays.
 *
 * Searches **all** categories (sensor + gateway + …) so that both sensor boards and
 * gateway boards can be matched from a single helper. Returns `null` when no registered
 * manifest claims the code (or when code is null/empty).
 *
 * Extracted from the private copy in `registration-matcher.ts` and the inline version
 * in `device-tree.tsx` so both can share identical logic.
 */
export function firmwareToDeviceTypeId(firmwareTypeCode: string | null | undefined): string | null {
  if (!firmwareTypeCode) return null;
  const candidates = listDeviceTypes()
    .filter((m) => m.firmwareTypeIds.includes(firmwareTypeCode))
    .map((m) => m.id)
    .sort();
  if (candidates.length === 0) return null;
  if (candidates.length > 1) {
    console.warn({ event: 'firmware-type-multiclaim', firmwareTypeCode, candidates });
  }
  return candidates[0] ?? null;
}

export { getDeviceType, listDeviceTypes, assertKnownDeviceType, injectImplicitPipelinePorts, seedRuntimeFromCode };

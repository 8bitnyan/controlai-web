import { DeviceType } from './schema';
import { __resetCodeRegistryForTests, listDeviceTypesFromCode, registerDeviceType as registerCodeDeviceType } from './code-registry';
import { assertKnownDeviceType, clearRuntimeRegistry, getDeviceType, injectImplicitPipelinePorts, listDeviceTypes, registerRuntimeDeviceType, seedRuntimeFromCode } from './runtime-registry';
import { isAdjacentCategory } from './category-adjacency';

export type ConnectionValidationResult =
  | { ok: true }
  | { ok: false; code: 'UNKNOWN_DEVICE_TYPE' | 'INVALID_CATEGORY_PAIR' | 'PROTOCOL_MISMATCH' | 'CAPACITY_EXCEEDED' | 'DIRECTION_MISMATCH'; reason: string };

/**
 * Validates a canvas connection by CATEGORY ADJACENCY (the hardware pipeline)
 * plus port direction and capacity. The signal format is uniform across the
 * pipeline (RS485 sensor↔gateway; uniform format gateway↔ingest regardless of
 * transport), so per-port protocol/tag matching is intentionally NOT applied.
 */
function validateConnectionByCategory(input: {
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

  if (!isAdjacentCategory(source.category, target.category)) {
    return { ok: false, code: 'INVALID_CATEGORY_PAIR', reason: `${source.category} cannot connect to ${target.category}` };
  }

  const directionOk = (sourceDirection: 'in' | 'out' | 'bidir', targetDirection: 'in' | 'out' | 'bidir') =>
    (sourceDirection === 'out' && targetDirection === 'in')
    || (sourceDirection === 'bidir' && ['in', 'out', 'bidir'].includes(targetDirection))
    || (targetDirection === 'bidir' && ['in', 'out'].includes(sourceDirection));

  const sourcePorts = input.sourcePortId ? source.ports.filter((p) => p.id === input.sourcePortId) : source.ports;
  const targetPorts = input.targetPortId ? target.ports.filter((p) => p.id === input.targetPortId) : target.ports;

  if (sourcePorts.length === 0 || targetPorts.length === 0) {
    return { ok: false, code: 'PROTOCOL_MISMATCH', reason: 'Specified source/target port was not found' };
  }

  const canMatch = (sourcePort: DeviceType['ports'][number], targetPort: DeviceType['ports'][number]) => {
    if (!directionOk(sourcePort.direction, targetPort.direction)) return { ok: false as const, reason: 'direction' };
    if (input.sourceCurrentChildren + 1 > sourcePort.maxCount || input.targetCurrentParents + 1 > targetPort.maxCount) return { ok: false as const, reason: 'capacity' };
    return { ok: true as const };
  };

  let sawDirectionMismatch = false;
  let sawCapacityExceeded = false;
  for (const sp of sourcePorts) {
    for (const tp of targetPorts) {
      const result = canMatch(sp, tp);
      if (result.ok) return { ok: true };
      if (result.reason === 'direction') sawDirectionMismatch = true;
      if (result.reason === 'capacity') sawCapacityExceeded = true;
    }
  }

  if (sawCapacityExceeded) {
    return { ok: false, code: 'CAPACITY_EXCEEDED', reason: 'Port capacity exceeded' };
  }
  if (sawDirectionMismatch) {
    return { ok: false, code: 'DIRECTION_MISMATCH', reason: 'Illegal direction pairing' };
  }
  return { ok: false, code: 'PROTOCOL_MISMATCH', reason: 'No compatible ports between source and target' };
}

export function validateConnection(input: {
  sourceId: string;
  sourcePortId?: string;
  sourceCurrentChildren: number;
  targetId: string;
  targetPortId?: string;
  targetCurrentParents: number;
}): ConnectionValidationResult {
  return validateConnectionByCategory(input);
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

export { getDeviceType, listDeviceTypes, assertKnownDeviceType, injectImplicitPipelinePorts, seedRuntimeFromCode, registerRuntimeDeviceType };

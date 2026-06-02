type Port = {
  id: string;
  direction: 'in' | 'out' | 'bidir';
  maxCount: number;
  accepts?: string[];
  provides?: string[];
};

type Manifest = {
  category: string;
  ports: Port[];
};

export type DeviceTypeDiffIssue = {
  kind:
    | 'port_removed'
    | 'direction_flipped'
    | 'accepts_narrowed'
    | 'provides_narrowed'
    | 'capacity_reduced'
    | 'category_changed';
  portId?: string;
  detail: string;
};

export function diffManifest(oldManifest: Manifest | null, newManifest: Manifest, currentVersion?: string) {
  if (!oldManifest || !currentVersion) {
    return { isBreaking: false, issues: [] as DeviceTypeDiffIssue[], nextVersion: '1.0' };
  }

  const issues: DeviceTypeDiffIssue[] = [];
  const newPortsById = new Map(newManifest.ports.map((port) => [port.id, port]));

  for (const oldPort of oldManifest.ports) {
    const newPort = newPortsById.get(oldPort.id);
    if (!newPort) {
      issues.push({ kind: 'port_removed', portId: oldPort.id, detail: `Port '${oldPort.id}' was removed` });
      continue;
    }
    if (oldPort.direction !== newPort.direction) {
      issues.push({ kind: 'direction_flipped', portId: oldPort.id, detail: `Port '${oldPort.id}' direction changed` });
    }
    if (!isSuperset(newPort.accepts ?? [], oldPort.accepts ?? [])) {
      issues.push({ kind: 'accepts_narrowed', portId: oldPort.id, detail: `Port '${oldPort.id}' accepts narrowed` });
    }
    if (!isSuperset(newPort.provides ?? [], oldPort.provides ?? [])) {
      issues.push({ kind: 'provides_narrowed', portId: oldPort.id, detail: `Port '${oldPort.id}' provides narrowed` });
    }
    if (newPort.maxCount < oldPort.maxCount) {
      issues.push({ kind: 'capacity_reduced', portId: oldPort.id, detail: `Port '${oldPort.id}' maxCount reduced` });
    }
  }

  if (oldManifest.category !== newManifest.category) {
    issues.push({ kind: 'category_changed', detail: 'Device category changed' });
  }

  const isBreaking = issues.length > 0;
  return { isBreaking, issues, nextVersion: bumpVersion(currentVersion, isBreaking) };
}

function isSuperset(candidate: string[], baseline: string[]) {
  const candidateSet = new Set(candidate);
  return baseline.every((item) => candidateSet.has(item));
}

function bumpVersion(version: string, isBreaking: boolean) {
  const [majorRaw = '', minorRaw = ''] = version.split('.');
  const major = Number.parseInt(majorRaw, 10);
  const minor = Number.parseInt(minorRaw, 10);
  if (!Number.isFinite(major) || !Number.isFinite(minor) || major < 0 || minor < 0) {
    return '1.0';
  }
  if (isBreaking) {
    return `${major + 1}.0`;
  }
  return `${major}.${minor + 1}`;
}

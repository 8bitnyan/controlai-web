import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Node } from '@xyflow/react';

vi.mock('@controlai-web/shared-types', () => ({
  assertKnownDeviceType: vi.fn(),
  defaultNodeData: (id: string) => ({ deviceTypeId: id, label: id }),
  getDeviceType: (id: string) => ({ id, category: 'sensor', currentVersion: id === 'new-type' ? '2.0' : '1.0' }),
}));

import { useCanvasStore } from '../canvas-store';

describe('canvas-store deviceTypeVersion stamping', () => {
  beforeEach(() => {
    useCanvasStore.setState({
      nodes: [],
      edges: [],
      past: [],
      future: [],
      isDirty: false,
      lastSaved: null,
      sseStatus: 'disconnected',
      nodeDevices: new Map(),
      canUndo: false,
      canRedo: false,
    });
  });

  it('addNode stamps current device type version', () => {
    useCanvasStore.getState().addNode('type-a', { x: 0, y: 0 });
    const node = useCanvasStore.getState().nodes[0]!;
    expect((node.data as { deviceTypeVersion?: string }).deviceTypeVersion).toBe('1.0');
  });

  it('replaceDeviceType updates stamped version', () => {
    useCanvasStore.getState().addNode('type-a', { x: 0, y: 0 });
    const nodeId = useCanvasStore.getState().nodes[0]!.id;
    useCanvasStore.getState().replaceDeviceType(nodeId, 'new-type');
    const node = useCanvasStore.getState().nodes[0]!;
    expect((node.data as { deviceTypeVersion?: string }).deviceTypeVersion).toBe('2.0');
  });

  it('loadConfig preserves existing deviceTypeVersion', () => {
    const nodes = [
      {
        id: 'n1',
        type: 'sensor',
        position: { x: 0, y: 0 },
        data: { deviceTypeId: 'type-a', deviceTypeVersion: '9.9' },
      },
    ] as Node[];
    useCanvasStore.getState().loadConfig(nodes, []);
    const node = useCanvasStore.getState().nodes[0]!;
    expect((node.data as { deviceTypeVersion?: string }).deviceTypeVersion).toBe('9.9');
  });
});

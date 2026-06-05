import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useCanvasStore } from '../canvas-store';

// Mock parsePayloadTopology so the test is decoupled from the API package's
// firmware-type registry while still exercising the full store action logic.
vi.mock('../../../../packages/api/src/lib/payload-topology', () => ({
  parsePayloadTopology: vi.fn(),
}));

import { parsePayloadTopology } from '../../../../packages/api/src/lib/payload-topology';

const mockedParse = vi.mocked(parsePayloadTopology);

describe('canvas-store createNodesFromPayload', () => {
  beforeEach(() => {
    useCanvasStore.setState({
      nodes: [],
      edges: [],
      past: [],
      future: [],
      isDirty: false,
      canUndo: false,
      canRedo: false,
    });

    vi.spyOn(crypto, 'randomUUID')
      .mockReturnValueOnce('gateway-uuid')
      .mockReturnValueOnce('child-uuid-1')
      .mockReturnValueOnce('child-uuid-2');
  });

  it('creates 1 gateway node + 2 child nodes + 2 edges from a representative payload', () => {
    // Return a topology with a broker gateway and two sensor children, using
    // real device type ids that are always registered in the shared-types
    // manifests (exercised by canvas-store-insert.spec.ts as well).
    mockedParse.mockReturnValueOnce({
      gateway: {
        idHex: 'AABBCCDDEEFF001122334455',
        firmwareTypeCode: 'DAEJAK_MAIN',
        deviceTypeId: 'core-generic-broker',
        label: 'DAEJAK_MAIN',
      },
      children: [
        {
          idHex: '001122334455AABBCCDDEEFF',
          firmwareTypeCode: 'DAEJAK_VM',
          deviceTypeId: 'core-generic-sensor',
          label: 'DAEJAK_VM',
        },
        {
          idHex: '112233445566AABBCCDDEEFF',
          firmwareTypeCode: 'MODULES_VM',
          deviceTypeId: 'core-generic-sensor',
          label: 'MODULES_VM',
        },
      ],
    });

    const gatewayPosition = { x: 100, y: 200 };
    const { createNodesFromPayload } = useCanvasStore.getState();
    const result = createNodesFromPayload({}, gatewayPosition);

    expect(result.gatewayNodeId).toBe('gateway-uuid');
    expect(result.childNodeIds).toEqual(['child-uuid-1', 'child-uuid-2']);

    const state = useCanvasStore.getState();

    // 1 gateway + 2 children
    expect(state.nodes).toHaveLength(3);
    expect(state.edges).toHaveLength(2);

    // Gateway node
    const gatewayNode = state.nodes.find((n) => n.id === 'gateway-uuid');
    expect(gatewayNode).toBeDefined();
    expect((gatewayNode?.data as { label?: string }).label).toBe('DAEJAK_MAIN');

    // Child nodes placed to the LEFT of the gateway (x < gateway x),
    // stacked vertically and centered (n=2 children, offset ±40 from gateway y).
    const child1 = state.nodes.find((n) => n.id === 'child-uuid-1');
    expect(child1).toBeDefined();
    // x = 100 - 250 = -150;  y = 200 + (0 - 0.5) * 80 = 160
    expect(child1?.position).toEqual({ x: -150, y: 160 });
    expect((child1?.data as { label?: string }).label).toBe('DAEJAK_VM');
    // Explicit RS-485 ownership on every child
    expect((child1?.data as { rs485ParentCanvasNodeId?: string }).rs485ParentCanvasNodeId).toBe(
      'gateway-uuid',
    );

    const child2 = state.nodes.find((n) => n.id === 'child-uuid-2');
    expect(child2).toBeDefined();
    // x = 100 - 250 = -150;  y = 200 + (1 - 0.5) * 80 = 240
    expect(child2?.position).toEqual({ x: -150, y: 240 });
    expect((child2?.data as { label?: string }).label).toBe('MODULES_VM');
    expect((child2?.data as { rs485ParentCanvasNodeId?: string }).rs485ParentCanvasNodeId).toBe(
      'gateway-uuid',
    );

    // Gateway has NO rs485ParentCanvasNodeId
    expect(
      (gatewayNode?.data as { rs485ParentCanvasNodeId?: string }).rs485ParentCanvasNodeId,
    ).toBeUndefined();

    // Edges flow in data direction: sensor (source) → gateway (target)
    expect(state.edges.map((e) => ({ source: e.source, target: e.target }))).toEqual([
      { source: 'child-uuid-1', target: 'gateway-uuid' },
      { source: 'child-uuid-2', target: 'gateway-uuid' },
    ]);

    // Store is dirty with a single history entry (atomic operation)
    expect(state.isDirty).toBe(true);
    expect(state.past).toHaveLength(1);
  });

  it('skips children whose deviceTypeId is null', () => {
    mockedParse.mockReturnValueOnce({
      gateway: {
        idHex: 'AABBCCDDEEFF001122334455',
        firmwareTypeCode: 'DAEJAK_MAIN',
        deviceTypeId: 'core-generic-broker',
        label: 'DAEJAK_MAIN',
      },
      children: [
        {
          idHex: '001122334455AABBCCDDEEFF',
          firmwareTypeCode: 'UNKNOWN_FIRMWARE',
          deviceTypeId: null,
          label: 'UNKNOWN_FIRMWARE',
        },
        {
          idHex: '112233445566AABBCCDDEEFF',
          firmwareTypeCode: 'DAEJAK_VM',
          deviceTypeId: 'core-generic-sensor',
          label: 'DAEJAK_VM',
        },
      ],
    });

    const { createNodesFromPayload } = useCanvasStore.getState();
    const result = createNodesFromPayload({}, { x: 0, y: 0 });

    const state = useCanvasStore.getState();
    // 1 gateway + 1 known child (null-deviceTypeId child skipped)
    expect(state.nodes).toHaveLength(2);
    expect(state.edges).toHaveLength(1);
    expect(result.childNodeIds).toHaveLength(1);
  });

  it('creates an orphan gateway node when gateway deviceTypeId is null', () => {
    mockedParse.mockReturnValueOnce({
      gateway: {
        idHex: null,
        firmwareTypeCode: null,
        deviceTypeId: null,
        label: 'Gateway',
      },
      children: [],
    });

    const { createNodesFromPayload } = useCanvasStore.getState();
    const result = createNodesFromPayload({}, { x: 50, y: 50 });

    const state = useCanvasStore.getState();
    expect(state.nodes).toHaveLength(1);
    expect(state.edges).toHaveLength(0);
    expect(result.childNodeIds).toHaveLength(0);

    const gatewayNode = state.nodes[0];
    expect(gatewayNode?.id).toBe('gateway-uuid');
    expect(gatewayNode?.type).toBe('orphan');
    expect((gatewayNode?.data as { __orphan?: boolean }).__orphan).toBe(true);
  });
});

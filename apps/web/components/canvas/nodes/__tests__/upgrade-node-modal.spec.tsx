import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { UpgradeNodeModal } from '../upgrade-node-modal';

const updateNodeData = vi.fn();
const setEdges = vi.fn();
const markDirty = vi.fn();
const state = {
  nodes: [{ id: 'n1', data: { deviceTypeId: 'dt-1' } }, { id: 'n2', data: { deviceTypeId: 'dt-1' } }],
  edges: [{ id: 'e1', sourceHandle: 'old-port', targetHandle: 'x' }],
  updateNodeData,
  setEdges,
  markDirty,
};

vi.mock('@/stores/canvas-store', () => ({ useCanvasStore: (sel: any) => sel(state) }));
vi.mock('@/lib/trpc/client', () => ({ trpc: { deviceType: { get: { useQuery: () => ({ data: { version: '1.2', manifest: { ports: [{ id: 'new-port' }] } } }) }, diffVersions: { useQuery: () => ({ data: { issues: [{ kind: 'port_removed', portId: 'old-port', detail: 'Port removed' }] } }) } } } }));

describe('UpgradeNodeModal', () => {
  it('shows issues, supports drop, bulk updates, and marks dirty', () => {
    render(<UpgradeNodeModal open onClose={() => {}} deviceTypeId="dt-1" nodeId="n1" fromVersion="1.0" mode="bulk" />);
    expect(screen.getByText('Port removed')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Upgrade all outdated of this type' }));
    expect(updateNodeData).toHaveBeenCalledWith('n1', { deviceTypeVersion: '1.2' });
    expect(updateNodeData).toHaveBeenCalledWith('n2', { deviceTypeVersion: '1.2' });
    expect(setEdges).toHaveBeenCalled();
    expect(markDirty).toHaveBeenCalled();
  });
});

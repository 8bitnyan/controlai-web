import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { NodeLivePreview } from '../node-live-preview';

vi.mock('@/components/canvas/nodes/device-node', () => ({
  default: ({ data }: any) => <div>{data.label}</div>,
}));
vi.mock('@xyflow/react', () => ({
  ReactFlowProvider: ({ children }: any) => children,
  ReactFlow: ({ nodes, nodeTypes }: any) => {
    const node = nodes[0];
    const Node = nodeTypes[node.type];
    return <Node id={node.id} data={node.data} selected={false} />;
  },
}));

describe('NodeLivePreview', () => {
  it('renders preview shell', () => {
    render(<NodeLivePreview manifest={{ id: 'x', displayName: 'My Device', ports: [{ id: 'p1' }] }} />);
    expect(screen.getByText('My Device')).toBeInTheDocument();
  });
});

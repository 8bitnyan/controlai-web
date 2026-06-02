import React from 'react';
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { DeviceTypeEditor } from '../device-type-editor';
import { vi } from 'vitest';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/lib/trpc/client', () => ({
  trpc: {
    deviceType: {
      create: { useMutation: () => ({ mutateAsync: vi.fn() }) },
      update: { useMutation: () => ({ mutateAsync: vi.fn() }) },
      listVersions: { useQuery: () => ({ data: [] }) },
      restoreVersion: { useMutation: () => ({ mutateAsync: vi.fn() }) },
      allKnownTags: { useQuery: () => ({ data: [] }) },
    },
  },
}));
vi.mock('@xyflow/react', () => ({ ReactFlow: () => null, ReactFlowProvider: ({ children }: any) => children }));
vi.mock('@/components/canvas/nodes/device-node', () => ({ default: () => null }));

describe('DeviceTypeEditor', () => {
  it('renders save button', () => {
    render(<DeviceTypeEditor mode="new" initialValue={{ id: '', displayName: '', manufacturer: '', model: '', category: 'sensor', source: 'CUSTOM', tags: [], ports: [], visual: { icon: 'Cpu', color: '#6366f1' }, constraints: { maxPorts: 8 }, configSchema: { fields: [] }, defaultSignal: undefined }} />);
    expect(screen.getByRole('button', { name: /save/i })).toBeInTheDocument();
  });
});

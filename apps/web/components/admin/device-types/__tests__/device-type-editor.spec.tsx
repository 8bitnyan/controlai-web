import React from 'react';
import { describe, expect, it } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { DeviceTypeEditor } from '../device-type-editor';
import { vi } from 'vitest';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/lib/trpc/client', () => ({
  trpc: {
    deviceType: {
      create: { useMutation: () => ({ mutateAsync: vi.fn(), isPending: false }) },
      update: { useMutation: () => ({ mutateAsync: vi.fn(), isPending: false }) },
      listVersions: { useQuery: () => ({ data: [] }) },
      restoreVersion: { useMutation: () => ({ mutateAsync: vi.fn(), isPending: false }) },
      allKnownTags: { useQuery: () => ({ data: [] }) },
    },
  },
}));
vi.mock('@xyflow/react', () => ({ ReactFlow: () => null, ReactFlowProvider: ({ children }: any) => children }));
vi.mock('@/components/canvas/nodes/device-node', () => ({ default: () => null }));

// A schema-valid inferred manifest using iconRef/accentColor (API shape, not editor-internal shape).
const inferredManifest = {
  id: 'auto-modules-vm',
  displayName: 'MODULES VM',
  manufacturer: 'MODULES',
  model: 'VM',
  category: 'sensor',
  firmwareTypeIds: ['MODULES_VM'],
  ports: [],
  defaultSignal: { rateMs: 1000, format: 'cbor', units: 'V', range: { min: 0, max: 24 } },
  visual: { iconRef: 'gauge', accentColor: '#0ea5e9' },
  registrationHints: { autoMatchSignature: 'MODULES_VM', expectedChildTypeIds: [] },
  constraints: { minIntervalMs: 100 },
  datasheet: { certifications: [] },
  firmwareSigHash: 'abc123def456abcd',
};

describe('DeviceTypeEditor', () => {
  it('renders save button', () => {
    render(<DeviceTypeEditor mode="new" initialValue={{ id: '', displayName: '', manufacturer: '', model: '', category: 'sensor', source: 'CUSTOM', tags: [], ports: [], visual: { icon: 'Cpu', color: '#6366f1' }, constraints: { maxPorts: 8 }, configSchema: { fields: [] }, defaultSignal: undefined }} />);
    expect(screen.getByRole('button', { name: /save/i })).toBeInTheDocument();
  });

  it('prefill: populates identity fields from inferred manifest (iconRef→icon, accentColor→color)', () => {
    render(<DeviceTypeEditor mode="new" initialValue={inferredManifest} />);

    // Identity section inputs should reflect the prefill manifest.
    const idInput = screen.getByDisplayValue('auto-modules-vm');
    expect(idInput).toBeInTheDocument();

    const displayNameInput = screen.getByDisplayValue('MODULES VM');
    expect(displayNameInput).toBeInTheDocument();

    const manufacturerInput = screen.getByDisplayValue('MODULES');
    expect(manufacturerInput).toBeInTheDocument();

    const modelInput = screen.getByDisplayValue('VM');
    expect(modelInput).toBeInTheDocument();
  });

  it('prefill: normalizes iconRef→icon and accentColor→color for the visual section', () => {
    render(<DeviceTypeEditor mode="new" initialValue={inferredManifest} />);

    // Open the Visual accordion section so its inputs mount.
    fireEvent.click(screen.getByRole('button', { name: /visual/i }));

    // The text Input bound to form.register('visual.color') should reflect the
    // accentColor from the prefill manifest after iconRef/accentColor normalization.
    const colorTextInputs = screen.getAllByDisplayValue('#0ea5e9');
    expect(colorTextInputs.length).toBeGreaterThan(0);
  });

  it('prefill: defaultSignal fields are populated for sensor manifests', () => {
    render(<DeviceTypeEditor mode="new" initialValue={inferredManifest} />);

    // Open the Default Signal accordion section so its inputs mount.
    fireEvent.click(screen.getByRole('button', { name: /default signal/i }));

    // units and rateMs fields should carry the prefill manifest values.
    expect(screen.getByDisplayValue('V')).toBeInTheDocument();
    expect(screen.getByDisplayValue('1000')).toBeInTheDocument();
  });

  it('no-prefill: empty initialValue renders blank form defaults', () => {
    render(<DeviceTypeEditor mode="new" initialValue={{}} />);

    // Open the Visual accordion section so its color inputs mount.
    fireEvent.click(screen.getByRole('button', { name: /visual/i }));

    // id and displayName should be '' — DEFAULT_NEW_VALUE blanks.
    const allInputs = screen.getAllByRole('textbox') as HTMLInputElement[];
    const idInput = allInputs.find((el) => el.name === 'id');
    expect(idInput).toBeDefined();
    expect(idInput!.value).toBe('');

    // Default color #6366f1 should be present from DEFAULT_NEW_VALUE.
    const colorInputs = screen.getAllByDisplayValue('#6366f1');
    expect(colorInputs.length).toBeGreaterThan(0);
  });
});

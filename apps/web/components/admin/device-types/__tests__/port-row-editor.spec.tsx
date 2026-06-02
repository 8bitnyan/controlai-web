import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { FormProvider, useForm } from 'react-hook-form';
import { PortRowEditor } from '../port-row-editor';

vi.mock('@/lib/trpc/client', () => ({ trpc: { deviceType: { allKnownTags: { useQuery: () => ({ data: [], isLoading: false }) } } } }));
vi.mock('@/components/ui/command', () => ({ Command: ({ children }: any) => <div>{children}</div>, CommandList: ({ children }: any) => <div>{children}</div>, CommandItem: ({ children }: any) => <div>{children}</div> }));

function Harness({ direction }: { direction: 'in' | 'out' | 'bidir' }) { const form = useForm({ defaultValues: { ports: [{ id: 'in-a', direction: 'in', portType: 'mqtt-topic', maxCount: 1, provides: [], accepts: [] }, { id: 'out-a', direction: 'out', portType: 'mqtt-topic', maxCount: 1, provides: [], accepts: [] }, { id: 'bi-a', direction: 'bidir', portType: 'mqtt-topic', maxCount: 1, provides: [], accepts: [] }] } }); return <FormProvider {...form}><PortRowEditor direction={direction} /></FormProvider>; }

describe('PortRowEditor', () => {
  it('shows only accepts as primary for input', () => {
    render(<Harness direction="in" />);
    expect(screen.getByText('Allowed (accepts)')).toBeInTheDocument();
    expect(screen.queryByText('Provides (output tags)')).not.toBeInTheDocument();
  });

  it('shows only provides as primary for output', () => {
    render(<Harness direction="out" />);
    expect(screen.getByText('Provides (output tags)')).toBeInTheDocument();
    expect(screen.queryByText('Allowed (accepts)')).not.toBeInTheDocument();
  });

  it('shows both tag editors for bidirectional', () => {
    render(<Harness direction="bidir" />);
    expect(screen.getByText('Provides (output tags)')).toBeInTheDocument();
    expect(screen.getByText('Allowed (accepts)')).toBeInTheDocument();
  });
});

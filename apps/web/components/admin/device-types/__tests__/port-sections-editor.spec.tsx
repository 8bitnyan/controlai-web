import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { FormProvider, useForm } from 'react-hook-form';
import { PortSectionsEditor } from '../port-sections-editor';

vi.mock('@/lib/trpc/client', () => ({ trpc: { deviceType: { allKnownTags: { useQuery: () => ({ data: [], isLoading: false }) } } } }));
vi.mock('@/components/ui/command', () => ({ Command: ({ children }: any) => <div>{children}</div>, CommandList: ({ children }: any) => <div>{children}</div>, CommandItem: ({ children }: any) => <div>{children}</div> }));

function Harness() {
  const form = useForm({ defaultValues: { ports: [] as any[] } });
  return <FormProvider {...form}><PortSectionsEditor /></FormProvider>;
}

describe('PortSectionsEditor', () => {
  it('renders sections and can add/delete input port', () => {
    vi.spyOn(globalThis, 'confirm').mockReturnValue(true);
    render(<Harness />);

    expect(screen.getByText('Inputs')).toBeInTheDocument();
    expect(screen.getByText('Outputs')).toBeInTheDocument();
    expect(screen.getByText(/Bidirectional ports \(advanced\)/i)).toBeInTheDocument();

    fireEvent.click(screen.getByText('+ Add Input Port'));
    expect(screen.getByDisplayValue('input-1')).toBeInTheDocument();

    fireEvent.click(screen.getByText('✕'));
    expect(screen.queryByDisplayValue('input-1')).not.toBeInTheDocument();
  });
});

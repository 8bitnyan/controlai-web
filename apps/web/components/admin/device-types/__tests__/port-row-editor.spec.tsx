import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { FormProvider, useForm } from 'react-hook-form';
import { PortRowEditor } from '../port-row-editor';

function Harness({ direction }: { direction: 'in' | 'out' | 'bidir' }) {
  const form = useForm({ defaultValues: { ports: [{ id: 'in-a', direction: 'in', portType: 'rs485-bus', maxCount: 1, provides: [], accepts: [] }, { id: 'out-a', direction: 'out', portType: 'rs485-bus', maxCount: 1, provides: [], accepts: [] }, { id: 'bi-a', direction: 'bidir', portType: 'rs485-bus', maxCount: 1, provides: [], accepts: [] }] } });
  return <FormProvider {...form}><PortRowEditor direction={direction} /></FormProvider>;
}

describe('PortRowEditor', () => {
  it('shows id input and count input for input port', () => {
    render(<Harness direction="in" />);
    expect(screen.getByLabelText('id-0')).toBeInTheDocument();
    expect(screen.getByLabelText('count-0')).toBeInTheDocument();
  });

  it('shows id input and count input for output port', () => {
    render(<Harness direction="out" />);
    expect(screen.getByLabelText('id-1')).toBeInTheDocument();
    expect(screen.getByLabelText('count-1')).toBeInTheDocument();
  });

  it('shows id input and count input for bidirectional port', () => {
    render(<Harness direction="bidir" />);
    expect(screen.getByLabelText('id-2')).toBeInTheDocument();
    expect(screen.getByLabelText('count-2')).toBeInTheDocument();
  });

  it('does not show tag editors or portType select', () => {
    render(<Harness direction="in" />);
    expect(screen.queryByText('Allowed (accepts)')).not.toBeInTheDocument();
    expect(screen.queryByText('Provides (output tags)')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('portType-0')).not.toBeInTheDocument();
  });

  it('shows maxCount input in advanced section', () => {
    render(<Harness direction="in" />);
    expect(screen.getByLabelText('maxCount-0')).toBeInTheDocument();
  });
});

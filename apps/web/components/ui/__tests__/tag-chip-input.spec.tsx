import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { TagChipInput } from '../tag-chip-input';

vi.mock('@/lib/trpc/client', () => ({ trpc: { deviceType: { allKnownTags: { useQuery: () => ({ data: ['rs485-uplink', 'mqtt-stream'], isLoading: false }) } } } }));
vi.mock('@/components/ui/command', () => ({ Command: ({ children }: any) => <div>{children}</div>, CommandList: ({ children }: any) => <div>{children}</div>, CommandItem: ({ children, onSelect }: any) => <button onClick={onSelect}>{children}</button> }));

describe('TagChipInput', () => {
  it('commits enter/comma and validates', () => {
    const onChange = vi.fn();
    render(<TagChipInput value={[]} onChange={onChange} />);
    const input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: 'Bad_Case' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(screen.getByText(/kebab-case/i)).toBeInTheDocument();
    fireEvent.change(input, { target: { value: 'ok-tag' } });
    fireEvent.keyDown(input, { key: ',' });
    expect(onChange).toHaveBeenCalled();
  });
});

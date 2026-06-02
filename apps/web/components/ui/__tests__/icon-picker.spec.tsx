import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import IconPicker from '../icon-picker';

class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}

if (!globalThis.ResizeObserver) {
  globalThis.ResizeObserver = ResizeObserverMock as unknown as typeof ResizeObserver;
}

describe('IconPicker', () => {
  it('opens popover and shows search and icon grid', () => {
    render(<IconPicker value="Cpu" onChange={() => {}} />);

    fireEvent.click(screen.getByRole('button', { name: /cpu/i }));

    expect(screen.getByPlaceholderText(/search icons/i)).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Cpu' }).length).toBeGreaterThan(0);
  });
});

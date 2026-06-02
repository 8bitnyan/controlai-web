import React from 'react';
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { BreakingChangeModal } from '../breaking-change-modal';

describe('BreakingChangeModal', () => {
  it('renders issue rows', () => {
    render(<BreakingChangeModal open issues={[{ kind: 'direction_flipped', portId: 'sensor1' }]} onClose={() => undefined} onConfirm={() => Promise.resolve()} />);
    expect(screen.getByText(/sensor1/i)).toBeInTheDocument();
  });
});

import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import SetupPage from '../page';

const pushMock = vi.fn();
const mutateMock = vi.fn();
let mutationState: any;

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock }),
}));

vi.mock('@/lib/trpc/client', () => ({
  trpc: {
    org: {
      create: {
        useMutation: (options?: { onSuccess?: (result: { id: string }) => void }) => ({
          ...mutationState,
          mutate: (input: { name: string; slug: string }) => {
            mutateMock(input);
            if (mutationState.successResult) {
              options?.onSuccess?.(mutationState.successResult);
            }
          },
        }),
      },
    },
  },
}));

describe('/setup page', () => {
  beforeEach(() => {
    mutateMock.mockReset();
    pushMock.mockReset();
  });

  it('renders a single organisation name input', () => {
    mutationState = { isPending: false, error: null };
    render(<SetupPage />);

    expect(screen.getByLabelText('Organisation name')).toBeInTheDocument();
  });

  it('submits name and derived slug', async () => {
    mutationState = { isPending: false, error: null };
    render(<SetupPage />);

    fireEvent.change(screen.getByLabelText('Organisation name'), { target: { value: 'Acme' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create organisation' }));

    await waitFor(() => {
      expect(mutateMock).toHaveBeenCalledWith({ name: 'Acme', slug: 'acme' });
    });
  });

  it('pushes projects route on success', async () => {
    mutationState = { isPending: false, error: null, successResult: { id: 'new-id' } };
    render(<SetupPage />);

    fireEvent.change(screen.getByLabelText('Organisation name'), { target: { value: 'Acme' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create organisation' }));

    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith('/orgs/new-id/projects');
    });
  });

  it('renders slug taken alert on conflict', () => {
    mutationState = { isPending: false, error: { data: { code: 'CONFLICT' } } };
    render(<SetupPage />);

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Organisation slug already taken. Try a different name.',
    );
  });
});

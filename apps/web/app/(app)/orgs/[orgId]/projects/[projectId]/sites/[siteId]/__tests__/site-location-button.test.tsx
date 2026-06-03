/**
 * Unit tests for SiteLocationButton component.
 *
 * Verifies rendering across three states:
 *  1. address + coordinates provided
 *  2. coordinates only (no address)
 *  3. unset (no location)
 *
 * Also verifies: dialog open/close, save action, cancel resets state.
 */

import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

// ─── trpc mock ────────────────────────────────────────────────────────────────

const mockMutateAsync = vi.fn();
const mockInvalidate = vi.fn().mockResolvedValue(undefined);

vi.mock('@/lib/trpc/client', () => ({
  trpc: {
    site: {
      update: {
        useMutation: ({ onSuccess }: { onSuccess?: () => void } = {}) => ({
          mutateAsync: mockMutateAsync,
          isPending: false,
        }),
      },
    },
    useUtils: () => ({
      site: {
        list: {
          invalidate: mockInvalidate,
        },
      },
    }),
  },
}));

// ─── NaverMapsProvider mock ───────────────────────────────────────────────────

vi.mock('@/components/providers/navermaps-provider', () => ({
  NaverMapsProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

// ─── SiteLocationPicker mock ──────────────────────────────────────────────────

vi.mock('@/components/sites/site-location-picker', () => ({
  SiteLocationPicker: ({
    value,
    onChange,
  }: {
    value: unknown;
    onChange: (v: unknown) => void;
  }) => (
    <div data-testid="site-location-picker">
      <button
        type="button"
        data-testid="mock-pin-location"
        onClick={() => onChange({ latitude: 37.5665, longitude: 126.978, address: '서울특별시 중구' })}
      >
        Pin Location
      </button>
    </div>
  ),
}));

// ─── UI component mocks (radix Dialog requires minimal DOM support) ───────────

vi.mock('@/components/ui/dialog', () => ({
  Dialog: ({ open, onOpenChange, children }: { open: boolean; onOpenChange?: (o: boolean) => void; children: React.ReactNode }) =>
    open ? (
      <div role="dialog">
        <button data-testid="dialog-close-trigger" onClick={() => onOpenChange?.(false)} aria-label="Close dialog" />
        {children}
      </div>
    ) : null,
  DialogContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogHeader: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogTitle: ({ children }: { children: React.ReactNode }) => <h2>{children}</h2>,
  DialogDescription: ({ children }: { children: React.ReactNode }) => <p>{children}</p>,
  DialogFooter: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

vi.mock('@/components/ui/button', () => ({
  Button: ({
    children,
    onClick,
    disabled,
    variant,
    ...rest
  }: {
    children: React.ReactNode;
    onClick?: () => void;
    disabled?: boolean;
    variant?: string;
    [key: string]: unknown;
  }) => (
    <button onClick={onClick} disabled={disabled}>
      {children}
    </button>
  ),
}));

// ─── Component import (after mocks) ──────────────────────────────────────────

import { SiteLocationButton } from '../site-location-button';

// ─── Tests ────────────────────────────────────────────────────────────────────

describe('SiteLocationButton — rendering states', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('state 1: renders address and coordinates when both provided', () => {
    render(
      <SiteLocationButton
        orgId="org-1"
        siteId="site-1"
        initialLocation={{
          latitude: 37.5665,
          longitude: 126.978,
          address: '서울특별시 중구',
        }}
      />,
    );

    // Should show the address
    expect(screen.getByText('서울특별시 중구')).toBeInTheDocument();
    // Should show formatted coordinates
    expect(screen.getByText(/37\.5665.*126\.9780/)).toBeInTheDocument();
  });

  it('state 2: renders coordinates only when no address provided', () => {
    render(
      <SiteLocationButton
        orgId="org-1"
        siteId="site-1"
        initialLocation={{
          latitude: 37.5665,
          longitude: 126.978,
          address: null,
        }}
      />,
    );

    // No address text
    expect(screen.queryByText('서울특별시 중구')).not.toBeInTheDocument();
    // Coordinate still shown
    expect(screen.getByText(/37\.5665.*126\.9780/)).toBeInTheDocument();
  });

  it('state 3: renders "Set location" when no location provided', () => {
    render(
      <SiteLocationButton
        orgId="org-1"
        siteId="site-1"
        initialLocation={null}
      />,
    );

    expect(screen.getByText('Set location')).toBeInTheDocument();
  });

  it('state 3: renders "Set location" when location is undefined', () => {
    render(
      <SiteLocationButton
        orgId="org-1"
        siteId="site-1"
      />,
    );

    expect(screen.getByText('Set location')).toBeInTheDocument();
  });

  it('state 3: renders "Set location" when lat/lng are null', () => {
    render(
      <SiteLocationButton
        orgId="org-1"
        siteId="site-1"
        initialLocation={{ latitude: null, longitude: null, address: null }}
      />,
    );

    expect(screen.getByText('Set location')).toBeInTheDocument();
  });
});

describe('SiteLocationButton — dialog interaction', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('opens dialog on button click', () => {
    render(
      <SiteLocationButton
        orgId="org-1"
        siteId="site-1"
        initialLocation={null}
      />,
    );

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Edit site location/i }));

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText('Site Location')).toBeInTheDocument();
  });

  it('closes dialog when Cancel is clicked', () => {
    render(
      <SiteLocationButton
        orgId="org-1"
        siteId="site-1"
        initialLocation={null}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Edit site location/i }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Cancel/i }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('calls site.update.mutateAsync with correct payload on save', async () => {
    mockMutateAsync.mockResolvedValue({ id: 'site-1' });

    render(
      <SiteLocationButton
        orgId="org-1"
        siteId="site-1"
        initialLocation={null}
      />,
    );

    // Open dialog
    fireEvent.click(screen.getByRole('button', { name: /Edit site location/i }));

    // Pin a location via the mocked picker
    fireEvent.click(screen.getByTestId('mock-pin-location'));

    // Save
    fireEvent.click(screen.getByRole('button', { name: /Save location/i }));

    expect(mockMutateAsync).toHaveBeenCalledWith({
      orgId: 'org-1',
      siteGroupId: 'site-1',
      latitude: 37.5665,
      longitude: 126.978,
      address: '서울특별시 중구',
    });
  });

  it('calls site.update.mutateAsync with nulls when no location is set', async () => {
    mockMutateAsync.mockResolvedValue({ id: 'site-1' });

    render(
      <SiteLocationButton
        orgId="org-1"
        siteId="site-1"
        initialLocation={null}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Edit site location/i }));

    // Save without pinning
    fireEvent.click(screen.getByRole('button', { name: /Save location/i }));

    expect(mockMutateAsync).toHaveBeenCalledWith({
      orgId: 'org-1',
      siteGroupId: 'site-1',
      latitude: null,
      longitude: null,
      address: null,
    });
  });
});

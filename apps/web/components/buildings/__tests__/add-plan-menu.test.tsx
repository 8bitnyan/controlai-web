/**
 * Unit tests for AddPlanMenu component.
 *
 * Verifies:
 *  - "Add Building" and "Add Plan" options are present in the dropdown
 *  - Choosing "Add Building" opens the building name dialog
 *  - Submitting the building name calls building.create
 *  - onBuildingCreated is called after successful creation
 *  - Choosing "Add Plan" opens the FloorPlanUploader dialog
 */

import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

// ─── Hoisted mocks (must precede all vi.mock factories) ───────────────────────

const { mockToast, mockCreateMutateAsync } = vi.hoisted(() => ({
  mockToast: vi.fn(),
  mockCreateMutateAsync: vi.fn().mockResolvedValue({ id: 'building-1', name: 'Test Building' }),
}));

// ─── trpc mock ────────────────────────────────────────────────────────────────

vi.mock('@/lib/trpc/client', () => ({
  trpc: {
    building: {
      create: {
        useMutation: () => ({
          mutateAsync: mockCreateMutateAsync,
          isPending: false,
        }),
      },
    },
  },
}));

// ─── toast mock ───────────────────────────────────────────────────────────────

vi.mock('@/components/ui/use-toast', () => ({
  toast: mockToast,
}));

// ─── FloorPlanUploader mock ───────────────────────────────────────────────────

vi.mock('@/components/floor-plans/floor-plan-uploader', () => ({
  FloorPlanUploader: ({ onSuccess }: { onSuccess: () => void }) => (
    <div data-testid="floor-plan-uploader">
      <button onClick={onSuccess}>Mock Upload</button>
    </div>
  ),
}));

// ─── UI mocks ────────────────────────────────────────────────────────────────

vi.mock('@/components/ui/button', () => ({
  Button: ({ children, onClick, disabled, type, 'aria-label': ariaLabel, ...rest }: any) => (
    <button onClick={onClick} disabled={disabled} type={type} aria-label={ariaLabel}>{children}</button>
  ),
}));

vi.mock('@/components/ui/dropdown-menu', () => ({
  DropdownMenu: ({ children }: any) => <div>{children}</div>,
  DropdownMenuTrigger: ({ children, asChild }: any) => <div data-testid="dropdown-trigger">{children}</div>,
  DropdownMenuContent: ({ children }: any) => <div data-testid="dropdown-content">{children}</div>,
  DropdownMenuItem: ({ children, onClick, className }: any) => (
    <button data-testid="dropdown-item" onClick={onClick} className={className}>{children}</button>
  ),
}));

vi.mock('@/components/ui/dialog', () => ({
  Dialog: ({ children, open }: any) => open ? <div data-testid="dialog">{children}</div> : null,
  DialogContent: ({ children }: any) => <div data-testid="dialog-content">{children}</div>,
  DialogHeader: ({ children }: any) => <div>{children}</div>,
  DialogTitle: ({ children }: any) => <h2>{children}</h2>,
  DialogDescription: ({ children }: any) => <p>{children}</p>,
}));

vi.mock('@/components/ui/input', () => ({
  Input: ({ value, onChange, id, placeholder, disabled, ...rest }: any) => (
    <input id={id} value={value} onChange={onChange} placeholder={placeholder} disabled={disabled} />
  ),
}));

// ─── Component import ──────────────────────────────────────────────────────────

import { AddPlanMenu } from '../add-plan-menu';

// ─── Tests ────────────────────────────────────────────────────────────────────

describe('AddPlanMenu', () => {
  const onBuildingCreated = vi.fn();
  const onPlanCreated = vi.fn();

  const defaultProps = {
    orgId: 'org-1',
    siteId: 'site-1',
    onBuildingCreated,
    onPlanCreated,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockCreateMutateAsync.mockResolvedValue({ id: 'building-1', name: 'Test Building' });
  });

  it('renders the Add button with dropdown items', () => {
    render(<AddPlanMenu {...defaultProps} />);
    const items = screen.getAllByTestId('dropdown-item');
    const itemTexts = items.map((el) => el.textContent ?? '');
    expect(itemTexts.some((t) => t.includes('Add Building'))).toBe(true);
    expect(itemTexts.some((t) => t.includes('Add Plan'))).toBe(true);
  });

  it('opens building creation dialog when "Add Building" is clicked', () => {
    render(<AddPlanMenu {...defaultProps} />);
    const buildingItem = screen.getAllByTestId('dropdown-item').find(
      (el) => el.textContent?.includes('Add Building'),
    )!;
    fireEvent.click(buildingItem);
    expect(screen.getByTestId('dialog')).toBeInTheDocument();
    expect(screen.getAllByText('Add Building').length).toBeGreaterThanOrEqual(1);
  });

  it('calls building.create and onBuildingCreated on form submit', async () => {
    render(<AddPlanMenu {...defaultProps} />);

    // Open building dialog
    const buildingItem = screen.getAllByTestId('dropdown-item').find(
      (el) => el.textContent?.includes('Add Building'),
    )!;
    fireEvent.click(buildingItem);

    // Fill in name
    const nameInput = screen.getByPlaceholderText(/Building A/i);
    fireEvent.change(nameInput, { target: { value: 'Tower B' } });

    // Submit form
    const form = nameInput.closest('form')!;
    fireEvent.submit(form);

    await waitFor(() => {
      expect(mockCreateMutateAsync).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'Tower B', orgId: 'org-1', siteId: 'site-1' }),
      );
    });
    await waitFor(() => {
      expect(onBuildingCreated).toHaveBeenCalled();
    });
  });

  it('opens FloorPlanUploader when "Add Plan" is clicked', () => {
    render(<AddPlanMenu {...defaultProps} />);
    const planItem = screen.getAllByTestId('dropdown-item').find(
      (el) => el.textContent?.includes('Add Plan'),
    )!;
    fireEvent.click(planItem);
    expect(screen.getByTestId('floor-plan-uploader')).toBeInTheDocument();
  });

  it('calls onPlanCreated when FloorPlanUploader reports success', () => {
    render(<AddPlanMenu {...defaultProps} />);
    const planItem = screen.getAllByTestId('dropdown-item').find(
      (el) => el.textContent?.includes('Add Plan'),
    )!;
    fireEvent.click(planItem);

    const mockUploadBtn = screen.getByText('Mock Upload');
    fireEvent.click(mockUploadBtn);
    expect(onPlanCreated).toHaveBeenCalled();
  });
});

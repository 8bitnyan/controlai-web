import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

vi.mock('@/components/ui/button', () => ({ Button: ({ children, ...props }: any) => <button {...props}>{children}</button> }));
vi.mock('@/components/ui/badge', () => ({ Badge: ({ children }: any) => <span>{children}</span> }));
vi.mock('@/components/ui/dropdown-menu', () => ({
  DropdownMenu: ({ children }: any) => <div>{children}</div>,
  DropdownMenuTrigger: ({ children }: any) => <div>{children}</div>,
  DropdownMenuContent: ({ children }: any) => <div>{children}</div>,
  DropdownMenuItem: ({ children, onClick }: any) => <button onClick={onClick}>{children}</button>,
}));

import { IncomingDevicesTable } from '../incoming-devices-table';

const row = {
  id: 'inc1',
  rootBrokerId: 'root1',
  hwid: 'ABC123',
  firstSeenAt: new Date('2026-01-01T00:00:00Z'),
  lastSeenAt: new Date('2026-01-01T01:00:00Z'),
  lastTopic: 'spBv1.0/group/NDATA',
  lastPayloadSnippet: { a: 1 },
  status: 'NEW',
  linkedDeviceId: null,
  createdAt: new Date('2026-01-01T00:00:00Z'),
  updatedAt: new Date('2026-01-01T01:00:00Z'),
};

describe('IncomingDevicesTable', () => {
  it('renders Korean status badges', () => {
    render(<IncomingDevicesTable rows={[row as any, { ...row, id: 'inc2', status: 'LINKED' } as any, { ...row, id: 'inc3', status: 'DISMISSED' } as any, { ...row, id: 'inc4', status: 'PINNED' } as any]} onLink={vi.fn()} onRegister={vi.fn()} onDismiss={vi.fn()} onPin={vi.fn()} />);
    expect(screen.getByText('신규')).toBeInTheDocument();
    expect(screen.getByText('연결됨')).toBeInTheDocument();
    expect(screen.getByText('무시됨')).toBeInTheDocument();
    expect(screen.getByText('고정됨')).toBeInTheDocument();
  });

  it('shows four action labels', () => {
    render(<IncomingDevicesTable rows={[row as any]} onLink={vi.fn()} onRegister={vi.fn()} onDismiss={vi.fn()} onPin={vi.fn()} />);
    expect(screen.getByRole('button', { name: '기존 디바이스에 연결' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '새 디바이스로 등록' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '무시' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '고정' })).toBeInTheDocument();
  });

  it('calls status filter toggle', () => {
    const onStatusFilterToggle = vi.fn();
    render(<IncomingDevicesTable rows={[row as any]} onLink={vi.fn()} onRegister={vi.fn()} onDismiss={vi.fn()} onPin={vi.fn()} onStatusFilterToggle={onStatusFilterToggle} />);
    fireEvent.click(screen.getByRole('button', { name: '상태 필터 토글' }));
    expect(onStatusFilterToggle).toHaveBeenCalledTimes(1);
  });

  it('shows exact empty state copy', () => {
    render(<IncomingDevicesTable rows={[]} onLink={vi.fn()} onRegister={vi.fn()} onDismiss={vi.fn()} onPin={vi.fn()} />);
    expect(screen.getByText('아직 들어온 디바이스가 없습니다. 브로커 풀에서 디바이스 신호가 감지되면 여기에 표시됩니다.')).toBeInTheDocument();
  });

  it('expands payload preview on click', () => {
    render(<IncomingDevicesTable rows={[row as any]} onLink={vi.fn()} onRegister={vi.fn()} onDismiss={vi.fn()} onPin={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: '보기' }));
    expect(screen.getByText(/"a": 1/)).toBeInTheDocument();
  });
});

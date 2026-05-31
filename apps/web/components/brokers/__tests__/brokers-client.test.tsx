import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

const brokerListInvalidate = vi.fn();
const forkMutate = vi.fn();
const createMutate = vi.fn();

const listData = [
  { id: 'root', name: '루트 브로커', isDefault: false, isSystemRoot: true, parentBrokerId: null, canvasNodeId: null, brokerKind: null, controlaiSiteId: null, controlaiTenantId: null, tlsServername: null, hasMqttCert: false, inherited: false },
  { id: 'leaf', name: '자식 브로커', isDefault: true, isSystemRoot: false, parentBrokerId: 'root', canvasNodeId: null, brokerKind: null, controlaiSiteId: null, controlaiTenantId: null, tlsServername: null, hasMqttCert: true, inherited: false },
  { id: 'orphan', name: '독립 브로커', isDefault: false, isSystemRoot: false, parentBrokerId: null, canvasNodeId: null, brokerKind: null, controlaiSiteId: null, controlaiTenantId: null, tlsServername: null, hasMqttCert: false, inherited: false },
];

let mockListData = listData;

vi.mock('next/link', () => ({ default: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock('lucide-react', () => ({ MoreHorizontal: () => null, Copy: () => null, Server: () => null }));
vi.mock('@/components/ui/button', () => ({
  Button: ({ children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) => <button {...props}>{children}</button>,
}));
vi.mock('@/components/ui/badge', () => ({ Badge: ({ children }: { children: React.ReactNode }) => <span>{children}</span> }));
vi.mock('@/components/ui/dropdown-menu', () => ({
  DropdownMenu: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DropdownMenuTrigger: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DropdownMenuContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DropdownMenuItem: ({ children, disabled, onClick }: { children: React.ReactNode; disabled?: boolean; onClick?: () => void }) => (
    <button disabled={disabled} onClick={onClick}>
      {children}
    </button>
  ),
}));

vi.mock('@/lib/trpc/client', () => ({
  trpc: {
    broker: {
      list: { useQuery: () => ({ data: mockListData, isLoading: false }) },
      create: { useMutation: () => ({ mutate: createMutate, isPending: false }) },
      fork: { useMutation: () => ({ mutate: forkMutate }) },
      unbind: { useMutation: () => ({ mutate: vi.fn() }) },
      delete: { useMutation: () => ({ mutate: vi.fn() }) },
    },
    nodeConfig: {
      load: { useQuery: () => ({ data: { nodes: [] } }) },
    },
    useUtils: () => ({ broker: { list: { invalidate: brokerListInvalidate } } }),
  },
}));

import { BrokersClient } from '../brokers-client';

describe('BrokersClient', () => {
  beforeEach(() => {
    forkMutate.mockClear();
    createMutate.mockClear();
    brokerListInvalidate.mockClear();
    mockListData = listData;
  });

  it('renders default/system badges and parent chip', () => {
    render(<BrokersClient orgId="org1" projectId="p1" siteGroupId="sg1" />);
    expect(screen.getByText('기본')).toBeInTheDocument();
    expect(screen.getByText('시스템 루트')).toBeInTheDocument();
    expect(screen.getByText('← 부모: 루트 브로커')).toBeInTheDocument();
  });

  it('gates fork and delete actions by system root / parent linkage', () => {
    render(<BrokersClient orgId="org1" projectId="p1" siteGroupId="sg1" />);

    const forkButtons = screen.getAllByRole('button', { name: '부모에서 분리 (포크)' });
    expect(forkButtons[0]).toBeDisabled();
    expect(forkButtons[1]).toBeEnabled();
    expect(forkButtons[2]).toBeDisabled();

    expect(screen.getAllByRole('button', { name: '브로커 삭제' })).toHaveLength(2);
  });

  it('shows inherited banner when brokers are inherited', () => {
    mockListData = [
      { id: 'leaf', name: '자식 브로커', isDefault: true, isSystemRoot: false, parentBrokerId: 'root', canvasNodeId: null, brokerKind: null, controlaiSiteId: null, controlaiTenantId: null, tlsServername: null, hasMqttCert: true, inherited: true },
    ];
    render(<BrokersClient orgId="org1" projectId="p1" siteGroupId="sg1" />);
    expect(screen.getByText('이 현장은 부모 현장의 브로커를 사용 중입니다.')).toBeInTheDocument();
  });

  it('hides inherited banner when site has own brokers', () => {
    mockListData = [
      { id: 'leaf', name: '자식 브로커', isDefault: true, isSystemRoot: false, parentBrokerId: 'root', canvasNodeId: null, brokerKind: null, controlaiSiteId: null, controlaiTenantId: null, tlsServername: null, hasMqttCert: true, inherited: false },
    ];
    render(<BrokersClient orgId="org1" projectId="p1" siteGroupId="sg1" />);
    expect(screen.queryByText('이 현장은 부모 현장의 브로커를 사용 중입니다.')).not.toBeInTheDocument();
  });

  it('fork button creates default leaf under system root', () => {
    mockListData = [
      { id: 'leaf', name: '자식 브로커', isDefault: true, isSystemRoot: false, parentBrokerId: 'root', canvasNodeId: null, brokerKind: null, controlaiSiteId: null, controlaiTenantId: null, tlsServername: null, hasMqttCert: true, inherited: true },
    ];
    render(<BrokersClient orgId="org1" projectId="p1" siteGroupId="sg1" />);

    fireEvent.click(screen.getByRole('button', { name: '브로커 분리 (이 현장에서 독립 사용)' }));
    expect(createMutate).toHaveBeenCalledWith({
      orgId: 'org1',
      siteGroupId: 'sg1',
      parentBrokerId: 'root',
      isDefault: true,
      name: '기본 브로커',
    });
  });
});

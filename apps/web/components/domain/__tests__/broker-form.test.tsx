import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { BrokerForm } from '../broker-form';

const { invalidateList, invalidateGet, mutateFork } = vi.hoisted(() => ({
  invalidateList: vi.fn(),
  invalidateGet: vi.fn(),
  mutateFork: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/lib/trpc/client', () => ({
  trpc: {
    useUtils: () => ({ broker: { list: { invalidate: invalidateList }, get: { invalidate: invalidateGet } } }),
    broker: {
      create: { useMutation: () => ({ mutateAsync: vi.fn(), isPending: false }) },
      update: { useMutation: () => ({ mutateAsync: vi.fn(), isPending: false }) },
      fork: { useMutation: () => ({ mutateAsync: mutateFork, isPending: false }) },
    },
    systemDefaults: {
      get: {
        useQuery: () => ({
          data: { brokerKind: 'EMQX', ingestDirection: 'BI', throughputTier: 'MID', retentionPeriod: '7d' },
        }),
      },
    },
  },
}));
vi.mock('@/components/ui/button', () => ({
  Button: ({ children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button {...props}>{children}</button>
  ),
}));
vi.mock('@/components/ui/input', () => ({
  Input: (props: React.InputHTMLAttributes<HTMLInputElement>) => <input {...props} />,
}));
vi.mock('@/components/ui/label', () => ({
  Label: ({ children, ...props }: React.LabelHTMLAttributes<HTMLLabelElement>) => (
    <label {...props}>{children}</label>
  ),
}));
vi.mock('lucide-react', () => ({ Loader2: () => null }));

describe('BrokerForm', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('prefills create mode from system defaults', () => {
    render(<BrokerForm orgId="o1" siteGroupId="sg1" />);
    expect(screen.getByLabelText('종류')).toHaveValue('EMQX');
    expect(screen.getByLabelText('수집 방향')).toHaveValue('BI');
    expect(screen.getByLabelText('처리량 등급')).toHaveValue('MID');
    expect(screen.getByLabelText('보존 기간')).toHaveValue('7d');
  });

  it('shows read-only inherited identity + fork button for leaf edit mode', async () => {
    render(
      <BrokerForm
        orgId="o1"
        siteGroupId="sg1"
        initialValues={{ siteId: 's1', name: 'leaf' }}
        existingBroker={{ id: 'b1', parentBrokerId: 'p1', endpoint: 'mqtt://leaf', controlaiTenantId: 't1', mqttCert: 'abcdef123456' }}
      />,
    );
    expect(screen.getByText('시스템 루트에서 상속')).toBeInTheDocument();
    expect(screen.getByText('포크하여 ID 편집')).toBeInTheDocument();
    fireEvent.click(screen.getByText('포크하여 ID 편집'));
    expect(mutateFork).toHaveBeenCalledWith({ orgId: 'o1', brokerId: 'b1' });
  });

  it('does not show fork button for root edit mode', () => {
    render(
      <BrokerForm
        orgId="o1"
        siteGroupId="sg1"
        initialValues={{ siteId: 's1', name: 'root' }}
        existingBroker={{ id: 'b1', parentBrokerId: null, isSystemRoot: true }}
      />,
    );
    expect(screen.queryByText('포크하여 ID 편집')).not.toBeInTheDocument();
    expect(screen.getByLabelText('브로커 이름')).toBeEnabled();
  });
});

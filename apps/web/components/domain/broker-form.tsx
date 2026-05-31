'use client';

import { useEffect, useState } from 'react';
import React from 'react';
import { trpc } from '@/lib/trpc/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Loader2 } from 'lucide-react';

interface BrokerFormProps {
  orgId: string;
  siteGroupId: string;
  initialValues?: {
    siteId?: string;
    name?: string;
    brokerKind?: string;
    ingestDirection?: string;
    throughputTier?: string;
    retentionPeriod?: string;
  };
  existingBroker?: {
    id: string;
    parentBrokerId: string | null;
    isSystemRoot?: boolean;
    endpoint?: string | null;
    controlaiTenantId?: string | null;
    mqttCert?: string | null;
  };
  onSuccess?: () => void;
}

const BROKER_KINDS = [
  { value: 'MOSQUITTO', label: 'Mosquitto' },
  { value: 'EMQX', label: 'EMQX' },
] as const;

const INGEST_DIRECTIONS = [
  { value: 'UNI', label: 'Unidirectional' },
  { value: 'BI', label: 'Bidirectional' },
] as const;

const THROUGHPUT_TIERS = [
  { value: 'LOW', label: 'Low (<1k msg/s)' },
  { value: 'MID', label: 'Mid (<10k msg/s)' },
  { value: 'HIGH', label: 'High (>10k msg/s)' },
] as const;

const RETENTION_PERIODS = [
  { value: '1m', label: '1 minute' },
  { value: '1h', label: '1 hour' },
  { value: '1d', label: '1 day' },
  { value: '7d', label: '7 days' },
  { value: '30d', label: '30 days' },
] as const;

export function BrokerForm({
  orgId,
  siteGroupId,
  initialValues,
  existingBroker,
  onSuccess,
}: BrokerFormProps) {
  const [name, setName] = useState(initialValues?.name ?? '');
  const [brokerKind, setBrokerKind] = useState(initialValues?.brokerKind ?? '');
  const [ingestDirection, setIngestDirection] = useState(
    initialValues?.ingestDirection ?? '',
  );
  const [throughputTier, setThroughputTier] = useState(
    initialValues?.throughputTier ?? '',
  );
  const [retentionPeriod, setRetentionPeriod] = useState(
    initialValues?.retentionPeriod ?? '',
  );
  const [error, setError] = useState<string | null>(null);
  const [nameTouched, setNameTouched] = useState(Boolean(initialValues?.name));
  const [certThumbprint, setCertThumbprint] = useState<string>('');

  const utils = trpc.useUtils();
  const createSite = trpc.broker.create.useMutation({
    onSuccess: () => {
      void utils.broker.list.invalidate({ siteGroupId });
      onSuccess?.();
    },
  });
  const updateSite = trpc.broker.update.useMutation({
    onSuccess: () => {
      void utils.broker.list.invalidate({ siteGroupId });
      onSuccess?.();
    },
  });
  const forkBroker = trpc.broker.fork.useMutation({
    onSuccess: (result: any) => {
      const { broker, requiresApply } = result as { broker: { id: string }; requiresApply: boolean };
      void utils.broker.list.invalidate({ siteGroupId });
      if (broker.id) {
        void utils.broker.get.invalidate({ brokerId: broker.id });
      }
      if (requiresApply) onSuccess?.();
    },
  });

  const isEdit = Boolean(existingBroker ?? initialValues?.siteId);
  const isLeafEditMode =
    isEdit &&
    Boolean(existingBroker) &&
    existingBroker?.parentBrokerId !== null &&
    !existingBroker?.isSystemRoot;
  const isPending = createSite.isPending || updateSite.isPending || forkBroker.isPending;
  const systemDefaults = trpc.systemDefaults.get.useQuery(undefined, {
    enabled: !isEdit,
  });

  useEffect(() => {
    if (isEdit || !systemDefaults.data) return;
    setBrokerKind((current) => current || systemDefaults.data.brokerKind || '');
    setIngestDirection((current) => current || systemDefaults.data.ingestDirection || '');
    setThroughputTier((current) => current || systemDefaults.data.throughputTier || '');
    setRetentionPeriod((current) => current || systemDefaults.data.retentionPeriod || '');
    if (!nameTouched) {
      setName((current) => current || 'Default Broker');
    }
  }, [isEdit, nameTouched, systemDefaults.data]);

  useEffect(() => {
    if (!existingBroker?.mqttCert) {
      setCertThumbprint('');
      return;
    }
    const mqttCert = existingBroker.mqttCert;
    void (async () => {
      try {
        const buffer = new TextEncoder().encode(mqttCert);
        const digest = await crypto.subtle.digest('SHA-256', buffer);
        const hex = Array.from(new Uint8Array(digest))
          .map((byte) => byte.toString(16).padStart(2, '0'))
          .join('');
        setCertThumbprint(hex.slice(0, 8));
      } catch {
        setCertThumbprint(mqttCert.slice(0, 8));
      }
    })();
  }, [existingBroker?.mqttCert]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    try {
      if (isEdit && initialValues?.siteId) {
        await updateSite.mutateAsync({
          orgId,
          siteId: initialValues.siteId,
          name,
          brokerKind: (brokerKind as 'MOSQUITTO' | 'EMQX') || undefined,
          ingestDirection: (ingestDirection as 'UNI' | 'BI') || undefined,
          throughputTier: (throughputTier as 'LOW' | 'MID' | 'HIGH') || undefined,
          retentionPeriod: (retentionPeriod as '1m' | '1h' | '1d' | '7d' | '30d') || undefined,
          ...(isLeafEditMode
            ? {}
            : {
                endpoint: undefined,
                controlaiTenantId: undefined,
                mqttUserId: undefined,
                mqttPassword: undefined,
                mqttCert: undefined,
              }),
        });
      } else {
        await createSite.mutateAsync({
          orgId,
          siteGroupId,
          name,
          brokerKind: (brokerKind as 'MOSQUITTO' | 'EMQX') || undefined,
          ingestDirection: (ingestDirection as 'UNI' | 'BI') || undefined,
          throughputTier: (throughputTier as 'LOW' | 'MID' | 'HIGH') || undefined,
          retentionPeriod:
            (retentionPeriod as '1m' | '1h' | '1d' | '7d' | '30d') || undefined,
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '브로커 저장에 실패했습니다');
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {error && (
        <div role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
          {error}
        </div>
      )}

      <div className="space-y-2">
        <Label htmlFor="site-name">브로커 이름</Label>
        <Input
          id="site-name"
          required
          value={name}
            onChange={(e) => {
              setNameTouched(true);
              setName(e.target.value);
            }}
            placeholder="Building A — Floor 3"
          />
        </div>

      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label htmlFor="broker-kind">종류</Label>
          <select
            id="broker-kind"
            className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
            value={brokerKind}
            onChange={(e) => setBrokerKind(e.target.value)}
          >
            <option value="">종류 선택</option>
            {BROKER_KINDS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-2">
          <Label htmlFor="ingest-direction">수집 방향</Label>
          <select
            id="ingest-direction"
            className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
            value={ingestDirection}
            onChange={(e) => setIngestDirection(e.target.value)}
          >
            <option value="">방향 선택</option>
            {INGEST_DIRECTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-2">
          <Label htmlFor="throughput-tier">처리량 등급</Label>
          <select
            id="throughput-tier"
            className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
            value={throughputTier}
            onChange={(e) => setThroughputTier(e.target.value)}
          >
            <option value="">등급 선택</option>
            {THROUGHPUT_TIERS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-2">
          <Label htmlFor="retention-period">보존 기간</Label>
          <select
            id="retention-period"
            className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
            value={retentionPeriod}
            onChange={(e) => setRetentionPeriod(e.target.value)}
          >
            <option value="">보존 기간 선택</option>
            {RETENTION_PERIODS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {isLeafEditMode && (
        <div className="space-y-3 rounded-md border border-border/60 bg-muted/30 p-4">
          <p className="text-xs text-muted-foreground">시스템 루트에서 상속</p>
          <div className="space-y-1 text-sm">
            <p>endpoint: {existingBroker?.endpoint || '-'}</p>
            <p>controlaiTenantId: {existingBroker?.controlaiTenantId || '-'}</p>
            <p>cert thumbprint: {certThumbprint || '-'}</p>
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              if (!existingBroker?.id) return;
              void forkBroker.mutateAsync({ orgId, brokerId: existingBroker.id });
            }}
            disabled={forkBroker.isPending}
          >
            포크하여 ID 편집
          </Button>
        </div>
      )}

      <Button type="submit" disabled={isPending} className="w-full">
        {isPending ? (
          <><Loader2 className="mr-2 h-4 w-4 animate-spin" />{isEdit ? '저장 중…' : '생성 중…'}</>
        ) : (
          isEdit ? '변경 사항 저장' : '브로커 추가'
        )}
      </Button>
    </form>
  );
}

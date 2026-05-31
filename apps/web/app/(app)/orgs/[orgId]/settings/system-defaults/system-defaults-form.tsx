'use client';

import { useEffect, useState } from 'react';
import { trpc } from '@/lib/trpc/client';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Loader2 } from 'lucide-react';

const UNSET = '(미설정)';

interface SystemDefaultsValues {
  brokerKind: string | null;
  ingestDirection: string | null;
  throughputTier: string | null;
  retentionPeriod: string | null;
  name: string;
  endpointURL: string | null;
  mqttCert: string | null;
  mqttKey?: string | null;
  tlsServername?: string | null;
  controlaiTenantId: string | null;
  controlaiSiteId?: string | null;
}

interface Props {
  initialValues: SystemDefaultsValues;
}

export function SystemDefaultsForm({ initialValues }: Props) {
  const [name, setName] = useState(initialValues.name);
  const [brokerKind, setBrokerKind] = useState(initialValues.brokerKind ?? 'MOSQUITTO');
  const [ingestDirection, setIngestDirection] = useState(initialValues.ingestDirection ?? 'BI');
  const [throughputTier, setThroughputTier] = useState(initialValues.throughputTier ?? 'MID');
  const [retentionPeriod, setRetentionPeriod] = useState(initialValues.retentionPeriod ?? 'D1');

  const updateMutation = trpc.systemDefaults.update.useMutation({
    onSuccess: () => toast.success('시스템 기본값이 저장되었습니다.'),
    onError: (error) => toast.error(error.message),
  });

  const [certThumbprint, setCertThumbprint] = useState(UNSET);

  useEffect(() => {
    const cert = initialValues.mqttCert;
    if (!cert) {
      setCertThumbprint(UNSET);
      return;
    }

    const compute = async () => {
      if (!window.crypto?.subtle) {
        setCertThumbprint(cert.slice(0, 8));
        return;
      }
      const bytes = new TextEncoder().encode(cert);
      const digest = await window.crypto.subtle.digest('SHA-256', bytes);
      const hex = Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
      setCertThumbprint(hex.slice(0, 8));
    };

    void compute().catch(() => setCertThumbprint(cert.slice(0, 8)));
  }, [initialValues.mqttCert]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    await updateMutation.mutateAsync({ name, brokerKind, ingestDirection, throughputTier, retentionPeriod } as any);
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-base font-semibold">기본 메타 정보</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="default-broker-name">브로커 이름</Label>
              <Input id="default-broker-name" value={name} onChange={(e) => setName(e.target.value)} required />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="default-broker-kind">종류</Label>
                <select id="default-broker-kind" className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm" value={brokerKind} onChange={(e) => setBrokerKind(e.target.value)}>
                  <option value="MOSQUITTO">Mosquitto</option>
                  <option value="EMQX">EMQX</option>
                </select>
              </div>

              <div className="space-y-2">
                <Label htmlFor="default-ingest-direction">수집 방향</Label>
                <select id="default-ingest-direction" className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm" value={ingestDirection} onChange={(e) => setIngestDirection(e.target.value)}>
                  <option value="UNI">Unidirectional</option>
                  <option value="BI">Bidirectional</option>
                </select>
              </div>

              <div className="space-y-2">
                <Label htmlFor="default-throughput-tier">처리량 등급</Label>
                <select id="default-throughput-tier" className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm" value={throughputTier} onChange={(e) => setThroughputTier(e.target.value)}>
                  <option value="LOW">Low (&lt;1k msg/s)</option>
                  <option value="MID">Mid (&lt;10k msg/s)</option>
                  <option value="HIGH">High (&gt;10k msg/s)</option>
                </select>
              </div>

              <div className="space-y-2">
                <Label htmlFor="default-retention-period">보존 기간</Label>
                <select id="default-retention-period" className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm" value={retentionPeriod} onChange={(e) => setRetentionPeriod(e.target.value)}>
                  <option value="1m">1 minute</option>
                  <option value="1h">1 hour</option>
                  <option value="1d">1 day</option>
                  <option value="7d">7 days</option>
                  <option value="30d">30 days</option>
                </select>
              </div>
            </div>

            <Button type="submit" disabled={updateMutation.isPending}>
              {updateMutation.isPending ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />저장 중…</> : '저장'}
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base font-semibold">브로커 식별 정보</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          <p><span className="text-muted-foreground">Endpoint URL:</span> {initialValues.endpointURL ?? UNSET}</p>
          <p><span className="text-muted-foreground">controlaiTenantId:</span> {initialValues.controlaiTenantId ?? UNSET}</p>
          <p><span className="text-muted-foreground">Cert thumbprint:</span> {certThumbprint}</p>
        </CardContent>
      </Card>

      <div>
        {/* TODO: Apply 파이프라인에서 단일 브로커 재프로비저닝 동선 연결 */}
        <Button disabled title="Apply 파이프라인 통합 예정">사보이드 데몬에 재프로비저닝</Button>
      </div>
    </div>
  );
}

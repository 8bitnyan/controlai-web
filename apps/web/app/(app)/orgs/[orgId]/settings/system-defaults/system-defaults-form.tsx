'use client';

import { useEffect, useState } from 'react';
import { trpc } from '@/lib/trpc/client';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Loader2, Eye, EyeOff, Copy, Download } from 'lucide-react';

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
  const [showCa, setShowCa] = useState(false);
  const [showCert, setShowCert] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const boardTemplateQuery = trpc.systemDefaults.getBoardProvisioningTemplate.useQuery();
  const rotateBoardCertMutation = trpc.systemDefaults.rotateBoardCert.useMutation({
    onSuccess: async () => {
      toast.success('인증서가 재발급되었습니다. 모든 보드를 재플래시해야 합니다.');
      await boardTemplateQuery.refetch();
    },
    onError: (error) => toast.error(error.message),
  });
  const boardTemplate = boardTemplateQuery.data;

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

  async function copyText(value: string) {
    await navigator.clipboard.writeText(value);
    toast.success('복사되었습니다.');
  }

  function downloadPem(filename: string, content: string) {
    const blob = new Blob([content], { type: 'application/x-pem-file' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function rotateCert() {
    const ok = window.confirm('인증서 재발급 시 기존 인증서로 설정된 보드는 모두 재플래시가 필요합니다. 계속하시겠습니까?');
    if (!ok) return;
    await rotateBoardCertMutation.mutateAsync();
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
          <CardTitle className="text-base font-semibold">보드 프로비저닝 템플릿 (모든 보드 공유)</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          {boardTemplateQuery.isLoading && (
            <p className="flex items-center gap-2 text-muted-foreground">
              <Loader2 className="h-3.5 w-3.5 animate-spin" /> 인증서 번들 불러오는 중…
            </p>
          )}
          {boardTemplateQuery.isError && (
            <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 p-2 text-destructive">
              {boardTemplateQuery.error.message}
            </p>
          )}
          {boardTemplate?.ready === false && (
            <p className="text-muted-foreground">{boardTemplate.reason}</p>
          )}
          {boardTemplate?.ready === true && (
            <div className="space-y-3">
              <div className="space-y-1">
                <Label>Endpoint URL</Label>
                <div className="flex gap-2"><Input readOnly value={boardTemplate.endpointURL} /><Button type="button" variant="outline" onClick={() => copyText(boardTemplate.endpointURL)}>복사</Button></div>
              </div>
              <div className="space-y-1">
                <Label>GROUP_ID</Label>
                <div className="flex gap-2"><Input readOnly value={boardTemplate.groupId} /><Button type="button" variant="outline" onClick={() => copyText(boardTemplate.groupId)}>복사</Button></div>
              </div>
              <CertField
                title="CA (루트 인증서)"
                filename="ca.pem"
                description="브로커의 서버 인증서를 검증하는 신뢰 루트입니다."
                value={boardTemplate.caPem}
                shown={showCa}
                onToggle={() => setShowCa((v) => !v)}
                onCopy={() => copyText(boardTemplate.caPem)}
                onDownload={() => downloadPem('ca.pem', boardTemplate.caPem)}
              />
              <CertField
                title="공개키 인증서 (클라이언트 cert)"
                filename="cert.pem"
                description="보드가 브로커에 자신을 증명하기 위해 제시하는 mTLS 클라이언트 인증서입니다."
                value={boardTemplate.certPem}
                shown={showCert}
                onToggle={() => setShowCert((v) => !v)}
                onCopy={() => copyText(boardTemplate.certPem)}
                onDownload={() => downloadPem('cert.pem', boardTemplate.certPem)}
              />
              <CertField
                title="개인키 (Private Key)"
                filename="key.pem"
                description="공개키 인증서와 짝을 이루는 비밀키입니다. 보드 플래시 외에는 절대 외부에 노출하지 마세요."
                value={boardTemplate.keyPem}
                shown={showKey}
                onToggle={() => setShowKey((v) => !v)}
                onCopy={() => copyText(boardTemplate.keyPem)}
                onDownload={() => downloadPem('key.pem', boardTemplate.keyPem)}
                sensitive
              />
              <p><span className="text-muted-foreground">Fingerprint:</span> {boardTemplate.fingerprint}</p>
              <p><span className="text-muted-foreground">Not after:</span> {boardTemplate.notAfter ? new Date(boardTemplate.notAfter).toLocaleString() : UNSET}</p>
              <Button type="button" onClick={rotateCert} disabled={rotateBoardCertMutation.isPending}>
                {rotateBoardCertMutation.isPending ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />재발급 중…</> : '인증서 재발급'}
              </Button>
            </div>
          )}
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

interface CertFieldProps {
  title: string;
  filename: string;
  description: string;
  value: string;
  shown: boolean;
  onToggle: () => void;
  onCopy: () => void;
  onDownload: () => void;
  sensitive?: boolean;
}

function CertField({ title, filename, description, value, shown, onToggle, onCopy, onDownload, sensitive }: CertFieldProps) {
  return (
    <div className={`space-y-2 rounded-md border p-3 ${sensitive ? 'border-amber-300 bg-amber-50/40' : ''}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2 text-sm font-medium">
            {title}
            <span className="font-mono text-xs text-muted-foreground">{filename}</span>
          </div>
          <p className={`text-xs ${sensitive ? 'text-amber-700' : 'text-muted-foreground'}`}>
            {sensitive ? '⚠️ ' : ''}{description}
          </p>
        </div>
        <div className="flex gap-2">
          <Button type="button" size="sm" variant={shown ? 'default' : 'outline'} onClick={onToggle}>
            {shown ? <><EyeOff className="mr-1.5 h-3.5 w-3.5" />숨기기</> : <><Eye className="mr-1.5 h-3.5 w-3.5" />값 보기</>}
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={onCopy}>
            <Copy className="mr-1.5 h-3.5 w-3.5" />복사
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={onDownload}>
            <Download className="mr-1.5 h-3.5 w-3.5" />다운로드
          </Button>
        </div>
      </div>
      {shown && (
        <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-all rounded border bg-background p-2 font-mono text-[11px] leading-snug">
          {value}
        </pre>
      )}
    </div>
  );
}

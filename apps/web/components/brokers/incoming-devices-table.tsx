'use client';

import React, { Fragment, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Copy, Check } from 'lucide-react';
import type { IncomingDevice, IncomingDeviceStatus } from '@controlai-web/db';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';

type Props = {
  rows: IncomingDevice[];
  onLink: (id: string) => void;
  onRegister: (id: string) => void;
  onDismiss: (id: string) => void;
  onPin: (id: string) => void;
  statusFilter?: IncomingDeviceStatus[];
  onStatusFilterToggle?: () => void;
};

const statusLabel: Record<IncomingDeviceStatus, string> = {
  NEW: '신규',
  LINKED: '연결됨',
  DISMISSED: '무시됨',
  PINNED: '고정됨',
};

const COL_COUNT = 8;

/**
 * Pretty-print a JSON value with the two normalizations the rest of the app
 * uses (LiveBrokerLog / device-tree): Node Buffer wire-form → uppercase hex,
 * and 12-byte numeric arrays (DAEJAK hwid buffers) → uppercase hex. BigInts
 * stringify rather than throw. Keeping the helper local matches the existing
 * pattern; promote to a shared util later if a fourth caller appears.
 */
function prettifyJson(value: unknown): string {
  return JSON.stringify(
    value,
    (_k, v) => {
      if (
        v &&
        typeof v === 'object' &&
        !Array.isArray(v) &&
        (v as { type?: unknown }).type === 'Buffer' &&
        Array.isArray((v as { data?: unknown[] }).data)
      ) {
        const bytes = (v as { data: number[] }).data;
        return `0x${bytes.map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
      }
      if (Array.isArray(v) && v.length === 12 && v.every((n) => typeof n === 'number' && n >= 0 && n <= 255)) {
        return `0x${(v as number[]).map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
      }
      if (typeof v === 'bigint') return v.toString();
      return v;
    },
    2,
  );
}

function PayloadViewer({ value }: { value: unknown }) {
  const [copied, setCopied] = useState(false);
  const isTruncated =
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    (value as { _truncated?: unknown })._truncated === true;
  const text = useMemo(() => {
    try {
      return prettifyJson(value);
    } catch {
      return String(value);
    }
  }, [value]);
  const byteLen = text.length;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    } catch {
      /* clipboard blocked — silently ignore */
    }
  };

  if (value === null || value === undefined) {
    return (
      <div className="rounded border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
        페이로드가 비어 있습니다.
      </div>
    );
  }

  return (
    <div className="rounded border bg-background">
      <div className="flex items-center justify-between border-b bg-muted/40 px-3 py-1.5 text-[11px] text-muted-foreground">
        <span className="flex items-center gap-2">
          <span className="font-medium text-foreground">디코딩된 페이로드</span>
          <span className="font-mono">JSON · {byteLen.toLocaleString()}B</span>
          {isTruncated ? (
            <Badge variant="destructive" className="px-1.5 py-0 text-[10px]">
              truncated
            </Badge>
          ) : null}
        </span>
        <Button
          size="sm"
          variant="ghost"
          className="h-6 px-2 text-[11px]"
          onClick={copy}
          aria-label="페이로드 복사"
        >
          {copied ? (
            <>
              <Check className="mr-1 h-3 w-3" /> 복사됨
            </>
          ) : (
            <>
              <Copy className="mr-1 h-3 w-3" /> 복사
            </>
          )}
        </Button>
      </div>
      <pre className="max-h-96 overflow-auto whitespace-pre p-3 font-mono text-[11px] leading-snug">
        {text}
      </pre>
    </div>
  );
}

export function IncomingDevicesTable({ rows, onLink, onRegister, onDismiss, onPin, statusFilter, onStatusFilterToggle }: Props) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const hasStatusFilter = useMemo(() => Boolean(statusFilter && statusFilter.length > 0), [statusFilter]);

  if (rows.length === 0) {
    return (
      <p className="rounded border border-dashed py-8 text-center text-sm text-muted-foreground">
        아직 들어온 디바이스가 없습니다. 브로커 풀에서 디바이스 신호가 감지되면 여기에 표시됩니다.
      </p>
    );
  }

  return (
    <div className="space-y-3">
      <Button variant="outline" size="sm" onClick={onStatusFilterToggle} aria-label="상태 필터 토글">
        상태 필터 {hasStatusFilter ? '켜짐' : '꺼짐'}
      </Button>
      <div className="overflow-hidden rounded-lg border">
        <table className="w-full text-sm">
          <thead className="bg-muted/50">
            <tr className="border-b">
              <th className="w-8 px-2 py-2"></th>
              <th className="px-3 py-2 text-left font-medium text-muted-foreground">hwid</th>
              <th className="px-3 py-2 text-left font-medium text-muted-foreground">상태</th>
              <th className="px-3 py-2 text-left font-medium text-muted-foreground">처음 감지</th>
              <th className="px-3 py-2 text-left font-medium text-muted-foreground">마지막 감지</th>
              <th className="px-3 py-2 text-left font-medium text-muted-foreground">마지막 토픽</th>
              <th className="px-3 py-2 text-left font-medium text-muted-foreground">type</th>
              <th className="px-3 py-2 text-right font-medium text-muted-foreground">액션</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const isOpen = !!expanded[row.id];
              const snippet = row.lastPayloadSnippet as unknown;
              const fwType =
                snippet && typeof snippet === 'object' && 'type' in (snippet as object) && typeof (snippet as { type: unknown }).type === 'string'
                  ? (snippet as { type: string }).type
                  : null;
              return (
                <Fragment key={row.id}>
                  <tr
                    className={cn('border-b transition-colors hover:bg-muted/30', isOpen && 'bg-muted/20')}
                  >
                    <td className="px-2 py-2 align-top">
                      <button
                        type="button"
                        aria-label={isOpen ? '페이로드 접기' : '페이로드 펼치기'}
                        onClick={() => setExpanded((prev) => ({ ...prev, [row.id]: !prev[row.id] }))}
                        className="flex h-5 w-5 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
                      >
                        {isOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                      </button>
                    </td>
                    <td className="px-3 py-2 align-top font-mono text-xs">{row.hwid}</td>
                    <td className="px-3 py-2 align-top">
                      <Badge variant="secondary">{statusLabel[row.status]}</Badge>
                    </td>
                    <td className="px-3 py-2 align-top text-xs text-muted-foreground">
                      {new Date(row.firstSeenAt).toLocaleString()}
                    </td>
                    <td className="px-3 py-2 align-top text-xs text-muted-foreground">
                      {new Date(row.lastSeenAt).toLocaleString()}
                    </td>
                    <td
                      className="max-w-[280px] px-3 py-2 align-top font-mono text-[11px] text-muted-foreground"
                      title={row.lastTopic ?? ''}
                    >
                      <span className="block truncate">{row.lastTopic ?? '—'}</span>
                    </td>
                    <td className="px-3 py-2 align-top">
                      {fwType ? (
                        <span className="rounded bg-sky-500/10 px-1.5 py-0.5 font-mono text-[10px] text-sky-700 dark:text-sky-300">
                          {fwType}
                        </span>
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-3 py-2 align-top">
                      <div className="flex justify-end">
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="outline" size="sm">
                              액션
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent>
                            <DropdownMenuItem onClick={() => onLink(row.id)}>기존 디바이스에 연결</DropdownMenuItem>
                            <DropdownMenuItem onClick={() => onRegister(row.id)}>새 디바이스로 등록</DropdownMenuItem>
                            <DropdownMenuItem onClick={() => onDismiss(row.id)}>무시</DropdownMenuItem>
                            <DropdownMenuItem onClick={() => onPin(row.id)}>고정</DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    </td>
                  </tr>
                  {isOpen ? (
                    <tr className="border-b bg-muted/10">
                      <td></td>
                      <td colSpan={COL_COUNT - 1} className="px-3 py-3">
                        <PayloadViewer value={snippet} />
                      </td>
                    </tr>
                  ) : null}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

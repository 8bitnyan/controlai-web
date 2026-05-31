'use client';

import React, { useMemo, useState } from 'react';
import type { IncomingDevice, IncomingDeviceStatus } from '@controlai-web/db';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';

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

export function IncomingDevicesTable({ rows, onLink, onRegister, onDismiss, onPin, statusFilter, onStatusFilterToggle }: Props) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const hasStatusFilter = useMemo(() => Boolean(statusFilter && statusFilter.length > 0), [statusFilter]);

  if (rows.length === 0) {
    return <p>아직 들어온 디바이스가 없습니다. 브로커 풀에서 디바이스 신호가 감지되면 여기에 표시됩니다.</p>;
  }

  return (
    <div className="space-y-3">
      <Button variant="outline" size="sm" onClick={onStatusFilterToggle} aria-label="상태 필터 토글">
        상태 필터 {hasStatusFilter ? '켜짐' : '꺼짐'}
      </Button>
      <table className="w-full text-sm">
        <thead>
          <tr>
            <th>hwid</th><th>상태</th><th>처음 감지</th><th>마지막 감지</th><th>마지막 토픽</th><th>페이로드 미리보기</th><th>액션</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <td>{row.hwid}</td>
              <td><Badge variant="secondary">{statusLabel[row.status]}</Badge></td>
              <td>{new Date(row.firstSeenAt).toLocaleString()}</td>
              <td>{new Date(row.lastSeenAt).toLocaleString()}</td>
              <td>{row.lastTopic ?? '-'}</td>
              <td>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setExpanded((prev) => ({ ...prev, [row.id]: !prev[row.id] }))}
                >
                  {expanded[row.id] ? '접기' : '보기'}
                </Button>
                {expanded[row.id] ? <pre>{JSON.stringify(row.lastPayloadSnippet, null, 2)}</pre> : null}
              </td>
              <td>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline" size="sm">액션</Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent>
                    <DropdownMenuItem onClick={() => onLink(row.id)}>기존 디바이스에 연결</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => onRegister(row.id)}>새 디바이스로 등록</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => onDismiss(row.id)}>무시</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => onPin(row.id)}>고정</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

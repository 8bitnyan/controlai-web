'use client';

/**
 * useReprovision — React hook for reprovisioning a factory-unclaimed board over USB.
 *
 * Fetches the org-broker groupId/endpointURL + system-default cert via
 * gateway.getDefaultProvisioningBundle, then drives BOARD_PROVISION_SEQUENCE
 * over Web Serial (same machinery as useProvisioning). Does NOT record a
 * provisioning success/failure audit event since the board is not yet a
 * registered gateway in this org.
 *
 * Usage:
 *   const { state, start, retry, cancel } = useReprovision({ orgId, siteGroupId });
 */

import { useCallback, useEffect, useReducer, useRef } from 'react';

import { trpc } from '@/lib/trpc/client';
import {
  BOARD_SERIAL_OPTIONS,
  BOARD_OPEN_SETTLE_DELAY_MS,
} from '../../../../packages/api/src/lib/board-cli-spec';

import { CliSession } from './cli-session';
import {
  getSerialPortAdapter,
  PORT_REQUEST_CANCELLED,
  type SerialPortHandle,
} from './serial-port-adapter';
import {
  INITIAL_STATE,
  provisioningReducer,
  type ProvisioningState,
} from './provisioning-reducer';
import { runReprovisionSequence } from './reprovision-sequence';

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export interface UseReprovisionOptions {
  orgId: string;
  siteGroupId: string;
}

export function useReprovision(options: UseReprovisionOptions): {
  state: ProvisioningState;
  start: () => Promise<void>;
  retry: () => void;
  cancel: () => Promise<void>;
} {
  const { orgId, siteGroupId } = options;
  const [state, dispatch] = useReducer(provisioningReducer, INITIAL_STATE);
  const utils = trpc.useUtils();
  const sessionRef = useRef<CliSession | null>(null);
  const handleRef = useRef<SerialPortHandle | null>(null);

  const cleanup = useCallback(async () => {
    const session = sessionRef.current;
    const handle = handleRef.current;
    sessionRef.current = null;
    handleRef.current = null;
    if (session) await session.dispose().catch(() => undefined);
    if (handle) await handle.close().catch(() => undefined);
  }, []);

  const start = useCallback(async () => {
    dispatch({ type: 'START_REQUESTING_PORT' });
    let currentStep: ProvisioningState['step'] = 'REQUESTING_PORT';

    try {
      // ── 1. Fetch default provisioning bundle (server query) ───────────────
      const bundle = await utils.gateway.getDefaultProvisioningBundle.fetch({ orgId, siteGroupId });

      // ── 2. Acquire serial port ────────────────────────────────────────────
      const adapter = getSerialPortAdapter();
      const handle = await adapter.requestPort();
      handleRef.current = handle;
      dispatch({ type: 'PORT_ACQUIRED' });

      // ── 3. Open port ──────────────────────────────────────────────────────
      currentStep = 'OPENING_PORT';
      await handle.open(BOARD_SERIAL_OPTIONS);
      await delay(BOARD_OPEN_SETTLE_DELAY_MS);
      dispatch({ type: 'PORT_OPENED' });

      // ── 4. Probe for CLI prompt ───────────────────────────────────────────
      const session = new CliSession(handle);
      sessionRef.current = session;
      session.on('line', (line) => dispatch({ type: 'CONSOLE_LINE_APPENDED', line }));

      currentStep = 'PROBING';
      const PROBE_DEADLINE_MS = 20000;
      const sawAppPrompt = await new Promise<boolean>((resolve) => {
        let done = false;
        let sawBootloader = false;
        const off = session.on('line', (line: string) => {
          if (done) return;
          if (/^CLI>/i.test(line.trim())) {
            done = true;
            off();
            resolve(true);
            return;
          }
          if (/^bootloader>/i.test(line.trim())) {
            sawBootloader = true;
          }
        });
        setTimeout(() => {
          if (done) return;
          done = true;
          off();
          resolve(false);
        }, PROBE_DEADLINE_MS);
        setTimeout(() => {
          if (done || sawBootloader) return;
          session.writeLine('').catch(() => undefined);
        }, 500);
      });

      if (!sawAppPrompt) {
        throw new Error(
          '애플리케이션 CLI 프롬프트(CLI>)를 받지 못했습니다. 보드가 bootloader 모드에 멈춰 있거나 부팅이 실패했습니다. 보드를 리셋하고 재시도하세요.',
        );
      }
      dispatch({ type: 'PROBE_SUCCEEDED' });

      // best-effort: stop gateway runtime so it doesn't interfere
      try {
        await session.sendCommand('stop', { timeoutMs: 3000, successRegex: /\b(stopped|manual|ok)\b/i });
      } catch {
        // non-critical
      }

      currentStep = 'READING_DEVICE_INFO';
      dispatch({ type: 'DEVICE_INFO_READ' });

      // ── 5. Run the provisioning sequence ─────────────────────────────────
      await runReprovisionSequence(session, bundle, (event) => {
        switch (event.kind) {
          case 'item_started':
            currentStep = event.step;
            dispatch({ type: 'ITEM_STARTED', step: event.step });
            break;
          case 'chunk_progress':
            dispatch({ type: 'CHUNK_PROGRESS', sent: event.sent, total: event.total, itemId: event.itemId });
            break;
          case 'item_completed':
            dispatch({ type: 'ITEM_COMPLETED', step: event.step });
            break;
          case 'reboot_sent':
            dispatch({ type: 'REBOOT_SENT' });
            break;
        }
      });

      await cleanup();
    } catch (error) {
      if (error === PORT_REQUEST_CANCELLED) {
        dispatch({ type: 'RESET' });
        return;
      }
      const reason = error instanceof Error ? error.message : String(error);
      dispatch({ type: 'STEP_FAILED', step: currentStep, reason });
      await cleanup();
    }
  }, [cleanup, orgId, siteGroupId, utils.gateway.getDefaultProvisioningBundle]);

  const retry = useCallback(() => {
    dispatch({ type: 'RESET' });
  }, []);

  const cancel = useCallback(async () => {
    await cleanup();
    dispatch({ type: 'RESET' });
  }, [cleanup]);

  useEffect(() => {
    const active = !['IDLE', 'DONE', 'ERROR'].includes(state.step);
    if (!active) return;
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [state.step]);

  return { state, start, retry, cancel };
}

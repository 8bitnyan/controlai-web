/**
 * Pure reprovision sequence logic for factory-unclaimed boards.
 *
 * Runs BOARD_PROVISION_SEQUENCE (group_id → broker → certca → certclient →
 * certkey → reboot) over an already-open CliSession, using the org's broker
 * groupId/endpointURL and the system-default cert hex chunks.
 *
 * Extracted as a pure function so it can be tested without React hooks or a
 * real serial port (use MockSerialPortAdapter in tests).
 */

import {
  BOARD_PROVISION_SEQUENCE,
  BOARD_INTER_CHUNK_DELAY_MS,
  BOARD_POST_CHUNK_OPEN_DELAY_MS,
  BOARD_POST_CHUNK_CLOSE_DELAY_MS,
  BOARD_INTER_COMMAND_DELAY_MS,
  BOARD_PRE_REBOOT_DELAY_MS,
  BOARD_CHUNKED_SUCCESS_REGEX,
  BOARD_DEFAULT_FAILURE_REGEX,
  buildSingleCommandLine,
} from '../../../../packages/api/src/lib/board-cli-spec';
import type { CliSession } from './cli-session';
import type { ProvisioningStep } from './provisioning-reducer';

/** Provisioning bundle shape — mirrors gateway.getProvisioningBundle return. */
export interface ReprovisionBundle {
  groupId: string;
  endpointURL: string;
  rootCaHex: string[];
  clientCertHex: string[];
  clientKeyHex: string[];
}

export type ReprovisionProgressEvent =
  | { kind: 'item_started'; step: ProvisioningStep }
  | { kind: 'chunk_progress'; sent: number; total: number; itemId: string }
  | { kind: 'item_completed'; step: ProvisioningStep }
  | { kind: 'reboot_sent' };

function mapItemToStep(
  itemId: (typeof BOARD_PROVISION_SEQUENCE)[number]['itemId'],
): ProvisioningStep {
  switch (itemId) {
    case 'group_id':  return 'SENDING_GROUP_ID';
    case 'broker':    return 'SENDING_BROKER';
    case 'certca':    return 'SENDING_CERTCA';
    case 'certclient': return 'SENDING_CERTCLIENT';
    case 'certkey':   return 'SENDING_CERTKEY';
    case 'reboot':    return 'REBOOTING';
    default:          return 'REBOOTING';
  }
}

export interface RunReprovisionOptions {
  /**
   * Optional delay function — override in tests to skip real waits.
   * Defaults to a real `setTimeout`-based delay.
   */
  delay?: (ms: number) => Promise<void>;
}

/**
 * Execute the full board provisioning sequence over an open CliSession.
 *
 * @param session  Open CliSession (caller is responsible for opening/closing).
 * @param bundle   Provisioning bundle (groupId, endpointURL, hex cert arrays).
 * @param onProgress  Optional callback invoked after each meaningful event.
 * @param options  Optional configuration (e.g. custom delay for tests).
 */
export async function runReprovisionSequence(
  session: CliSession,
  bundle: ReprovisionBundle,
  onProgress?: (event: ReprovisionProgressEvent) => void,
  options?: RunReprovisionOptions,
): Promise<void> {
  const delay = options?.delay ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));

  for (let seqIndex = 0; seqIndex < BOARD_PROVISION_SEQUENCE.length; seqIndex += 1) {
    const cmd = BOARD_PROVISION_SEQUENCE[seqIndex]!;
    const step = mapItemToStep(cmd.itemId);

    if (seqIndex > 0) {
      await delay(BOARD_INTER_COMMAND_DELAY_MS);
    }

    onProgress?.({ kind: 'item_started', step });

    if (cmd.kind === 'single') {
      const value = cmd.itemId === 'group_id' ? bundle.groupId : bundle.endpointURL;
      await session.sendCommand(buildSingleCommandLine(cmd, value), {
        timeoutMs: 8000,
        successRegex: /\b(set to:|saved|ok)\b/i,
        failureRegex: BOARD_DEFAULT_FAILURE_REGEX,
      });
      onProgress?.({ kind: 'item_completed', step });
    } else if (cmd.kind === 'chunked') {
      const hex =
        cmd.itemId === 'certca'
          ? bundle.rootCaHex
          : cmd.itemId === 'certclient'
            ? bundle.clientCertHex
            : bundle.clientKeyHex;

      await session.sendCommand(cmd.openCommand, {
        timeoutMs: 5000,
        failureRegex: BOARD_DEFAULT_FAILURE_REGEX,
      });

      await delay(BOARD_POST_CHUNK_OPEN_DELAY_MS);

      for (let chunkIdx = 0; chunkIdx < hex.length; chunkIdx += 1) {
        await session.writeLine(hex[chunkIdx]!);
        onProgress?.({ kind: 'chunk_progress', sent: chunkIdx + 1, total: hex.length, itemId: cmd.itemId });
        if (chunkIdx < hex.length - 1) {
          await delay(BOARD_INTER_CHUNK_DELAY_MS);
        }
      }

      await session.sendCommand(cmd.closeCommand, {
        timeoutMs: 15000,
        successRegex: BOARD_CHUNKED_SUCCESS_REGEX,
        failureRegex: BOARD_DEFAULT_FAILURE_REGEX,
      });

      await delay(BOARD_POST_CHUNK_CLOSE_DELAY_MS);
      onProgress?.({ kind: 'item_completed', step });
    } else {
      // reboot — plain command, no ACK expected
      await delay(BOARD_PRE_REBOOT_DELAY_MS);
      await session.writeLine(cmd.command);
      onProgress?.({ kind: 'reboot_sent' });
    }
  }
}

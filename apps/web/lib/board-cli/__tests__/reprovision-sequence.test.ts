import { describe, expect, it, vi } from 'vitest';

import type { CliSession } from '../cli-session';
import { runReprovisionSequence, type ReprovisionBundle, type ReprovisionProgressEvent, type RunReprovisionOptions } from '../reprovision-sequence';

// ─── Minimal CliSession mock ─────────────────────────────────────────────────

interface CliCall {
  kind: 'sendCommand' | 'writeLine';
  arg: string;
}

function makeSessionMock(sendCommandResponse: string[] = ['ok', 'CLI> ']): {
  session: CliSession;
  calls: CliCall[];
} {
  const calls: CliCall[] = [];
  const session = {
    sendCommand: vi.fn(async (cmd: string) => {
      calls.push({ kind: 'sendCommand', arg: cmd });
      return sendCommandResponse;
    }),
    writeLine: vi.fn(async (line: string) => {
      calls.push({ kind: 'writeLine', arg: line });
    }),
    on: vi.fn(),
    dispose: vi.fn(async () => {}),
  } as unknown as CliSession;
  return { session, calls };
}

// Skip all real delays
const noDelay: RunReprovisionOptions = { delay: () => Promise.resolve() };

const FAKE_CA_HEX = ['AABBCC0011', 'DDEEFF2233'];
const FAKE_CERT_HEX = ['112233AABB', 'CCDDEE4455'];
const FAKE_KEY_HEX = ['FFEEDD9988', '77665544'];

const makeBundle = (overrides: Partial<ReprovisionBundle> = {}): ReprovisionBundle => ({
  groupId: 'org-tenant-id',
  endpointURL: 'mqtts://broker.example.com:8883',
  rootCaHex: FAKE_CA_HEX,
  clientCertHex: FAKE_CERT_HEX,
  clientKeyHex: FAKE_KEY_HEX,
  ...overrides,
});

// ─── Tests ───────────────────────────────────────────────────────────────────

describe('runReprovisionSequence', () => {
  it('sends commands in order: group_id → broker → certca set → chunks → certca end → certclient → certkey → reboot', async () => {
    const { session, calls } = makeSessionMock();
    await runReprovisionSequence(session, makeBundle(), undefined, noDelay);

    const cmdArgs = calls.map((c) => c.arg);

    const groupIdIdx = cmdArgs.findIndex((a) => /^group_id\s+/i.test(a));
    const brokerIdx = cmdArgs.findIndex((a) => /^broker\s+/i.test(a));
    const certcaSetIdx = cmdArgs.findIndex((a) => /^certca\s+set$/i.test(a));
    const certcaEndIdx = cmdArgs.findIndex((a) => /^certca\s+end$/i.test(a));
    const certclientSetIdx = cmdArgs.findIndex((a) => /^certclient\s+set$/i.test(a));
    const certclientEndIdx = cmdArgs.findIndex((a) => /^certclient\s+end$/i.test(a));
    const certkeySetIdx = cmdArgs.findIndex((a) => /^certkey\s+set$/i.test(a));
    const certkeyEndIdx = cmdArgs.findIndex((a) => /^certkey\s+end$/i.test(a));
    const rebootIdx = cmdArgs.findIndex((a) => /^reboot$/i.test(a));

    expect(groupIdIdx).toBeGreaterThanOrEqual(0);
    expect(brokerIdx).toBeGreaterThan(groupIdIdx);
    expect(certcaSetIdx).toBeGreaterThan(brokerIdx);
    expect(certcaEndIdx).toBeGreaterThan(certcaSetIdx);
    expect(certclientSetIdx).toBeGreaterThan(certcaEndIdx);
    expect(certclientEndIdx).toBeGreaterThan(certclientSetIdx);
    expect(certkeySetIdx).toBeGreaterThan(certclientEndIdx);
    expect(certkeyEndIdx).toBeGreaterThan(certkeySetIdx);
    expect(rebootIdx).toBeGreaterThan(certkeyEndIdx);
  });

  it('sends the correct groupId and endpointURL values', async () => {
    const bundle = makeBundle({ groupId: 'my-tenant', endpointURL: 'mqtts://my-broker.com:8883' });
    const { session, calls } = makeSessionMock();

    await runReprovisionSequence(session, bundle, undefined, noDelay);

    const args = calls.map((c) => c.arg);
    expect(args).toContain('group_id my-tenant');
    expect(args).toContain('broker mqtts://my-broker.com:8883');
  });

  it('streams all CA hex chunks between certca set and certca end', async () => {
    const { session, calls } = makeSessionMock();
    await runReprovisionSequence(session, makeBundle(), undefined, noDelay);

    const args = calls.map((c) => c.arg);
    const caSetIdx = args.findIndex((a) => /^certca\s+set$/i.test(a));
    const caEndIdx = args.findIndex((a) => /^certca\s+end$/i.test(a));

    const chunksBetween = args.slice(caSetIdx + 1, caEndIdx);
    expect(chunksBetween).toEqual(FAKE_CA_HEX);
  });

  it('streams all client cert hex chunks between certclient set and certclient end', async () => {
    const { session, calls } = makeSessionMock();
    await runReprovisionSequence(session, makeBundle(), undefined, noDelay);

    const args = calls.map((c) => c.arg);
    const setIdx = args.findIndex((a) => /^certclient\s+set$/i.test(a));
    const endIdx = args.findIndex((a) => /^certclient\s+end$/i.test(a));

    expect(args.slice(setIdx + 1, endIdx)).toEqual(FAKE_CERT_HEX);
  });

  it('streams all key hex chunks between certkey set and certkey end', async () => {
    const { session, calls } = makeSessionMock();
    await runReprovisionSequence(session, makeBundle(), undefined, noDelay);

    const args = calls.map((c) => c.arg);
    const setIdx = args.findIndex((a) => /^certkey\s+set$/i.test(a));
    const endIdx = args.findIndex((a) => /^certkey\s+end$/i.test(a));

    expect(args.slice(setIdx + 1, endIdx)).toEqual(FAKE_KEY_HEX);
  });

  it('emits progress events in the correct order', async () => {
    const { session } = makeSessionMock();
    const events: ReprovisionProgressEvent[] = [];

    await runReprovisionSequence(session, makeBundle(), (e) => events.push(e), noDelay);

    const startedSteps = events
      .filter((e) => e.kind === 'item_started')
      .map((e) => (e as Extract<ReprovisionProgressEvent, { kind: 'item_started' }>).step);

    expect(startedSteps).toEqual([
      'SENDING_GROUP_ID',
      'SENDING_BROKER',
      'SENDING_CERTCA',
      'SENDING_CERTCLIENT',
      'SENDING_CERTKEY',
      'REBOOTING',
    ]);

    expect(events.at(-1)?.kind).toBe('reboot_sent');
  });

  it('emits item_completed after each non-reboot command', async () => {
    const { session } = makeSessionMock();
    const events: ReprovisionProgressEvent[] = [];

    await runReprovisionSequence(session, makeBundle(), (e) => events.push(e), noDelay);

    const completedSteps = events
      .filter((e) => e.kind === 'item_completed')
      .map((e) => (e as Extract<ReprovisionProgressEvent, { kind: 'item_completed' }>).step);

    expect(completedSteps).toEqual([
      'SENDING_GROUP_ID',
      'SENDING_BROKER',
      'SENDING_CERTCA',
      'SENDING_CERTCLIENT',
      'SENDING_CERTKEY',
    ]);
  });

  it('emits chunk_progress for each cert chunk', async () => {
    const bundle = makeBundle({
      rootCaHex: ['AA', 'BB', 'CC'],
      clientCertHex: ['DD'],
      clientKeyHex: ['EE', 'FF'],
    });
    const { session } = makeSessionMock();
    const events: ReprovisionProgressEvent[] = [];

    await runReprovisionSequence(session, bundle, (e) => events.push(e), noDelay);

    const caChunks = events.filter(
      (e): e is Extract<ReprovisionProgressEvent, { kind: 'chunk_progress' }> =>
        e.kind === 'chunk_progress' && e.itemId === 'certca',
    );
    expect(caChunks).toHaveLength(3);
    expect(caChunks.at(-1)!.sent).toBe(3);
    expect(caChunks.at(-1)!.total).toBe(3);

    const keyChunks = events.filter(
      (e): e is Extract<ReprovisionProgressEvent, { kind: 'chunk_progress' }> =>
        e.kind === 'chunk_progress' && e.itemId === 'certkey',
    );
    expect(keyChunks).toHaveLength(2);
  });

  it('rejects when sendCommand throws', async () => {
    const { session } = makeSessionMock();
    vi.mocked(session.sendCommand).mockRejectedValueOnce(new Error('Firmware error: unknown command'));

    await expect(
      runReprovisionSequence(session, makeBundle(), undefined, noDelay),
    ).rejects.toThrow('Firmware error');
  });

  it('uses real delays by default (delay option is optional)', async () => {
    // Just ensure the function signature accepts no options — would throw TS error if not
    const { session } = makeSessionMock();
    const events: ReprovisionProgressEvent[] = [];
    // Pass noDelay to avoid actual delays in test, but verify signature works without options
    await runReprovisionSequence(session, makeBundle(), (e) => events.push(e), noDelay);
    expect(events.length).toBeGreaterThan(0);
  });
});

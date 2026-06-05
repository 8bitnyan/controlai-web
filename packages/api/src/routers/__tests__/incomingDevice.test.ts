import { beforeEach, describe, expect, it, vi } from 'vitest';
import { appRouter } from '../../root';
import { writeAudit } from '../../lib/audit-writer';

vi.mock('../../lib/pool-descendants', () => ({ descendantsOfPool: vi.fn() }));
vi.mock('../../lib/daemon-client', () => ({ callDaemon: vi.fn() }));
vi.mock('../../lib/audit-writer', () => ({ writeAudit: vi.fn().mockResolvedValue(undefined) }));

const ORG_ID = 'cmorg000000000000000000001';

function makePrisma(role: 'OWNER' | 'MEMBER' = 'OWNER') {
  const tx = {
    incomingDevice: { update: vi.fn() },
    device: { update: vi.fn(), create: vi.fn() },
  };
  return {
    organizationMember: { findUnique: vi.fn().mockResolvedValue({ role }) },
    incomingDevice: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      update: vi.fn(),
      deleteMany: vi.fn(),
    },
    device: { findMany: vi.fn(), findUnique: vi.fn(), update: vi.fn(), create: vi.fn() },
    broker: { findMany: vi.fn() },
    controlaiInstance: { findFirst: vi.fn() },
    $transaction: vi.fn(async (fn: (tx: any) => Promise<unknown>) => fn(tx)),
    __tx: tx,
  };
}

function makeCaller(prisma: ReturnType<typeof makePrisma>) {
  const now = new Date();
  return appRouter.createCaller({
    prisma,
    session: { session: { id: 's', createdAt: now, updatedAt: now, userId: 'u', expiresAt: now, token: 't' }, user: { id: 'u', createdAt: now, updatedAt: now, email: 'u@x.com', emailVerified: true, name: 'u' } },
    req: new Request('http://localhost'),
  } as any);
}

describe('incomingDevice router', () => {
  beforeEach(() => vi.clearAllMocks());

  it('list uses default NEW status + pagination + ordering', async () => {
    const p = makePrisma();
    p.incomingDevice.findMany.mockResolvedValue([]);
    await makeCaller(p).incomingDevice.list({ orgId: ORG_ID, rootBrokerId: 'pool1', take: 10, skip: 5 });
    expect(p.incomingDevice.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { rootBrokerId: 'pool1', status: { in: ['NEW'] } }, orderBy: { lastSeenAt: 'desc' }, take: 10, skip: 5 }));
  });

  it('listLinkCandidates applies filters', async () => {
    const p = makePrisma();
    p.broker.findMany.mockResolvedValue([{ id: 'site1' }]);
    p.device.findMany.mockResolvedValue([]);
    await makeCaller(p).incomingDevice.listLinkCandidates({ orgId: ORG_ID, rootBrokerId: 'pool1', siteId: 'site1', deviceTypeId: 'dt1' });
    expect(p.device.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ siteId: 'site1', deviceTypeId: 'dt1', registrationState: 'UNREGISTERED', realUuid: null }) }));
  });

  it('dismiss and pin update status', async () => {
    const p = makePrisma();
    p.incomingDevice.update.mockResolvedValue({});
    await makeCaller(p).incomingDevice.dismiss({ orgId: ORG_ID, incomingId: 'i1' });
    await makeCaller(p).incomingDevice.pin({ orgId: ORG_ID, incomingId: 'i1' });
    expect(p.incomingDevice.update).toHaveBeenNthCalledWith(1, { where: { id: 'i1' }, data: { status: 'DISMISSED' } });
    expect(p.incomingDevice.update).toHaveBeenNthCalledWith(2, { where: { id: 'i1' }, data: { status: 'PINNED' } });
  });

  it('sweep deletes NEW + DISMISSED and returns count', async () => {
    const p = makePrisma();
    p.incomingDevice.deleteMany.mockResolvedValue({ count: 3 });
    await expect(makeCaller(p).incomingDevice.sweep({ orgId: ORG_ID, olderThanDays: 30 })).resolves.toEqual({ deleted: 3 });
    expect(p.incomingDevice.deleteMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ status: { in: ['NEW', 'DISMISSED'] } }) }));
  });

  it('sweep non-admin rejected', async () => {
    const p = makePrisma('MEMBER');
    await expect(makeCaller(p).incomingDevice.sweep({ orgId: ORG_ID })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(makeCaller(p).incomingDevice.sweep({ orgId: ORG_ID })).rejects.toHaveProperty(
      'message',
      '이 기능은 관리자 조직만 접근할 수 있습니다.',
    );
  });

  it('link updates device and incomingDevice in transaction', async () => {
    const p = makePrisma();
    p.incomingDevice.findUnique.mockResolvedValue({ id: 'in1', rootBrokerId: 'pool1', hwid: 'HW-1' });
    p.device.findUnique.mockResolvedValue({ deviceKey: 'dev1', brokerId: 'site1', registrationState: 'UNREGISTERED', realUuid: null });
    const pool = await import('../../lib/pool-descendants');
    vi.mocked(pool.descendantsOfPool).mockResolvedValue(['site1']);
    p.__tx.device.update.mockResolvedValue({ deviceKey: 'dev1' });
    p.__tx.incomingDevice.update.mockResolvedValue({ id: 'in1' });

    await makeCaller(p).incomingDevice.link({ orgId: ORG_ID, incomingId: 'in1', deviceId: 'dev1' });

    expect(p.$transaction).toHaveBeenCalledTimes(1);

    expect(p.__tx.device.update).toHaveBeenCalledWith({
      where: { deviceKey: 'dev1' },
      data: { realUuid: 'HW-1', registrationState: 'REGISTERED' },
    });
    expect(p.__tx.incomingDevice.update).toHaveBeenCalledWith({
      where: { id: 'in1' },
      data: { status: 'LINKED', linkedDeviceId: 'dev1' },
    });
  });

  it('link rejects cross-pool device', async () => {
    const p = makePrisma();
    p.incomingDevice.findUnique.mockResolvedValue({ id: 'in1', rootBrokerId: 'pool1', hwid: 'HW-1' });
    p.device.findUnique.mockResolvedValue({ deviceKey: 'dev1', brokerId: 'otherSite', registrationState: 'UNREGISTERED', realUuid: null });
    const pool = await import('../../lib/pool-descendants');
    vi.mocked(pool.descendantsOfPool).mockResolvedValue(['site1']);

    await expect(makeCaller(p).incomingDevice.link({ orgId: ORG_ID, incomingId: 'in1', deviceId: 'dev1' })).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(makeCaller(p).incomingDevice.link({ orgId: ORG_ID, incomingId: 'in1', deviceId: 'dev1' })).rejects.toHaveProperty(
      'message',
      '다른 브로커 풀의 디바이스에는 연결할 수 없습니다',
    );
  });

  it('link rejects already-registered device', async () => {
    const p = makePrisma();
    p.incomingDevice.findUnique.mockResolvedValue({ id: 'in1', rootBrokerId: 'pool1', hwid: 'HW-1' });
    p.device.findUnique.mockResolvedValue({ deviceKey: 'dev1', brokerId: 'site1', registrationState: 'REGISTERED', realUuid: 'HW-X' });
    const pool = await import('../../lib/pool-descendants');
    vi.mocked(pool.descendantsOfPool).mockResolvedValue(['site1']);

    await expect(makeCaller(p).incomingDevice.link({ orgId: ORG_ID, incomingId: 'in1', deviceId: 'dev1' })).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(makeCaller(p).incomingDevice.link({ orgId: ORG_ID, incomingId: 'in1', deviceId: 'dev1' })).rejects.toHaveProperty(
      'message',
      '이미 등록된 디바이스에는 연결할 수 없습니다',
    );
  });

  it('register creates REGISTERED device with hwid and links incoming', async () => {
    const p = makePrisma();
    p.incomingDevice.findUnique.mockResolvedValue({ id: 'in1', rootBrokerId: 'pool1', hwid: 'HW-1' });
    const pool = await import('../../lib/pool-descendants');
    vi.mocked(pool.descendantsOfPool).mockResolvedValue(['site1']);
    p.__tx.device.create.mockResolvedValue({ deviceKey: 'dev-created' });
    p.__tx.incomingDevice.update.mockResolvedValue({ id: 'in1' });

    await makeCaller(p).incomingDevice.register({ orgId: ORG_ID, incomingId: 'in1', siteId: 'site1', deviceTypeId: 'dt1', name: 'Pump-01' });

    expect(p.__tx.device.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        siteId: 'site1',
        brokerId: 'site1',
        deviceTypeId: 'dt1',
        shadowUuid: 'Pump-01',
        realUuid: 'HW-1',
        registrationState: 'REGISTERED',
      }),
    });
    const createArgs = p.__tx.device.create.mock.calls[0]?.[0];
    expect(createArgs.data.shadowUuid).toBe('Pump-01');
    expect(p.__tx.incomingDevice.update).toHaveBeenCalledWith({
      where: { id: 'in1' },
      data: { status: 'LINKED', linkedDeviceId: 'dev-created' },
    });
  });

  it('register rejects site not in pool descendants', async () => {
    const p = makePrisma();
    p.incomingDevice.findUnique.mockResolvedValue({ id: 'in1', rootBrokerId: 'pool1', hwid: 'HW-1' });
    const pool = await import('../../lib/pool-descendants');
    vi.mocked(pool.descendantsOfPool).mockResolvedValue(['siteA']);

    await expect(
      makeCaller(p).incomingDevice.register({ orgId: ORG_ID, incomingId: 'in1', siteId: 'siteB', deviceTypeId: 'dt1', name: 'Pump-01' }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(
      makeCaller(p).incomingDevice.register({ orgId: ORG_ID, incomingId: 'in1', siteId: 'siteB', deviceTypeId: 'dt1', name: 'Pump-01' }),
    ).rejects.toHaveProperty('message', '선택한 현장은 이 브로커 풀에 속하지 않습니다');
  });

  it('sweep deletes only NEW and DISMISSED statuses', async () => {
    const p = makePrisma();
    p.incomingDevice.deleteMany.mockResolvedValue({ count: 2 });
    await makeCaller(p).incomingDevice.sweep({ orgId: ORG_ID, olderThanDays: 10 });
    expect(p.incomingDevice.deleteMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ status: { in: ['NEW', 'DISMISSED'] } }) }),
    );
    const firstCall = p.incomingDevice.deleteMany.mock.calls[0];
    expect(firstCall).toBeDefined();
    const where = firstCall![0].where;
    expect(where.status.in).not.toContain('LINKED');
    expect(where.status.in).not.toContain('PINNED');
  });

  // ── listClaimCandidates ─────────────────────────────────────────────────────

  it('listClaimCandidates merges org NEW + factory unclaimed with correct source tags', async () => {
    const { callDaemon } = await import('../../lib/daemon-client');
    const p = makePrisma();
    p.broker.findMany.mockResolvedValue([{ id: 'broker1' }]);
    p.incomingDevice.findMany.mockResolvedValue([
      { hwid: 'ORG-HW-1', lastSeenAt: new Date('2024-01-01'), lastTopic: 'topic/1', lastPayloadSnippet: { type: 'DAEJAK_VM' } },
    ]);
    p.controlaiInstance.findFirst.mockResolvedValue({ baseURL: 'http://daemon', bearerTokenEnc: 'enc' });
    vi.mocked(callDaemon).mockResolvedValue([
      { realUuid: 'FACTORY-HW-2', lastSeenAt: '2024-01-02T00:00:00Z', lastSignalPreview: null },
    ]);

    const result = await makeCaller(p).incomingDevice.listClaimCandidates({ orgId: ORG_ID, siteGroupId: 'sg1' });

    expect(result).toHaveLength(2);
    const org = result.find((r) => r.hwid === 'ORG-HW-1');
    const factory = result.find((r) => r.hwid === 'FACTORY-HW-2');
    expect(org?.source).toBe('org-discovered');
    expect(factory?.source).toBe('factory-unclaimed');
  });

  it('listClaimCandidates de-dups by hwid and prefers org-discovered on collision', async () => {
    const { callDaemon } = await import('../../lib/daemon-client');
    const p = makePrisma();
    p.broker.findMany.mockResolvedValue([{ id: 'broker1' }]);
    p.incomingDevice.findMany.mockResolvedValue([
      { hwid: 'SHARED-HW', lastSeenAt: new Date('2024-01-01'), lastTopic: 'topic/1', lastPayloadSnippet: null },
    ]);
    p.controlaiInstance.findFirst.mockResolvedValue({ baseURL: 'http://daemon', bearerTokenEnc: 'enc' });
    vi.mocked(callDaemon).mockResolvedValue([
      { realUuid: 'SHARED-HW', lastSeenAt: '2024-01-02T00:00:00Z', lastSignalPreview: null },
    ]);

    const result = await makeCaller(p).incomingDevice.listClaimCandidates({ orgId: ORG_ID, siteGroupId: 'sg1' });

    expect(result).toHaveLength(1);
    expect(result[0]?.hwid).toBe('SHARED-HW');
    expect(result[0]?.source).toBe('org-discovered');
  });

  it('listClaimCandidates returns only org rows when daemon is unavailable (no throw)', async () => {
    const { callDaemon } = await import('../../lib/daemon-client');
    const p = makePrisma();
    p.broker.findMany.mockResolvedValue([{ id: 'broker1' }]);
    p.incomingDevice.findMany.mockResolvedValue([
      { hwid: 'ORG-HW-1', lastSeenAt: new Date('2024-01-01'), lastTopic: null, lastPayloadSnippet: null },
    ]);
    p.controlaiInstance.findFirst.mockResolvedValue({ baseURL: 'http://daemon', bearerTokenEnc: 'enc' });
    vi.mocked(callDaemon).mockRejectedValue(new Error('daemon unavailable'));

    const result = await makeCaller(p).incomingDevice.listClaimCandidates({ orgId: ORG_ID, siteGroupId: 'sg1' });

    expect(result).toHaveLength(1);
    expect(result[0]?.source).toBe('org-discovered');
  });

  it('listClaimCandidates returns empty when no brokers', async () => {
    const p = makePrisma();
    p.broker.findMany.mockResolvedValue([]);
    p.controlaiInstance.findFirst.mockResolvedValue(null);

    const result = await makeCaller(p).incomingDevice.listClaimCandidates({ orgId: ORG_ID, siteGroupId: 'sg1' });
    expect(result).toHaveLength(0);
  });

  it('listClaimCandidates is allowed for any org member (MEMBER role)', async () => {
    const { callDaemon } = await import('../../lib/daemon-client');
    const p = makePrisma('MEMBER');
    p.broker.findMany.mockResolvedValue([]);
    p.controlaiInstance.findFirst.mockResolvedValue(null);
    vi.mocked(callDaemon).mockResolvedValue([]);

    await expect(
      makeCaller(p).incomingDevice.listClaimCandidates({ orgId: ORG_ID, siteGroupId: 'sg1' }),
    ).resolves.toEqual([]);
  });

  // ── bindCandidateToNode ─────────────────────────────────────────────────────

  it('bindCandidateToNode binds device and links incomingDevice in transaction', async () => {
    const p = makePrisma();
    p.device.findUnique.mockResolvedValue({
      deviceKey: 'dev1',
      registrationState: 'UNREGISTERED',
      realUuid: null,
    });
    p.broker.findMany.mockResolvedValue([{ id: 'broker1' }]);
    p.incomingDevice.findMany.mockResolvedValue([
      { id: 'in1', rootBrokerId: 'broker1', hwid: 'HW-TARGET' },
    ]);
    p.__tx.device.update.mockResolvedValue({ deviceKey: 'dev1', realUuid: 'HW-TARGET', registrationState: 'REGISTERED' });
    p.__tx.incomingDevice.update.mockResolvedValue({ id: 'in1', status: 'LINKED', linkedDeviceId: 'dev1' });

    const result = await makeCaller(p).incomingDevice.bindCandidateToNode({
      orgId: ORG_ID,
      siteGroupId: 'sg1',
      deviceKey: 'dev1',
      hwid: 'HW-TARGET',
    });

    expect(p.$transaction).toHaveBeenCalledTimes(1);
    expect(p.__tx.device.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { deviceKey: 'dev1' },
        data: expect.objectContaining({
          realUuid: 'HW-TARGET',
          registrationState: 'REGISTERED',
        }),
      }),
    );
    expect(p.__tx.incomingDevice.update).toHaveBeenCalledWith({
      where: { id: 'in1' },
      data: { status: 'LINKED', linkedDeviceId: 'dev1' },
    });
    expect(result.device.realUuid).toBe('HW-TARGET');
    expect(result.device.registrationState).toBe('REGISTERED');
  });

  it('bindCandidateToNode rejects when device is already REGISTERED', async () => {
    const p = makePrisma();
    p.device.findUnique.mockResolvedValue({
      deviceKey: 'dev1',
      registrationState: 'REGISTERED',
      realUuid: 'EXISTING-HW',
    });

    await expect(
      makeCaller(p).incomingDevice.bindCandidateToNode({ orgId: ORG_ID, siteGroupId: 'sg1', deviceKey: 'dev1', hwid: 'HW-TARGET' }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('bindCandidateToNode rejects when device realUuid is already set', async () => {
    const p = makePrisma();
    p.device.findUnique.mockResolvedValue({
      deviceKey: 'dev1',
      registrationState: 'UNREGISTERED',
      realUuid: 'SOME-HW',
    });

    await expect(
      makeCaller(p).incomingDevice.bindCandidateToNode({ orgId: ORG_ID, siteGroupId: 'sg1', deviceKey: 'dev1', hwid: 'HW-TARGET' }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('bindCandidateToNode is allowed for any org member (MEMBER role)', async () => {
    const p = makePrisma('MEMBER');
    p.device.findUnique.mockResolvedValue({
      deviceKey: 'dev1',
      registrationState: 'UNREGISTERED',
      realUuid: null,
    });
    p.broker.findMany.mockResolvedValue([{ id: 'broker1' }]);
    p.incomingDevice.findMany.mockResolvedValue([{ id: 'in1', rootBrokerId: 'broker1', hwid: 'HW-TARGET' }]);
    p.__tx.device.update.mockResolvedValue({ deviceKey: 'dev1', realUuid: 'HW-TARGET', registrationState: 'REGISTERED' });
    p.__tx.incomingDevice.update.mockResolvedValue({ id: 'in1', status: 'LINKED', linkedDeviceId: 'dev1' });

    await expect(
      makeCaller(p).incomingDevice.bindCandidateToNode({ orgId: ORG_ID, siteGroupId: 'sg1', deviceKey: 'dev1', hwid: 'HW-TARGET' }),
    ).resolves.toBeDefined();
  });

  // ── resetOrphanedBinding ────────────────────────────────────────────────────

  it('resetOrphanedBinding releases a LINKED incomingDevice back to NEW and preserves the orphaned Device', async () => {
    const p = makePrisma();
    p.device.findUnique.mockResolvedValue({ deviceKey: 'dev-orphan', registrationState: 'ORPHANED' });
    p.broker.findMany.mockResolvedValue([{ id: 'broker1' }]);
    p.incomingDevice.findFirst.mockResolvedValue({ id: 'in-orphan', linkedDeviceId: 'dev-orphan', rootBrokerId: 'broker1' });
    p.__tx.incomingDevice.update.mockResolvedValue({ id: 'in-orphan', status: 'NEW', linkedDeviceId: null });

    const result = await makeCaller(p).incomingDevice.resetOrphanedBinding({
      orgId: ORG_ID,
      siteGroupId: 'sg1',
      deviceKey: 'dev-orphan',
    });

    expect(result).toEqual({ released: true, incomingId: 'in-orphan' });
    expect(p.__tx.incomingDevice.update).toHaveBeenCalledWith({
      where: { id: 'in-orphan' },
      data: { status: 'NEW', linkedDeviceId: null },
    });
    // Device row must NOT be touched
    expect(p.device.findUnique).toHaveBeenCalledTimes(1);
    expect(p.__tx.device.update).not.toHaveBeenCalled();
  });

  it('resetOrphanedBinding returns released:false when no matching incomingDevice exists', async () => {
    const p = makePrisma();
    p.device.findUnique.mockResolvedValue({ deviceKey: 'dev-orphan', registrationState: 'ORPHANED' });
    p.broker.findMany.mockResolvedValue([{ id: 'broker1' }]);
    p.incomingDevice.findFirst.mockResolvedValue(null);

    const result = await makeCaller(p).incomingDevice.resetOrphanedBinding({
      orgId: ORG_ID,
      siteGroupId: 'sg1',
      deviceKey: 'dev-orphan',
    });

    expect(result).toEqual({ released: false, incomingId: null });
    expect(p.__tx.incomingDevice.update).not.toHaveBeenCalled();
  });

  it('resetOrphanedBinding throws BAD_REQUEST for a REGISTERED device', async () => {
    const p = makePrisma();
    p.device.findUnique.mockResolvedValue({ deviceKey: 'dev1', registrationState: 'REGISTERED' });

    await expect(
      makeCaller(p).incomingDevice.resetOrphanedBinding({ orgId: ORG_ID, siteGroupId: 'sg1', deviceKey: 'dev1' }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST', message: 'ORPHANED 상태의 디바이스만 초기화할 수 있습니다' });
  });

  it('resetOrphanedBinding throws NOT_FOUND for an unknown deviceKey', async () => {
    const p = makePrisma();
    p.device.findUnique.mockResolvedValue(null);

    await expect(
      makeCaller(p).incomingDevice.resetOrphanedBinding({ orgId: ORG_ID, siteGroupId: 'sg1', deviceKey: 'no-such-key' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('resetOrphanedBinding is allowed for any org member (MEMBER role)', async () => {
    const p = makePrisma('MEMBER');
    p.device.findUnique.mockResolvedValue({ deviceKey: 'dev-orphan', registrationState: 'ORPHANED' });
    p.broker.findMany.mockResolvedValue([{ id: 'broker1' }]);
    p.incomingDevice.findFirst.mockResolvedValue({ id: 'in-orphan', linkedDeviceId: 'dev-orphan', rootBrokerId: 'broker1' });
    p.__tx.incomingDevice.update.mockResolvedValue({ id: 'in-orphan', status: 'NEW', linkedDeviceId: null });

    await expect(
      makeCaller(p).incomingDevice.resetOrphanedBinding({ orgId: ORG_ID, siteGroupId: 'sg1', deviceKey: 'dev-orphan' }),
    ).resolves.toEqual({ released: true, incomingId: 'in-orphan' });
  });

  // ── unbindNode ─────────────────────────────────────────────────────────────

  it('unbindNode returns REGISTERED device to UNREGISTERED and releases linked IncomingDevice to NEW', async () => {
    vi.mocked(writeAudit).mockResolvedValue(undefined);
    const p = makePrisma();
    p.device.findUnique.mockResolvedValue({
      deviceKey: 'dev-reg',
      registrationState: 'REGISTERED',
      realUuid: 'HW-PRIOR',
    });
    p.broker.findMany.mockResolvedValue([{ id: 'broker1' }]);
    p.incomingDevice.findFirst.mockResolvedValue({ id: 'in-linked', linkedDeviceId: 'dev-reg', rootBrokerId: 'broker1', status: 'LINKED' });
    p.__tx.device.update.mockResolvedValue({
      deviceKey: 'dev-reg',
      registrationState: 'UNREGISTERED',
      realUuid: null,
      registeredAt: null,
      registeredByUserId: null,
      simulationDesired: true,
    });
    p.__tx.incomingDevice.update.mockResolvedValue({ id: 'in-linked', status: 'NEW', linkedDeviceId: null });

    const result = await makeCaller(p).incomingDevice.unbindNode({
      orgId: ORG_ID,
      siteGroupId: 'sg1',
      deviceKey: 'dev-reg',
    });

    expect(result.released).toBe(true);
    expect(result.incomingId).toBe('in-linked');
    expect(result.device.registrationState).toBe('UNREGISTERED');
    expect(result.device.realUuid).toBeNull();
    expect(result.device.simulationDesired).toBe(true);

    expect(p.$transaction).toHaveBeenCalledTimes(1);
    expect(p.__tx.device.update).toHaveBeenCalledWith({
      where: { deviceKey: 'dev-reg' },
      data: {
        realUuid: null,
        registrationState: 'UNREGISTERED',
        registeredAt: null,
        registeredByUserId: null,
        simulationDesired: true,
      },
    });
    expect(p.__tx.incomingDevice.update).toHaveBeenCalledWith({
      where: { id: 'in-linked' },
      data: { status: 'NEW', linkedDeviceId: null },
    });
    expect(writeAudit).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      action: 'device.unregister',
      metadata: expect.objectContaining({ priorRealUuid: 'HW-PRIOR', deviceKey: 'dev-reg', releasedIncomingId: 'in-linked' }),
    }));
  });

  it('unbindNode with no linked IncomingDevice still unregisters device and returns released:false', async () => {
    vi.mocked(writeAudit).mockResolvedValue(undefined);
    const p = makePrisma();
    p.device.findUnique.mockResolvedValue({
      deviceKey: 'dev-reg',
      registrationState: 'REGISTERED',
      realUuid: 'HW-PRIOR',
    });
    p.broker.findMany.mockResolvedValue([{ id: 'broker1' }]);
    p.incomingDevice.findFirst.mockResolvedValue(null);
    p.__tx.device.update.mockResolvedValue({
      deviceKey: 'dev-reg',
      registrationState: 'UNREGISTERED',
      realUuid: null,
      registeredAt: null,
      registeredByUserId: null,
      simulationDesired: true,
    });

    const result = await makeCaller(p).incomingDevice.unbindNode({
      orgId: ORG_ID,
      siteGroupId: 'sg1',
      deviceKey: 'dev-reg',
    });

    expect(result.released).toBe(false);
    expect(result.incomingId).toBeNull();
    expect(result.device.registrationState).toBe('UNREGISTERED');
    // No IncomingDevice update should occur
    expect(p.__tx.incomingDevice.update).not.toHaveBeenCalled();
    expect(writeAudit).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      action: 'device.unregister',
      metadata: expect.objectContaining({ releasedIncomingId: null }),
    }));
  });

  it('unbindNode throws BAD_REQUEST for a non-REGISTERED device and writes no rows', async () => {
    const p = makePrisma();
    p.device.findUnique.mockResolvedValue({ deviceKey: 'dev1', registrationState: 'UNREGISTERED', realUuid: null });

    await expect(
      makeCaller(p).incomingDevice.unbindNode({ orgId: ORG_ID, siteGroupId: 'sg1', deviceKey: 'dev1' }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST', message: 'REGISTERED 상태의 디바이스만 등록 해제할 수 있습니다' });

    expect(p.$transaction).not.toHaveBeenCalled();
    expect(p.__tx.device.update).not.toHaveBeenCalled();
  });

  it('unbindNode throws BAD_REQUEST for an ORPHANED device', async () => {
    const p = makePrisma();
    p.device.findUnique.mockResolvedValue({ deviceKey: 'dev1', registrationState: 'ORPHANED', realUuid: 'HW-1' });

    await expect(
      makeCaller(p).incomingDevice.unbindNode({ orgId: ORG_ID, siteGroupId: 'sg1', deviceKey: 'dev1' }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });

    expect(p.$transaction).not.toHaveBeenCalled();
  });

  it('unbindNode throws NOT_FOUND for an unknown deviceKey', async () => {
    const p = makePrisma();
    p.device.findUnique.mockResolvedValue(null);

    await expect(
      makeCaller(p).incomingDevice.unbindNode({ orgId: ORG_ID, siteGroupId: 'sg1', deviceKey: 'no-such-key' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('unbindNode is allowed for any org member (MEMBER role)', async () => {
    vi.mocked(writeAudit).mockResolvedValue(undefined);
    const p = makePrisma('MEMBER');
    p.device.findUnique.mockResolvedValue({ deviceKey: 'dev-reg', registrationState: 'REGISTERED', realUuid: 'HW-1' });
    p.broker.findMany.mockResolvedValue([{ id: 'broker1' }]);
    p.incomingDevice.findFirst.mockResolvedValue(null);
    p.__tx.device.update.mockResolvedValue({ deviceKey: 'dev-reg', registrationState: 'UNREGISTERED', realUuid: null, registeredAt: null, registeredByUserId: null, simulationDesired: true });

    await expect(
      makeCaller(p).incomingDevice.unbindNode({ orgId: ORG_ID, siteGroupId: 'sg1', deviceKey: 'dev-reg' }),
    ).resolves.toEqual(expect.objectContaining({ released: false, incomingId: null }));
  });
});

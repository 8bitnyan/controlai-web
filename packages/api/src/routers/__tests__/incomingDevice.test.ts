import { beforeEach, describe, expect, it, vi } from 'vitest';
import { appRouter } from '../../root';
import { registerDeviceType, __resetRegistryForTests } from '@controlai-web/shared-types';

vi.mock('../../lib/pool-descendants', () => ({ descendantsOfPool: vi.fn() }));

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
      update: vi.fn(),
      deleteMany: vi.fn(),
    },
    device: { findMany: vi.fn(), findUnique: vi.fn(), update: vi.fn(), create: vi.fn() },
    broker: { findMany: vi.fn() },
    auditLog: { create: vi.fn().mockResolvedValue({}) },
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

  // ── listMatchesForNode ──────────────────────────────────────────────────────

  describe('listMatchesForNode', () => {
    beforeEach(() => {
      __resetRegistryForTests();
      registerDeviceType({
        id: 'daejak-vm',
        displayName: 'Daejak VM',
        manufacturer: 'Daejak',
        model: 'VM1',
        category: 'sensor',
        firmwareTypeIds: ['MODULES_VM'],
        ports: [],
        constraints: { minIntervalMs: 100 },
        defaultSignal: { rateMs: 1000, format: 'json', units: 'value', range: { min: 0, max: 100 } },
        datasheet: { certifications: [] },
        registrationHints: { expectedChildTypeIds: [] },
        visual: { iconRef: 'Box', accentColor: '#888888' },
      });
      registerDeviceType({
        id: 'core-generic-gateway',
        displayName: 'Gateway',
        manufacturer: 'Core',
        model: 'GW',
        category: 'gateway',
        firmwareTypeIds: ['MAIN'],
        ports: [{ id: 'rs485-1', direction: 'in', portType: 'rs485-bus', maxCount: 16, provides: [], accepts: ['rs485-uplink'] }],
        constraints: { minIntervalMs: 100 },
        defaultSignal: { rateMs: 1000, format: 'json', units: 'value', range: { min: 0, max: 100 } },
        datasheet: { certifications: [] },
        registrationHints: { expectedChildTypeIds: [] },
        visual: { iconRef: 'Router', accentColor: '#3b82f6' },
      });
    });

    it('returns only strictly matching NEW discovered rows', async () => {
      const p = makePrisma();
      p.device.findUnique.mockResolvedValue({
        deviceKey: 'dev1',
        deviceTypeId: 'daejak-vm',
        siteId: 'sg1',
        registrationState: 'UNREGISTERED',
        realUuid: null,
      });
      p.broker.findMany.mockResolvedValue([{ id: 'broker1' }]);
      // Three candidates: matching, wrong type, and no type
      p.incomingDevice.findMany.mockResolvedValue([
        { id: 'in1', hwid: 'HW-1', lastPayloadSnippet: { type: 'MODULES_VM' }, lastSeenAt: new Date('2026-01-01'), lastTopic: 'test/1', status: 'NEW', rootBrokerId: 'broker1' },
        { id: 'in2', hwid: 'HW-2', lastPayloadSnippet: { type: 'MAIN' }, lastSeenAt: new Date('2026-01-01'), lastTopic: 'test/2', status: 'NEW', rootBrokerId: 'broker1' },
        { id: 'in3', hwid: 'HW-3', lastPayloadSnippet: null, lastSeenAt: new Date('2026-01-01'), lastTopic: null, status: 'NEW', rootBrokerId: 'broker1' },
      ]);

      const result = await makeCaller(p).incomingDevice.listMatchesForNode({ orgId: ORG_ID, siteGroupId: 'sg1', deviceKey: 'dev1' });

      expect(result).toHaveLength(1);
      expect(result[0]?.id).toBe('in1');
      expect(result[0]?.hwid).toBe('HW-1');
      expect(result[0]?.firmwareTypeCode).toBe('MODULES_VM');
    });

    it('returns empty array when device is not UNREGISTERED', async () => {
      const p = makePrisma();
      p.device.findUnique.mockResolvedValue({
        deviceKey: 'dev1',
        deviceTypeId: 'daejak-vm',
        siteId: 'sg1',
        registrationState: 'REGISTERED',
        realUuid: 'HW-X',
      });

      const result = await makeCaller(p).incomingDevice.listMatchesForNode({ orgId: ORG_ID, siteGroupId: 'sg1', deviceKey: 'dev1' });
      expect(result).toEqual([]);
      expect(p.incomingDevice.findMany).not.toHaveBeenCalled();
    });

    it('returns empty array when no brokers in site group', async () => {
      const p = makePrisma();
      p.device.findUnique.mockResolvedValue({ deviceKey: 'dev1', deviceTypeId: 'daejak-vm', siteId: 'sg1', registrationState: 'UNREGISTERED', realUuid: null });
      p.broker.findMany.mockResolvedValue([]);

      const result = await makeCaller(p).incomingDevice.listMatchesForNode({ orgId: ORG_ID, siteGroupId: 'sg1', deviceKey: 'dev1' });
      expect(result).toEqual([]);
    });

    it('throws NOT_FOUND when device key is unknown', async () => {
      const p = makePrisma();
      p.device.findUnique.mockResolvedValue(null);
      await expect(makeCaller(p).incomingDevice.listMatchesForNode({ orgId: ORG_ID, siteGroupId: 'sg1', deviceKey: 'missing' })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    });
  });

  // ── assignToNode ─────────────────────────────────────────────────────────────

  describe('assignToNode', () => {
    beforeEach(() => {
      __resetRegistryForTests();
      registerDeviceType({
        id: 'daejak-vm',
        displayName: 'Daejak VM',
        manufacturer: 'Daejak',
        model: 'VM1',
        category: 'sensor',
        firmwareTypeIds: ['MODULES_VM'],
        ports: [],
        constraints: { minIntervalMs: 100 },
        defaultSignal: { rateMs: 1000, format: 'json', units: 'value', range: { min: 0, max: 100 } },
        datasheet: { certifications: [] },
        registrationHints: { expectedChildTypeIds: [] },
        visual: { iconRef: 'Box', accentColor: '#888888' },
      });
    });

    it('registers device, marks incoming LINKED, and writes audit', async () => {
      const p = makePrisma();
      p.device.findUnique.mockResolvedValue({ deviceKey: 'dev1', deviceTypeId: 'daejak-vm', siteId: 'sg1', registrationState: 'UNREGISTERED', realUuid: null });
      p.incomingDevice.findUnique.mockResolvedValue({ id: 'in1', hwid: 'HW-1', rootBrokerId: 'broker1', status: 'NEW', lastPayloadSnippet: { type: 'MODULES_VM' } });
      p.broker.findMany.mockResolvedValue([{ id: 'broker1' }]);
      const pool = await import('../../lib/pool-descendants');
      vi.mocked(pool.descendantsOfPool).mockResolvedValue(['broker1']);
      p.__tx.device.update.mockResolvedValue({ deviceKey: 'dev1', registrationState: 'REGISTERED', realUuid: 'HW-1' });
      p.__tx.incomingDevice.update.mockResolvedValue({ id: 'in1', status: 'LINKED', linkedDeviceId: 'dev1' });

      await makeCaller(p).incomingDevice.assignToNode({ orgId: ORG_ID, deviceKey: 'dev1', incomingId: 'in1' });

      expect(p.$transaction).toHaveBeenCalledTimes(1);
      expect(p.__tx.device.update).toHaveBeenCalledWith(expect.objectContaining({
        where: { deviceKey: 'dev1' },
        data: expect.objectContaining({ realUuid: 'HW-1', registrationState: 'REGISTERED', registeredByUserId: 'u' }),
      }));
      expect(p.__tx.incomingDevice.update).toHaveBeenCalledWith({
        where: { id: 'in1' },
        data: { status: 'LINKED', linkedDeviceId: 'dev1' },
      });
    });

    it('rejects already-registered device', async () => {
      const p = makePrisma();
      p.device.findUnique.mockResolvedValue({ deviceKey: 'dev1', deviceTypeId: 'daejak-vm', siteId: 'sg1', registrationState: 'REGISTERED', realUuid: 'HW-X' });
      await expect(makeCaller(p).incomingDevice.assignToNode({ orgId: ORG_ID, deviceKey: 'dev1', incomingId: 'in1' })).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    });

    it('rejects incoming with status != NEW', async () => {
      const p = makePrisma();
      p.device.findUnique.mockResolvedValue({ deviceKey: 'dev1', deviceTypeId: 'daejak-vm', siteId: 'sg1', registrationState: 'UNREGISTERED', realUuid: null });
      p.incomingDevice.findUnique.mockResolvedValue({ id: 'in1', hwid: 'HW-1', rootBrokerId: 'broker1', status: 'LINKED', lastPayloadSnippet: { type: 'MODULES_VM' } });
      await expect(makeCaller(p).incomingDevice.assignToNode({ orgId: ORG_ID, deviceKey: 'dev1', incomingId: 'in1' })).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    });

    it('rejects firmware type mismatch', async () => {
      const p = makePrisma();
      p.device.findUnique.mockResolvedValue({ deviceKey: 'dev1', deviceTypeId: 'daejak-vm', siteId: 'sg1', registrationState: 'UNREGISTERED', realUuid: null });
      p.incomingDevice.findUnique.mockResolvedValue({ id: 'in1', hwid: 'HW-1', rootBrokerId: 'broker1', status: 'NEW', lastPayloadSnippet: { type: 'MAIN' } });
      p.broker.findMany.mockResolvedValue([{ id: 'broker1' }]);
      const pool = await import('../../lib/pool-descendants');
      vi.mocked(pool.descendantsOfPool).mockResolvedValue(['broker1']);
      await expect(makeCaller(p).incomingDevice.assignToNode({ orgId: ORG_ID, deviceKey: 'dev1', incomingId: 'in1' })).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    });

    it('rejects incoming from a different broker pool', async () => {
      const p = makePrisma();
      p.device.findUnique.mockResolvedValue({ deviceKey: 'dev1', deviceTypeId: 'daejak-vm', siteId: 'sg1', registrationState: 'UNREGISTERED', realUuid: null });
      p.incomingDevice.findUnique.mockResolvedValue({ id: 'in1', hwid: 'HW-1', rootBrokerId: 'other-pool', status: 'NEW', lastPayloadSnippet: { type: 'MODULES_VM' } });
      p.broker.findMany.mockResolvedValue([{ id: 'broker1' }]);
      const pool = await import('../../lib/pool-descendants');
      vi.mocked(pool.descendantsOfPool).mockResolvedValue(['broker1']);
      await expect(makeCaller(p).incomingDevice.assignToNode({ orgId: ORG_ID, deviceKey: 'dev1', incomingId: 'in1' })).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    });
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
});

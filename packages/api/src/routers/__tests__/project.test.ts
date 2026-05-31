import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveInstanceForOrg } from '../../lib/resolve-instance-for-org';
import { projectRouter } from '../project';

vi.mock('../../lib/resolve-instance-for-org', () => ({ resolveInstanceForOrg: vi.fn() }));

const ORG_ID = 'cmorg000000000000000000001';
const OTHER_ORG_ID = 'cmorg000000000000000000002';

function makePrisma() {
  return {
    organizationMember: { findUnique: vi.fn().mockResolvedValue({ role: 'OWNER' }) },
    controlaiInstance: {
      findUnique: vi.fn().mockResolvedValue({
        id: 'cminstance0000000000000001',
        orgId: ORG_ID,
        org: { id: ORG_ID, isSystemAdmin: false },
      }),
    },
    project: { findFirst: vi.fn(), findUnique: vi.fn(), create: vi.fn(), update: vi.fn() },
    auditLog: { create: vi.fn().mockResolvedValue({}) },
  };
}

function makeCaller(prisma: ReturnType<typeof makePrisma>) {
  const now = new Date();
  const ctx = { prisma, session: { session: { id: 's1', createdAt: now, updatedAt: now, userId: 'u1', expiresAt: now, token: 't1' }, user: { id: 'u1', createdAt: now, updatedAt: now, email: 'u1@example.com', emailVerified: true, name: 'u1' } }, userId: 'u1', orgId: ORG_ID, orgRole: 'OWNER', req: new Request('http://localhost') } as any;
  return projectRouter.createCaller(ctx);
}

describe('project router hierarchy guards', () => {
  beforeEach(() => {
    vi.mocked(resolveInstanceForOrg).mockReset();
  });

  it('create with valid parent succeeds', async () => {
    const p = makePrisma();
    p.project.findFirst.mockResolvedValueOnce({ id: 'parent', parentProjectId: null });
    p.project.create.mockResolvedValue({ id: 'child', orgId: ORG_ID, name: 'Child', parentProjectId: 'parent' });

    await expect(makeCaller(p).create({ orgId: ORG_ID, instanceId: 'cmiiiiiiiiiiiiiiiiiiiiii1', name: 'Child', parentProjectId: 'cmparent000000000000000001' })).resolves.toMatchObject({ id: 'child', parentProjectId: 'parent' });
  });

  it('create allows admin-org instance for non-admin org caller', async () => {
    const p = makePrisma();
    p.controlaiInstance.findUnique.mockResolvedValueOnce({
      id: 'admin-instance',
      orgId: 'admin-org',
      org: { id: 'admin-org', isSystemAdmin: true },
    });
    p.project.create.mockResolvedValue({ id: 'child', orgId: ORG_ID, name: 'Child', parentProjectId: null });

    await expect(
      makeCaller(p).create({ orgId: ORG_ID, instanceId: 'cminstanceadmin000000000001', name: 'Child' }),
    ).resolves.toMatchObject({ id: 'child' });
  });

  it('create rejects cross-org non-admin instance', async () => {
    const p = makePrisma();
    p.controlaiInstance.findUnique.mockResolvedValueOnce({
      id: 'other-instance',
      orgId: OTHER_ORG_ID,
      org: { id: OTHER_ORG_ID, isSystemAdmin: false },
    });

    await expect(
      makeCaller(p).create({ orgId: ORG_ID, instanceId: 'cminstanceother000000000001', name: 'CrossOrg' }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN', message: 'Instance does not belong to this organization' });
  });

  it('create resolves instance when instanceId is omitted', async () => {
    const p = makePrisma();
    vi.mocked(resolveInstanceForOrg).mockResolvedValueOnce({
      id: 'admin-instance',
      orgId: 'admin-org',
      org: { id: 'admin-org', isSystemAdmin: true },
    } as any);
    p.controlaiInstance.findUnique.mockResolvedValueOnce({
      id: 'admin-instance',
      orgId: 'admin-org',
      org: { id: 'admin-org', isSystemAdmin: true },
    });
    p.project.create.mockResolvedValue({ id: 'child', orgId: ORG_ID, name: 'Child', parentProjectId: null });

    await expect(makeCaller(p).create({ orgId: ORG_ID, name: 'Child' })).resolves.toMatchObject({ id: 'child' });
  });

  it('create fails with PRECONDITION_FAILED when resolver returns null', async () => {
    const p = makePrisma();
    vi.mocked(resolveInstanceForOrg).mockResolvedValueOnce(null);

    await expect(makeCaller(p).create({ orgId: ORG_ID, name: 'NoInstance' })).rejects.toMatchObject({
      code: 'PRECONDITION_FAILED',
      message:
        'Admin daemon not configured. Set DEFAULT_DAEMON_BASE_URL and DEFAULT_DAEMON_BEARER_TOKEN environment variables and restart the server.',
    });
  });

  it('create rejects depth-4 attempt', async () => {
    const p = makePrisma();
    p.project.findFirst.mockResolvedValueOnce({ id: 'p3', parentProjectId: 'p2' });
    p.project.findUnique.mockResolvedValueOnce({ parentProjectId: 'p1' }).mockResolvedValueOnce({ parentProjectId: null });

    await expect(makeCaller(p).create({ orgId: ORG_ID, instanceId: 'cmiiiiiiiiiiiiiiiiiiiiii1', name: 'TooDeep', parentProjectId: 'cmp3000000000000000000001' })).rejects.toMatchObject({ code: 'BAD_REQUEST', message: '계층 깊이 제한을 초과했습니다' });
  });

  it('create rejects parent in different org', async () => {
    const p = makePrisma();
    p.project.findFirst.mockResolvedValueOnce(null);

    await expect(makeCaller(p).create({ orgId: ORG_ID, instanceId: 'cmiiiiiiiiiiiiiiiiiiiiii1', name: 'CrossOrg', parentProjectId: 'cmotherorgparent0000000001' })).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('update rejects cycle', async () => {
    const p = makePrisma();
    const selfId = 'cmself000000000000000000001';
    const parentId = 'cmparent000000000000000001';
    p.project.findFirst.mockResolvedValueOnce({ id: selfId, orgId: ORG_ID }).mockResolvedValueOnce({ id: parentId, parentProjectId: selfId });
    p.project.findUnique.mockResolvedValueOnce({ parentProjectId: selfId });

    await expect(makeCaller(p).update({ orgId: ORG_ID, projectId: selfId, parentProjectId: parentId })).rejects.toMatchObject({ code: 'BAD_REQUEST', message: '순환 참조는 허용되지 않습니다' });
  });

  it('update rejects depth violation', async () => {
    const p = makePrisma();
    const targetId = 'cmtarget0000000000000000001';
    const p3Id = 'cmp3000000000000000000001';
    p.project.findFirst
      .mockResolvedValueOnce({ id: targetId, orgId: ORG_ID })
      .mockResolvedValueOnce({ id: p3Id, parentProjectId: 'cmp2000000000000000000001' });
    p.project.findUnique
      .mockResolvedValueOnce({ parentProjectId: 'cmp2000000000000000000001' })
      .mockResolvedValueOnce({ parentProjectId: 'p1' })
      .mockResolvedValueOnce({ parentProjectId: null });

    await expect(makeCaller(p).update({ orgId: ORG_ID, projectId: targetId, parentProjectId: p3Id })).rejects.toMatchObject({ code: 'BAD_REQUEST', message: '계층 깊이 제한을 초과했습니다' });
  });
});

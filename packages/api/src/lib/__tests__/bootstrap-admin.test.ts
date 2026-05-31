import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./../crypto', () => ({ encryptToken: vi.fn((s: string) => `enc:${s}`) }));
vi.mock('better-auth/crypto', () => ({ hashPassword: vi.fn(async (s: string) => `hash:${s}`) }));
vi.mock('./../bootstrap-system-root-broker', () => ({
  bootstrapSystemRootBroker: vi.fn(async () => ({ brokerId: 'root-1', bootstrapped: true })),
}));

import { bootstrapSystemRootBroker } from './../bootstrap-system-root-broker';
import { bootstrapAdmin, BootstrapEnvPartialError } from '../bootstrap-admin';

function makePrisma() {
  return {
    user: { findUnique: vi.fn(), upsert: vi.fn() },
    account: { findUnique: vi.fn(), upsert: vi.fn() },
    organization: { findUnique: vi.fn(), upsert: vi.fn() },
    organizationMember: { upsert: vi.fn() },
    controlaiInstance: { findFirst: vi.fn(), create: vi.fn() },
    auditLog: { create: vi.fn() },
  } as any;
}

describe('bootstrapAdmin', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('NODE_ENV', 'test');
    vi.stubEnv('ADMIN_EMAIL', undefined);
    vi.stubEnv('ADMIN_PASSWORD', undefined);
    vi.stubEnv('ADMIN_NAME', undefined);
    vi.stubEnv('ADMIN_ORG_SLUG', undefined);
    vi.stubEnv('ADMIN_ORG_NAME', undefined);
    vi.stubEnv('DEFAULT_DAEMON_BASE_URL', undefined);
    vi.stubEnv('DEFAULT_DAEMON_BEARER_TOKEN', undefined);
    vi.mocked(bootstrapSystemRootBroker).mockResolvedValue({ brokerId: 'root-1', bootstrapped: true });
  });

  it('uses dev fallback when admin env is unset', async () => {
    const prisma = makePrisma();
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.user.upsert.mockResolvedValue({ id: 'u1' });
    prisma.account.findUnique.mockResolvedValue(null);
    prisma.organization.findUnique.mockResolvedValue(null);
    prisma.organization.upsert.mockResolvedValue({ id: 'o1' });

    const result = await bootstrapAdmin(prisma);

    expect(prisma.user.upsert).toHaveBeenCalledWith(expect.objectContaining({ where: { email: 'admin@localhost.dev' } }));
    expect(prisma.organization.upsert).toHaveBeenCalledWith(expect.objectContaining({ where: { slug: 'dev-org' } }));
    expect(result.bootstrapped.user).toBe(true);
  });

  it('uses provided env values', async () => {
    vi.stubEnv('ADMIN_EMAIL', 'admin@example.com');
    vi.stubEnv('ADMIN_PASSWORD', 'supersecret');
    vi.stubEnv('ADMIN_NAME', 'Admin Example');
    vi.stubEnv('ADMIN_ORG_SLUG', 'admin-org');
    vi.stubEnv('ADMIN_ORG_NAME', 'Admin Org');
    const prisma = makePrisma();
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.user.upsert.mockResolvedValue({ id: 'u1' });
    prisma.account.findUnique.mockResolvedValue(null);
    prisma.organization.findUnique.mockResolvedValue(null);
    prisma.organization.upsert.mockResolvedValue({ id: 'o1' });

    await bootstrapAdmin(prisma);

    expect(prisma.user.upsert).toHaveBeenCalledWith(expect.objectContaining({ where: { email: 'admin@example.com' } }));
    expect(prisma.organization.upsert).toHaveBeenCalledWith(expect.objectContaining({ where: { slug: 'admin-org' } }));
  });

  it('is idempotent and account upsert update is empty object', async () => {
    const prisma = makePrisma();
    prisma.user.findUnique.mockResolvedValue({ id: 'u1' });
    prisma.user.upsert.mockResolvedValue({ id: 'u1' });
    prisma.account.findUnique.mockResolvedValue({ id: 'a1' });
    prisma.organization.findUnique.mockResolvedValue({ id: 'o1' });
    prisma.organization.upsert.mockResolvedValue({ id: 'o1' });
    prisma.controlaiInstance.findFirst.mockResolvedValue({ id: 'i1' });
    vi.stubEnv('DEFAULT_DAEMON_BASE_URL', 'https://daemon.local');
    vi.stubEnv('DEFAULT_DAEMON_BEARER_TOKEN', 'tok');
    vi.mocked(bootstrapSystemRootBroker).mockResolvedValue({ brokerId: 'root-1', bootstrapped: false });

    const result = await bootstrapAdmin(prisma);

    const accountUpsertArg = prisma.account.upsert.mock.calls[0][0];
    expect(accountUpsertArg.update).toEqual({});
    expect(result.bootstrapped).toEqual({ user: false, org: false, account: false, instance: false, rootBroker: false });
  });

  it('throws in production when ADMIN_EMAIL is missing', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    const prisma = makePrisma();
    await expect(bootstrapAdmin(prisma)).rejects.toThrow('ADMIN_* env vars required in production');
  });

  it('throws BootstrapEnvPartialError when admin env is partial', async () => {
    vi.stubEnv('ADMIN_EMAIL', 'admin@example.com');
    const prisma = makePrisma();

    await expect(bootstrapAdmin(prisma)).rejects.toBeInstanceOf(BootstrapEnvPartialError);
  });

  it('sets accurate bootstrapped flags on mixed create/update paths', async () => {
    vi.stubEnv('DEFAULT_DAEMON_BASE_URL', 'https://daemon.local');
    vi.stubEnv('DEFAULT_DAEMON_BEARER_TOKEN', 'tok');
    const prisma = makePrisma();
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.user.upsert.mockResolvedValue({ id: 'u1' });
    prisma.account.findUnique.mockResolvedValue({ id: 'a1' });
    prisma.organization.findUnique.mockResolvedValue(null);
    prisma.organization.upsert.mockResolvedValue({ id: 'o1' });
    prisma.controlaiInstance.findFirst.mockResolvedValue({ id: 'i1' });
    vi.mocked(bootstrapSystemRootBroker).mockResolvedValue({ brokerId: 'root-1', bootstrapped: false });

    const result = await bootstrapAdmin(prisma);

    expect(result.bootstrapped).toEqual({ user: true, org: true, account: false, instance: false, rootBroker: false });
  });

  it('skips instance create when same baseURL exists', async () => {
    vi.stubEnv('DEFAULT_DAEMON_BASE_URL', 'https://daemon.local');
    vi.stubEnv('DEFAULT_DAEMON_BEARER_TOKEN', 'tok');
    const prisma = makePrisma();
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.user.upsert.mockResolvedValue({ id: 'u1' });
    prisma.account.findUnique.mockResolvedValue(null);
    prisma.organization.findUnique.mockResolvedValue(null);
    prisma.organization.upsert.mockResolvedValue({ id: 'o1' });
    prisma.controlaiInstance.findFirst.mockResolvedValue({ id: 'i1' });

    const result = await bootstrapAdmin(prisma);

    expect(prisma.controlaiInstance.create).not.toHaveBeenCalled();
    expect(result.adminInstanceId).toBe('i1');
    expect(result.bootstrapped.instance).toBe(false);
  });
});

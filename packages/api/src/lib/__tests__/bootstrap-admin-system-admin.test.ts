import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bootstrapAdmin } from '../bootstrap-admin';

vi.mock('../crypto', () => ({ encryptToken: vi.fn((s: string) => s) }));
vi.mock('better-auth/crypto', () => ({ hashPassword: vi.fn(async (s: string) => s) }));
vi.mock('../bootstrap-system-root-broker', () => ({ bootstrapSystemRootBroker: vi.fn(async () => ({ brokerId: 'r', bootstrapped: false })) }));

const makePrisma = () => ({
  user: { findUnique: vi.fn().mockResolvedValue(null), upsert: vi.fn().mockResolvedValue({ id: 'u' }), count: vi.fn().mockResolvedValue(1) },
  account: { findUnique: vi.fn().mockResolvedValue(null), upsert: vi.fn() },
  organization: { findUnique: vi.fn().mockResolvedValue(null), upsert: vi.fn().mockResolvedValue({ id: 'o' }) },
  organizationMember: { upsert: vi.fn() }, controlaiInstance: { findFirst: vi.fn(), create: vi.fn() }, auditLog: { create: vi.fn() },
}) as any;

describe('bootstrapAdmin system-admin semantics', () => {
  beforeEach(() => { vi.stubEnv('NODE_ENV', 'test'); vi.stubEnv('SYSTEM_ADMIN_EMAILS', 'a@x.com,b@x.com'); vi.stubEnv('ALLOW_NO_SYSTEM_ADMIN', undefined); });
  it('promotes SYSTEM_ADMIN_EMAILS and admin email without demotion behavior', async () => {
    const prisma = makePrisma();
    await bootstrapAdmin(prisma);
    expect(prisma.user.upsert).toHaveBeenCalledWith(expect.objectContaining({ where: { email: 'admin@localhost.dev' } }));
    expect(prisma.user.upsert).toHaveBeenCalledWith(expect.objectContaining({ where: { email: 'a@x.com' } }));
    expect(prisma.user.upsert).toHaveBeenCalledWith(expect.objectContaining({ where: { email: 'b@x.com' } }));
  });
  it('production guard checks for any system admin', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('ADMIN_EMAIL', 'admin@x.com'); vi.stubEnv('ADMIN_PASSWORD', 'p'); vi.stubEnv('ADMIN_NAME', 'n'); vi.stubEnv('ADMIN_ORG_SLUG', 's'); vi.stubEnv('ADMIN_ORG_NAME', 'o');
    const prisma = makePrisma();
    prisma.user.count.mockResolvedValue(0);
    await expect(bootstrapAdmin(prisma)).rejects.toThrow('no system admin users found');
  });
});

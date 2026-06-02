import type { PrismaClient } from '@controlai-web/db';
import { hashPassword } from 'better-auth/crypto';
import { encryptToken } from './crypto';
import { bootstrapSystemRootBroker } from './bootstrap-system-root-broker';

const REQUIRED_ENV_KEYS = ['ADMIN_EMAIL', 'ADMIN_PASSWORD', 'ADMIN_NAME', 'ADMIN_ORG_SLUG', 'ADMIN_ORG_NAME'] as const;

type BootstrapEnvKey = (typeof REQUIRED_ENV_KEYS)[number];

type BootstrapResult = {
  adminUserId: string | null;
  adminOrgId: string | null;
  adminInstanceId: string | null;
  systemRootBrokerId: string | null;
  bootstrapped: {
    user: boolean;
    org: boolean;
    account: boolean;
    instance: boolean;
    rootBroker: boolean;
  };
};

export class BootstrapEnvPartialError extends Error {
  readonly missingKeys: BootstrapEnvKey[];

  constructor(missingKeys: BootstrapEnvKey[]) {
    super(`Missing required ADMIN_* env vars: ${missingKeys.join(', ')}`);
    this.name = 'BootstrapEnvPartialError';
    this.missingKeys = missingKeys;
  }
}

function resolveAdminEnv() {
  const env = {
    ADMIN_EMAIL: process.env.ADMIN_EMAIL,
    ADMIN_PASSWORD: process.env.ADMIN_PASSWORD,
    ADMIN_NAME: process.env.ADMIN_NAME,
    ADMIN_ORG_SLUG: process.env.ADMIN_ORG_SLUG,
    ADMIN_ORG_NAME: process.env.ADMIN_ORG_NAME,
  } as const;

  const missingKeys = REQUIRED_ENV_KEYS.filter((key) => !env[key]);
  if (missingKeys.length === REQUIRED_ENV_KEYS.length) {
    return {
      email: 'admin@localhost.dev',
      password: 'devpassword',
      name: 'Dev Admin',
      orgSlug: 'dev-org',
      orgName: 'Dev Org',
    };
  }

  if (missingKeys.length > 0) {
    throw new BootstrapEnvPartialError(missingKeys);
  }

  return {
    email: env.ADMIN_EMAIL!,
    password: env.ADMIN_PASSWORD!,
    name: env.ADMIN_NAME!,
    orgSlug: env.ADMIN_ORG_SLUG!,
    orgName: env.ADMIN_ORG_NAME!,
  };
}

export async function bootstrapAdmin(prisma: PrismaClient): Promise<BootstrapResult> {
  if (process.env.NODE_ENV === 'production' && !process.env.ADMIN_EMAIL) {
    throw new Error('ADMIN_* env vars required in production');
  }

  const adminEnv = resolveAdminEnv();
  const rawSystemAdmins = process.env.SYSTEM_ADMIN_EMAILS ?? '';
  const systemAdminEmails = rawSystemAdmins.split(',').map((email) => email.trim()).filter(Boolean);

  const existingUser = await prisma.user.findUnique({ where: { email: adminEnv.email } });
  const user = await prisma.user.upsert({
    where: { email: adminEnv.email },
    update: { name: adminEnv.name, emailVerified: true, isSystemAdmin: true },
    create: { email: adminEnv.email, name: adminEnv.name, emailVerified: true, isSystemAdmin: true },
  });
  const userBootstrapped = !existingUser;

  const existingAccount = await prisma.account.findUnique({
    where: {
      providerId_accountId: {
        providerId: 'credential',
        accountId: user.id,
      },
    },
  });
  await prisma.account.upsert({
    where: {
      providerId_accountId: {
        providerId: 'credential',
        accountId: user.id,
      },
    },
    update: {},
    create: {
      accountId: user.id,
      providerId: 'credential',
      userId: user.id,
      password: await hashPassword(adminEnv.password),
    },
  });
  const accountBootstrapped = !existingAccount;

  const existingOrg = await prisma.organization.findUnique({ where: { slug: adminEnv.orgSlug } });
  const org = await prisma.organization.upsert({
    where: { slug: adminEnv.orgSlug },
    update: { name: adminEnv.orgName, isSystemAdmin: true },
    create: { name: adminEnv.orgName, slug: adminEnv.orgSlug, isSystemAdmin: true },
  });
  const orgBootstrapped = !existingOrg;

  await prisma.organizationMember.upsert({
    where: { orgId_userId: { orgId: org.id, userId: user.id } },
    update: { role: 'OWNER' },
    create: { orgId: org.id, userId: user.id, role: 'OWNER' },
  });

  let adminInstanceId: string | null = null;
  let instanceBootstrapped = false;
  const daemonBaseURL = process.env.DEFAULT_DAEMON_BASE_URL;
  const daemonBearerToken = process.env.DEFAULT_DAEMON_BEARER_TOKEN;

  if (daemonBaseURL && daemonBearerToken) {
    const existingInstance = await prisma.controlaiInstance.findFirst({
      where: { orgId: org.id, baseURL: daemonBaseURL },
    });
    if (existingInstance) {
      adminInstanceId = existingInstance.id;
    } else {
      const instance = await prisma.controlaiInstance.create({
        data: {
          orgId: org.id,
          name: 'Admin daemon',
          baseURL: daemonBaseURL,
          bearerTokenEnc: encryptToken(daemonBearerToken),
          status: 'HEALTHY',
          addedById: user.id,
        },
      });
      adminInstanceId = instance.id;
      instanceBootstrapped = true;
    }
  }

  const rootBrokerResult = await bootstrapSystemRootBroker(prisma, org.id);

  for (const email of systemAdminEmails) {
    await prisma.user.upsert({
      where: { email },
      update: { isSystemAdmin: true },
      create: { email, name: email.split('@')[0] || email, emailVerified: true, isSystemAdmin: true },
    });
  }

  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_NO_SYSTEM_ADMIN !== 'true') {
    const systemAdminCount = await prisma.user.count({ where: { isSystemAdmin: true } });
    if (systemAdminCount === 0) {
      throw new Error('Production startup refused: no system admin users found');
    }
  }

  if (userBootstrapped) {
    await prisma.auditLog.create({ data: { orgId: org.id, userId: user.id, action: 'admin.bootstrap.user.create' } });
  }
  if (orgBootstrapped) {
    await prisma.auditLog.create({ data: { orgId: org.id, userId: user.id, action: 'admin.bootstrap.org.create' } });
  }
  if (accountBootstrapped) {
    await prisma.auditLog.create({ data: { orgId: org.id, userId: user.id, action: 'admin.bootstrap.account.create' } });
  }
  if (instanceBootstrapped) {
    await prisma.auditLog.create({ data: { orgId: org.id, userId: user.id, action: 'admin.bootstrap.instance.create' } });
  }
  if (rootBrokerResult.bootstrapped) {
    await prisma.auditLog.create({ data: { orgId: org.id, userId: user.id, action: 'admin.bootstrap.rootBroker.create' } });
  }

  return {
    adminUserId: user.id,
    adminOrgId: org.id,
    adminInstanceId,
    systemRootBrokerId: rootBrokerResult.brokerId,
    bootstrapped: {
      user: userBootstrapped,
      org: orgBootstrapped,
      account: accountBootstrapped,
      instance: instanceBootstrapped,
      rootBroker: rootBrokerResult.bootstrapped,
    },
  };
}

import { betterAuth } from 'better-auth';
import { prismaAdapter } from 'better-auth/adapters/prisma';
import { organization } from 'better-auth/plugins';
import { prisma } from '@controlai-web/db';

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} is required`);
  }
  return value;
}

export const auth = betterAuth({
  database: prismaAdapter(prisma, {
    provider: 'postgresql',
  }),
  secret: requireEnv('BETTER_AUTH_SECRET'),
  baseURL: process.env.BETTER_AUTH_URL ?? 'http://localhost:3000',

  emailAndPassword: {
    enabled: true,
    requireEmailVerification: false,
    minPasswordLength: 8,
  },

  session: {
    expiresIn: 60 * 60 * 24 * 30, // 30 days
    cookieCache: {
      enabled: true,
      maxAge: 60, // 60 s — reduces DB reads
    },
  },

  plugins: [
    organization({
      allowUserToCreateOrganization: true,
      organizationLimit: 5,
      membershipLimit: 100,
      // Map better-auth's expected model/field names onto this project's Prisma schema.
      // - Prisma model `OrganizationMember` (not `Member`)
      // - Prisma model `OrganizationInvitation` (not `Invitation`)
      // - FK field `orgId` on both (not `organizationId`)
      schema: {
        member: {
          modelName: 'organizationMember',
          fields: { organizationId: 'orgId' },
        },
        invitation: {
          modelName: 'organizationInvitation',
          fields: { organizationId: 'orgId' },
        },
      },
    }),
  ],

  advanced: {
    defaultCookieAttributes: {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
    },
  },
});

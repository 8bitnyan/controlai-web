import { BrokerKind, IngestDirection, RetentionPeriod, ThroughputTier } from '@controlai-web/shared-types';
import { TRPCError } from '@trpc/server';
import { createHash, X509Certificate } from 'node:crypto';
import { z } from 'zod';
import { bootstrapSystemRootBroker } from '../lib/bootstrap-system-root-broker';
import { decryptToken, encryptToken } from '../lib/crypto';
import { callDaemon } from '../lib/daemon-client';
import { resolveBrokerChain } from '../lib/resolve-broker-chain';
import { resolveInstanceForOrg } from '../lib/resolve-instance-for-org';
import { protectedProcedure, router } from '../trpc';

const ADMIN_ONLY_MESSAGE = '이 기능은 관리자 조직만 접근할 수 있습니다.';
const ADMIN_DAEMON_NOT_CONFIGURED_MESSAGE =
  'Admin daemon not configured. Set DEFAULT_DAEMON_BASE_URL and DEFAULT_DAEMON_BEARER_TOKEN environment variables and restart the server.';

// Daemon has no standalone CA endpoint — the `ca_pem` only ships inside cert-mint
// responses. Cache per (tenantId, siteId) so we mint at most one throwaway cert
// per process to populate it. Rotation also refreshes this cache.
const caCache = new Map<string, string>();
function caCacheKey(tenantId: string, siteId: string) { return `${tenantId}::${siteId}`; }

async function fetchOrMintCa(instance: any, tenantId: string, siteId: string): Promise<string | null> {
  const key = caCacheKey(tenantId, siteId);
  const cached = caCache.get(key);
  if (cached) return cached;
  try {
    const minted = await callDaemon<any>(instance, `/v1/tenants/${tenantId}/sites/${siteId}/pki/certs`, {
      method: 'POST',
      body: JSON.stringify({ gateway: 'admin-ca-probe' }),
    });
    if (typeof minted?.ca_pem === 'string' && minted.ca_pem.length > 0) {
      caCache.set(key, minted.ca_pem);
      return minted.ca_pem;
    }
  } catch (err) {
    console.warn('[systemDefaults] CA probe mint failed', { tenantId, siteId, err: err instanceof Error ? err.message : String(err) });
  }
  return null;
}

async function loadBoardProvisioningTemplate(ctx: any, adminOrgId: string) {
  const root = await ctx.prisma.broker.findFirst({
    where: { isSystemRoot: true },
    select: { id: true, tlsServername: true, controlaiTenantId: true, controlaiSiteId: true, mqttCert: true, mqttKey: true },
  });
  if (!root) {
    throw new TRPCError({ code: 'NOT_FOUND', message: 'System Root Broker not configured yet — run /setup or seed.' });
  }
  if (!root.controlaiTenantId || !root.controlaiSiteId || !root.tlsServername) {
    return { ready: false as const, reason: 'Broker not yet wired to daemon' };
  }
  if (!root.mqttCert || !root.mqttKey) {
    return { ready: false as const, reason: 'Bridge cert not yet minted' };
  }

  const instance = await resolveInstanceForOrg(adminOrgId, ctx.prisma);
  if (!instance) throw new TRPCError({ code: 'PRECONDITION_FAILED', message: ADMIN_DAEMON_NOT_CONFIGURED_MESSAGE });

  const caPem = await fetchOrMintCa(instance, root.controlaiTenantId, root.controlaiSiteId);
  if (!caPem) {
    return { ready: false as const, reason: 'Daemon CA fetch failed (no /pki/ca endpoint and CA probe mint returned no ca_pem)' };
  }
  const ca = { ca_pem: caPem };

  const certPem = decryptToken(root.mqttCert);
  const keyPem = decryptToken(root.mqttKey);
  const fingerprint = createHash('sha256').update(certPem).digest('hex').slice(0, 8);
  let notAfter: string | null = null;
  try {
    notAfter = new Date(new X509Certificate(certPem).validTo).toISOString();
  } catch {
    notAfter = null;
  }

  return {
    ready: true as const,
    endpointURL: `mqtts://${root.tlsServername}:8883`,
    groupId: root.controlaiTenantId,
    caPem: ca.ca_pem,
    certPem,
    keyPem,
    fingerprint,
    notAfter,
  };
}

async function requireSystemAdminOrg(ctx: any) {
  const activeOrg = await ctx.prisma.organization.findFirst({
    where: {
      members: { some: { userId: ctx.userId } },
    },
    select: { id: true, isSystemAdmin: true },
    orderBy: { createdAt: 'asc' },
  });

  if (!activeOrg?.isSystemAdmin) {
    throw new TRPCError({ code: 'FORBIDDEN', message: ADMIN_ONLY_MESSAGE });
  }

  return activeOrg;
}

export const systemDefaultsRouter = router({
  get: protectedProcedure.query(async ({ ctx }) => {
    const root = await ctx.prisma.broker.findFirst({ where: { isSystemRoot: true }, select: { id: true } });
    if (!root) {
      return {
        brokerKind: 'MOSQUITTO',
        ingestDirection: 'BI',
        throughputTier: 'MID',
        retentionPeriod: 'D1',
        name: 'System Root Broker',
        endpointURL: null,
        mqttCert: null,
        mqttKey: null,
        tlsServername: null,
        controlaiTenantId: null,
        controlaiSiteId: null,
      };
    }

    const [resolved, broker] = await Promise.all([
      resolveBrokerChain(root.id, ctx.prisma),
      ctx.prisma.broker.findUnique({
        where: { id: root.id },
        select: {
          brokerKind: true,
          ingestDirection: true,
          throughputTier: true,
          retentionPeriod: true,
          name: true,
          mqttCert: true,
          mqttKey: true,
          tlsServername: true,
          controlaiTenantId: true,
          controlaiSiteId: true,
        },
      }),
    ]);

    if (!broker) throw new TRPCError({ code: 'NOT_FOUND' });

    return {
      brokerKind: resolved?.brokerKind ?? broker.brokerKind,
      ingestDirection: resolved?.ingestDirection ?? broker.ingestDirection,
      throughputTier: resolved?.throughputTier ?? broker.throughputTier,
      retentionPeriod: resolved?.retentionPeriod ?? broker.retentionPeriod,
      name: broker.name,
      endpointURL: resolved?.endpoint ?? null,
      mqttCert: broker.mqttCert,
      mqttKey: broker.mqttKey,
      tlsServername: broker.tlsServername,
      controlaiTenantId: broker.controlaiTenantId,
      controlaiSiteId: broker.controlaiSiteId,
    };
  }),

  update: protectedProcedure
    .input(
      z.object({
        brokerKind: z.nativeEnum(BrokerKind),
        ingestDirection: z.nativeEnum(IngestDirection),
        throughputTier: z.nativeEnum(ThroughputTier),
        retentionPeriod: z.nativeEnum(RetentionPeriod),
        name: z.string().min(1),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      await requireSystemAdminOrg(ctx);

      const root = await ctx.prisma.broker.findFirst({ where: { isSystemRoot: true }, select: { id: true } });
      if (!root) throw new TRPCError({ code: 'NOT_FOUND' });

      const updated = await ctx.prisma.broker.update({
        where: { id: root.id },
        data: {
          brokerKind: input.brokerKind,
          ingestDirection: input.ingestDirection,
          throughputTier: input.throughputTier,
          retentionPeriod: input.retentionPeriod,
          name: input.name,
        },
        select: {
          id: true,
          name: true,
          brokerKind: true,
          ingestDirection: true,
          throughputTier: true,
          retentionPeriod: true,
        },
      });
      return updated;
    }),

  getBoardProvisioningTemplate: protectedProcedure.query(async ({ ctx }) => {
    const activeOrg = await requireSystemAdminOrg(ctx);
    return loadBoardProvisioningTemplate(ctx, activeOrg.id);
  }),

  rotateBoardCert: protectedProcedure.mutation(async ({ ctx }) => {
    const activeOrg = await requireSystemAdminOrg(ctx);
    const root = await ctx.prisma.broker.findFirst({
      where: { isSystemRoot: true },
      select: { id: true, controlaiTenantId: true, controlaiSiteId: true },
    });
    if (!root) {
      throw new TRPCError({ code: 'NOT_FOUND', message: 'System Root Broker not configured yet — run /setup or seed.' });
    }
    if (!root.controlaiTenantId || !root.controlaiSiteId) {
      return { ready: false as const, reason: 'Broker not yet wired to daemon' };
    }

    const instance = await resolveInstanceForOrg(activeOrg.id, ctx.prisma);
    if (!instance) throw new TRPCError({ code: 'PRECONDITION_FAILED', message: ADMIN_DAEMON_NOT_CONFIGURED_MESSAGE });

    const minted = await callDaemon<any>(instance, `/v1/tenants/${root.controlaiTenantId}/sites/${root.controlaiSiteId}/pki/certs`, {
      method: 'POST',
      body: JSON.stringify({ gateway: 'admin-board-default' }),
    });
    if (!minted?.cert_pem || !minted?.key_pem) {
      throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Daemon did not return cert_pem/key_pem' });
    }
    if (typeof minted?.ca_pem === 'string' && minted.ca_pem.length > 0) {
      caCache.set(caCacheKey(root.controlaiTenantId, root.controlaiSiteId), minted.ca_pem);
    }

    await ctx.prisma.broker.update({
      where: { id: root.id },
      data: { mqttCert: encryptToken(minted.cert_pem), mqttKey: encryptToken(minted.key_pem) },
    });
    await ctx.prisma.auditLog.create({
      data: { orgId: activeOrg.id, userId: ctx.userId, action: 'admin.systemDefaults.rotateBoardCert' },
    });
    return loadBoardProvisioningTemplate(ctx, activeOrg.id);
  }),

  bootstrap: protectedProcedure.mutation(async ({ ctx }) => {
    const activeOrg = await requireSystemAdminOrg(ctx);
    return bootstrapSystemRootBroker(ctx.prisma, activeOrg.id);
  }),
});

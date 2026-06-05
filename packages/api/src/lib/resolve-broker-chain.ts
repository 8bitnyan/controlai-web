import type { PrismaClient } from '@controlai-web/db';
import type { ResolvedBroker } from '@controlai-web/shared-types';

type BrokerChainRow = {
  id: string;
  siteId: string;
  parentBrokerId: string | null;
  name: string;
  brokerKind: string | null;
  ingestDirection: string | null;
  throughputTier: string | null;
  retentionPeriod: string | null;
  controlaiTenantId: string | null;
  controlaiSiteId: string | null;
  mqttCert: string | null;
  mqttKey: string | null;
  mqttCa: string | null;
  tlsServername: string | null;
  isDefault: boolean;
  isSystemRoot: boolean;
  canvasNodeId: string | null;
  baseURL: string | null;
  depth: number;
};

export async function resolveBrokerChain(brokerId: string, prisma: PrismaClient): Promise<ResolvedBroker | null> {
  const chain = await prisma.$queryRaw<BrokerChainRow[]>`
    WITH RECURSIVE broker_chain AS (
      SELECT
        b.id,
        b."siteGroupId" AS "siteId",
        b."parentBrokerId",
        b.name,
        b."brokerKind",
        b."ingestDirection",
        b."throughputTier",
        b."retentionPeriod",
        b."controlaiTenantId",
        b."controlaiSiteId",
        b."mqttCert",
        b."mqttKey",
        b."mqttCa",
        b."tlsServername",
        b."isDefault",
        b."isSystemRoot",
        b."canvasNodeId",
        ci."baseURL",
        0 AS depth
      FROM "Site" b
      LEFT JOIN "SiteGroup" sg ON sg.id = b."siteGroupId"
      LEFT JOIN "Project" p ON p.id = sg."projectId"
      LEFT JOIN "ControlaiInstance" ci ON ci.id = p."instanceId"
      WHERE b.id = ${brokerId}

      UNION ALL

      SELECT
        parent.id,
        parent."siteGroupId" AS "siteId",
        parent."parentBrokerId",
        parent.name,
        parent."brokerKind",
        parent."ingestDirection",
        parent."throughputTier",
        parent."retentionPeriod",
        parent."controlaiTenantId",
        parent."controlaiSiteId",
        parent."mqttCert",
        parent."mqttKey",
        parent."mqttCa",
        parent."tlsServername",
        parent."isDefault",
        parent."isSystemRoot",
        parent."canvasNodeId",
        ci."baseURL",
        bc.depth + 1 AS depth
      FROM "Site" parent
      JOIN broker_chain bc ON parent.id = bc."parentBrokerId"
      LEFT JOIN "SiteGroup" sg ON sg.id = parent."siteGroupId"
      LEFT JOIN "Project" p ON p.id = sg."projectId"
      LEFT JOIN "ControlaiInstance" ci ON ci.id = p."instanceId"
      WHERE bc.depth < 5
    )
    SELECT * FROM broker_chain ORDER BY depth ASC
  `;

  if (chain.length === 0) return null;

  const leaf = chain[0];
  if (!leaf) return null;
  const rootFirst = [...chain].reverse();
  const identitySource =
    rootFirst.find(
      (row) =>
        row.mqttCert !== null &&
        row.mqttKey !== null &&
        row.mqttCa !== null &&
        row.tlsServername !== null &&
        row.controlaiTenantId !== null &&
        row.controlaiSiteId !== null,
    ) ?? rootFirst.find((row) => row.isSystemRoot) ?? rootFirst[0];

  const endpoint = (() => {
    if (!identitySource?.baseURL) return null;
    try {
      const normalized = identitySource.baseURL.replace(/\/$/, '');
      const host = new URL(normalized).hostname;
      return `mqtts://${host}:8883`;
    } catch {
      return null;
    }
  })();

  return {
    endpoint,
    mqttCert: identitySource?.mqttCert ?? null,
    mqttKey: identitySource?.mqttKey ?? null,
    mqttCa: identitySource?.mqttCa ?? null,
    controlaiTenantId: identitySource?.controlaiTenantId ?? null,
    controlaiSiteId: identitySource?.controlaiSiteId ?? null,
    tlsServername: identitySource?.tlsServername ?? null,
    brokerKind: (leaf.brokerKind ?? identitySource?.brokerKind ?? 'MOSQUITTO') as ResolvedBroker['brokerKind'],
    ingestDirection: (leaf.ingestDirection ?? identitySource?.ingestDirection ?? 'BI') as ResolvedBroker['ingestDirection'],
    throughputTier: (leaf.throughputTier ?? identitySource?.throughputTier ?? 'MID') as ResolvedBroker['throughputTier'],
    retentionPeriod: (leaf.retentionPeriod ?? identitySource?.retentionPeriod ?? 'D1') as ResolvedBroker['retentionPeriod'],
    name: leaf.name,
    id: leaf.id,
    siteId: leaf.siteId,
    isDefault: leaf.isDefault,
    isSystemRoot: leaf.isSystemRoot,
    parentBrokerId: leaf.parentBrokerId,
    canvasNodeId: leaf.canvasNodeId,
    hasMqttCert: Boolean(identitySource?.mqttCert),
    identitySourceBrokerId: identitySource?.id ?? leaf.id,
  };
}

const brokerChainCache = new WeakMap<PrismaClient, Map<string, Promise<ResolvedBroker | null>>>();

export function resolveBrokerChainCached(brokerId: string, prisma: PrismaClient): Promise<ResolvedBroker | null> {
  let prismaCache = brokerChainCache.get(prisma);
  if (!prismaCache) {
    prismaCache = new Map();
    brokerChainCache.set(prisma, prismaCache);
  }

  const cached = prismaCache.get(brokerId);
  if (cached) return cached;

  const pending = resolveBrokerChain(brokerId, prisma);
  prismaCache.set(brokerId, pending);
  return pending;
}

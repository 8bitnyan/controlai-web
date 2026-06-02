import type { PrismaClient } from '@controlai-web/db';

const SYSTEM_DEFAULTS_NAME = 'System Defaults';
const SYSTEM_ROOT_BROKER_NAME = 'System Root Broker';

export async function bootstrapSystemRootBroker(
  prisma: PrismaClient,
  adminOrgId: string,
): Promise<{ brokerId: string | null; bootstrapped: boolean }> {
  const existingRoot = await prisma.broker.findFirst({
    where: { isSystemRoot: true },
    select: { id: true },
  });

  if (existingRoot) {
    return { brokerId: existingRoot.id, bootstrapped: false };
  }

  return prisma.$transaction(async (tx) => {
    const rootInTxn = await tx.broker.findFirst({
      where: { isSystemRoot: true },
      select: { id: true },
    });

    if (rootInTxn) {
      return { brokerId: rootInTxn.id, bootstrapped: false };
    }

    let project = await tx.project.findFirst({
      where: { orgId: adminOrgId, name: SYSTEM_DEFAULTS_NAME },
      select: { id: true, instanceId: true },
    });

    if (!project) {
      const instance = await tx.controlaiInstance.findFirst({
        where: { orgId: adminOrgId },
        orderBy: { createdAt: 'asc' },
        select: { id: true },
      });

      if (!instance) {
        console.warn('[bootstrapSystemRootBroker] Skipping bootstrap: no ControlaiInstance found for admin org', {
          adminOrgId,
        });
        return { brokerId: null, bootstrapped: false };
      }

      project = await tx.project.create({
        data: {
          orgId: adminOrgId,
          instanceId: instance.id,
          name: SYSTEM_DEFAULTS_NAME,
        },
        select: { id: true, instanceId: true },
      });
    }

    let site = await tx.site.findFirst({
      where: { projectId: project.id, name: SYSTEM_DEFAULTS_NAME },
      select: { id: true },
    });

    if (!site) {
      site = await tx.site.create({
        data: {
          projectId: project.id,
          name: SYSTEM_DEFAULTS_NAME,
        },
        select: { id: true },
      });
    }

    const broker = await tx.broker.create({
      data: {
        siteId: site.id,
        parentBrokerId: null,
        isSystemRoot: true,
        isDefault: false,
        name: SYSTEM_ROOT_BROKER_NAME,
        brokerKind: 'MOSQUITTO',
        ingestDirection: 'BI',
        throughputTier: 'MID',
        retentionPeriod: 'D1',
      },
      select: { id: true },
    });

    // Keep any existing "System Root Listener" gateway in this SiteGroup
    // flagged so the badge/non-deletable invariant survives reseeds.
    await tx.gateway.updateMany({
      where: { siteId: site.id, label: 'System Root Listener' },
      data: { isSystemRoot: true },
    });

    return { brokerId: broker.id, bootstrapped: true };
  });
}

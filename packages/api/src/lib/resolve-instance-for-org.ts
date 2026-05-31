import type { ControlaiInstance, PrismaClient } from '@controlai-web/db';

export async function resolveInstanceForOrg(
  orgId: string,
  prisma: PrismaClient,
): Promise<ControlaiInstance | null> {
  const ownInstance = await prisma.controlaiInstance.findFirst({
    where: { orgId, legacy: false },
    orderBy: { createdAt: 'asc' },
  })

  if (ownInstance) {
    return ownInstance
  }

  const adminOrg = await prisma.organization.findFirst({
    where: { isSystemAdmin: true },
  })

  if (!adminOrg) {
    return null
  }

  return prisma.controlaiInstance.findFirst({
    where: { orgId: adminOrg.id, legacy: false },
    orderBy: { createdAt: 'asc' },
  })
}

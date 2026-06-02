import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth-server';
import { prisma } from '@controlai-web/db';
import { AppShell } from '@/components/layout/app-shell';

let adminBootstrapAttempted = false;
async function ensureAdminBootstrapped() {
  if (adminBootstrapAttempted) return;
  adminBootstrapAttempted = true;
  try {
    const { bootstrapAdmin } = await import('@controlai-web/api/lib/bootstrap-admin');
    await bootstrapAdmin(prisma);
  } catch (err) {
    console.error('[layout bootstrapAdmin fallback]', err);
  }
}

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getSession();

  if (!session?.user) {
    redirect('/sign-in');
  }

  await ensureAdminBootstrapped();

  const memberships = await prisma.organizationMember.findMany({
    where: { userId: session.user.id },
    include: { org: true },
    orderBy: { createdAt: 'asc' },
  });

  if (memberships.length === 0) {
    redirect('/setup');
  }

  const orgs = memberships.map((m) => m.org);
  const firstOrg = orgs[0]!;

  const [projects, sysAdminUser] = await Promise.all([
    prisma.project.findMany({
      where: { orgId: firstOrg.id },
      orderBy: { createdAt: 'asc' },
      select: { id: true, name: true },
    }),
    prisma.user.findUnique({
      where: { id: session.user.id },
      select: { isSystemAdmin: true },
    }),
  ]);

  return (
    <AppShell
      currentOrg={firstOrg}
      orgs={orgs}
      projects={projects}
      isSystemAdmin={sysAdminUser?.isSystemAdmin ?? false}
    >
      {children}
    </AppShell>
  );
}

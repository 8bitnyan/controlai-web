import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth-server';
import { prisma } from '@controlai-web/db';
import { createServerCaller } from '@/lib/trpc/server';
import { Card, CardContent } from '@/components/ui/card';
import { SystemDefaultsForm } from './system-defaults-form';

interface Props {
  params: Promise<{ orgId: string }>;
}

export default async function SystemDefaultsPage({ params }: Props) {
  const { orgId } = await params;
  const session = await getSession();
  if (!session?.user) redirect('/sign-in');

  const currentOrg = await prisma.organization.findFirst({
    where: {
      id: orgId,
      members: { some: { userId: session.user.id } },
    },
    select: { id: true, isSystemAdmin: true },
  });

  if (!currentOrg) redirect('/');

  const caller = await createServerCaller();
  const defaults = currentOrg.isSystemAdmin ? await caller.systemDefaults.get() : null;

  return (
    <div className="space-y-6 p-6">
      <div className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">시스템 기본 브로커</h1>
        <p className="text-sm text-muted-foreground">
          관리자 조직의 기본 브로커 템플릿을 설정합니다. 새 기본 브로커 생성 시 이 값이 기본 메타 정보로 사용됩니다.
        </p>
      </div>

      {!currentOrg.isSystemAdmin ? (
        <Card>
          <CardContent className="pt-6 text-sm text-muted-foreground">
            이 기능은 관리자 조직만 접근할 수 있습니다.
          </CardContent>
        </Card>
      ) : defaults ? <SystemDefaultsForm initialValues={defaults} /> : null}
    </div>
  );
}

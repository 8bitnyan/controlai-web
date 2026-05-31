import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth-server';
import { prisma } from '@controlai-web/db';
import { BrokersClient } from '@/components/brokers/brokers-client';
import { BrokerForm } from '@/components/domain/broker-form';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';

interface Props {
  params: Promise<{ orgId: string; projectId: string; siteId: string }>;
}

export default async function BrokersPage({ params }: Props) {
  const { orgId, projectId, siteId } = await params;
  const session = await getSession();
  if (!session?.user) redirect('/sign-in');

  const membership = await prisma.organizationMember.findUnique({
    where: { orgId_userId: { orgId, userId: session.user.id } },
  });
  if (!membership) redirect(`/orgs/${orgId}/projects`);

  const site = await prisma.site.findFirst({
    where: { id: siteId, project: { orgId } },
  });
  if (!site) redirect(`/orgs/${orgId}/projects/${projectId}`);

  return (
    <div className="space-y-4 p-6">
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">브로커</h1>
          <p className="text-sm text-muted-foreground">브로커는 MQTT 메시지 브로커 인스턴스입니다.</p>
        </div>
        <Dialog>
          <DialogTrigger asChild>
            <Button>+ 새 브로커</Button>
          </DialogTrigger>
          <DialogContent className="sm:max-w-[425px]">
            <DialogHeader>
              <DialogTitle className="font-semibold">새 브로커 추가</DialogTitle>
              <DialogDescription>현장에 새 MQTT 브로커를 프로비저닝합니다.</DialogDescription>
            </DialogHeader>
            <BrokerForm orgId={orgId} siteGroupId={siteId} />
          </DialogContent>
        </Dialog>
      </div>
      <BrokersClient orgId={orgId} projectId={projectId} siteGroupId={siteId} />
    </div>
  );
}

import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth-server';
import { prisma } from '@controlai-web/db';
import { Breadcrumb } from '@/components/layout/breadcrumb';
import { SiteLastVisitedTracker } from '@/components/layout/site-last-visited-tracker';
import { SiteTabClient } from './site-tab-client';
import { SiteLocationButton } from './site-location-button';
import { LiveTelemetryProvider } from '@/components/live-telemetry-provider';
import { SimulationToggle } from '@/components/canvas/simulation-toggle';
import { LiveBrokerLogPopup } from '@/components/brokers/live-broker-log-popup';

interface LayoutProps {
  children: React.ReactNode;
  params: Promise<{
    orgId: string;
    projectId: string;
    siteId: string;
  }>;
}

const TABS = [
  { label: 'Canvas', suffix: '' },
  { label: 'Dashboard', suffix: '/dashboard' },
  { label: 'Devices', suffix: '/devices' },
  { label: 'Gateways', suffix: '/gateways' },
  { label: '브로커', suffix: '/brokers' },
  { label: 'Floor Plans', suffix: '/floor-plans' },
  { label: 'TSDB', suffix: '/tsdb' },
] as const;

export default async function SiteGroupLayout({ children, params }: LayoutProps) {
  const { orgId, projectId, siteId } = await params;

  const session = await getSession();
  if (!session?.user) redirect('/sign-in');

  const membership = await prisma.organizationMember.findUnique({
    where: { orgId_userId: { orgId, userId: session.user.id } },
  });
  if (!membership) redirect(`/orgs/${orgId}/projects`);

  const site = await prisma.site.findFirst({
    where: { id: siteId, project: { orgId } },
    include: { project: true },
  });
  if (!site) redirect(`/orgs/${orgId}/projects/${projectId}`);

  const base = `/orgs/${orgId}/projects/${projectId}/sites/${siteId}`;

  return (
    <div className="flex flex-col h-full">
      <SiteLastVisitedTracker projectId={projectId} siteId={siteId} />
      {/* Header + tabs */}
      <div className="px-6 pt-5 pb-0 border-b bg-background">
        <Breadcrumb
          segments={[
            { label: 'Projects', href: `/orgs/${orgId}/projects` },
            { label: site.project.name, href: `/orgs/${orgId}/projects/${projectId}` },
            { label: site.name },
          ]}
        />
        <div className="mt-1 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold">{site.name}</h1>
            <SiteLocationButton
              orgId={orgId}
              siteId={siteId}
              initialLocation={{
                latitude: (site as any).latitude ?? null,
                longitude: (site as any).longitude ?? null,
                address: (site as any).address ?? null,
              }}
            />
          </div>
          <div className="flex items-center gap-2">
            <LiveBrokerLogPopup />
            <SimulationToggle orgId={orgId} siteGroupId={siteId} />
          </div>
        </div>

        {/* Tab row */}
        <nav className="flex gap-0 mt-3 -mb-px" aria-label="Site group sections">
          {TABS.map(({ label, suffix }) => {
            const href = `${base}${suffix}`;
            return (
              <SiteTabClient
                key={href}
                href={href}
                label={label}
                base={base}
                suffix={suffix}
              />
            );
          })}
        </nav>
      </div>

      {/* Page content */}
      <LiveTelemetryProvider orgId={orgId} siteId={siteId}>
        <div className="flex-1 overflow-auto">{children}</div>
      </LiveTelemetryProvider>
    </div>
  );
}

'use client';

import Link from 'next/link';
import { useParams, usePathname, useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { UserMenu } from '@/components/auth/user-menu';
import { Separator } from '@/components/ui/separator';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { trpc } from '@/lib/trpc/client';
import { NaverMapsProvider } from '@/components/providers/navermaps-provider';
import { SiteLocationPicker, type LocationValue } from '@/components/sites/site-location-picker';
import {
  Building2,
  LayoutDashboard,
  Server,
  Settings,
  FolderOpen,
  ChevronDown,
  ArrowLeft,
  Plus,
  Loader2,
  ChevronRight,
  ShieldCheck,
  Map as MapIcon,
} from 'lucide-react';

interface OrgInfo {
  id: string;
  name: string;
  slug: string;
}

interface ProjectInfo {
  id: string;
  name: string;
  parentProjectId?: string | null;
}

interface AppShellProps {
  children: React.ReactNode;
  currentOrg?: OrgInfo;
  orgs?: OrgInfo[];
  projects?: ProjectInfo[];
  isSystemAdmin?: boolean;
}

export function AppShell({
  children,
  currentOrg,
  orgs = [],
  projects = [],
  isSystemAdmin = false,
}: AppShellProps) {
  const pathname = usePathname();
  const params = useParams<{ orgId?: string; projectId?: string; siteId?: string }>();
  const router = useRouter();
  const [createOpen, setCreateOpen] = useState(false);
  const [siteName, setSiteName] = useState('');
  const [createError, setCreateError] = useState<string | null>(null);
  const [parentSiteId, setParentSiteId] = useState<string>('root');
  const [siteLocation, setSiteLocation] = useState<LocationValue | null>(null);
  const [expandedProjects, setExpandedProjects] = useState<Record<string, boolean>>({});
  const [expandedSites, setExpandedSites] = useState<Record<string, boolean>>({});
  const orgId = params.orgId ?? currentOrg?.id;
  const projectId = params.projectId;
  const siteId = params.siteId;
  const isProjectContext = useMemo(
    () => Boolean(orgId && projectId && pathname.startsWith(`/orgs/${orgId}/projects/${projectId}`)),
    [orgId, projectId, pathname],
  );

  const utils = trpc.useUtils();
  const { data: sites } = trpc.site.list.useQuery(
    { orgId: orgId ?? '', projectId: projectId ?? '' },
    { enabled: Boolean(isProjectContext && orgId && projectId) },
  );
  const activeProject = projects.find((project) => project.id === projectId);
  const createSite = trpc.site.create.useMutation({
    onSuccess: async (createdSite) => {
      if (!orgId || !projectId) return;
      await utils.site.list.invalidate({ orgId, projectId });
      setCreateOpen(false);
      setSiteName('');
      setSiteLocation(null);
      router.push(`/orgs/${orgId}/projects/${projectId}/sites/${createdSite.id}`);
    },
  });

  const sidebarLinks = currentOrg
    ? [
        {
          label: 'Projects',
          href: `/orgs/${currentOrg.id}/projects`,
          icon: FolderOpen,
        },
        {
          label: 'All Sites (현장)',
          href: `/orgs/${currentOrg.id}/sites`,
          icon: Building2,
        },
        {
          label: 'Instances',
          href: `/orgs/${currentOrg.id}/instances`,
          icon: Server,
        },
        {
          label: 'Settings',
          href: `/orgs/${currentOrg.id}/settings`,
          icon: Settings,
        },
        ...(isSystemAdmin
          ? [
              {
                label: 'Device Types',
                href: '/admin/device-types',
                icon: ShieldCheck,
              },
              {
                label: '시스템 기본값',
                href: `/orgs/${currentOrg.id}/settings/system-defaults`,
                icon: ShieldCheck,
              },
            ]
          : []),
      ]
    : [];

  const projectChildrenMap = useMemo(() => {
    const map = new Map<string | null, ProjectInfo[]>();
    for (const project of projects) {
      const key = project.parentProjectId ?? null;
      const items = map.get(key) ?? [];
      items.push(project);
      map.set(key, items);
    }
    return map;
  }, [projects]);

  const siteChildrenMap = useMemo(() => {
    const map = new Map<string | null, NonNullable<typeof sites>[number][]>();
    for (const site of sites ?? []) {
      const key = site.parentSiteId ?? null;
      const items = map.get(key) ?? [];
      items.push(site);
      map.set(key, items);
    }
    return map;
  }, [sites]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!orgId || !projectId) return;
    setCreateError(null);
    try {
      await createSite.mutateAsync({
        orgId,
        projectId,
        name: siteName,
        parentSiteId: parentSiteId === 'root' ? undefined : parentSiteId,
        latitude: siteLocation?.latitude ?? undefined,
        longitude: siteLocation?.longitude ?? undefined,
        address: siteLocation?.address ?? undefined,
      });
      } catch (err) {
      setCreateError(err instanceof Error ? err.message : '현장 생성에 실패했습니다');
    }
  }

  return (
    <div className="flex min-h-screen flex-col">
      {/* Top navigation bar */}
      <header className="sticky top-0 z-40 flex h-14 items-center border-b bg-background px-4 gap-4">
        {/* Logo */}
        <Link href="/" className="flex items-center gap-2 font-semibold">
          <LayoutDashboard className="h-5 w-5 text-primary" />
          <span className="hidden sm:block">controlai</span>
        </Link>

        <Separator orientation="vertical" className="h-6" />

        {/* Org switcher */}
        {currentOrg && (
          <div className="flex items-center gap-1">
            <button className="flex items-center gap-1.5 rounded-md px-2 py-1 text-sm font-medium hover:bg-accent">
              <span className="max-w-[140px] truncate">{currentOrg.name}</span>
              {orgs.length > 1 && <ChevronDown className="h-3.5 w-3.5 opacity-60" />}
            </button>
          </div>
        )}

        {/* Spacer */}
        <div className="flex-1" />

        {/* User menu */}
        <UserMenu />
      </header>

      <div className="flex flex-1">
        {/* Left sidebar */}
        {currentOrg && (
          <aside className="hidden w-56 flex-shrink-0 border-r bg-background/50 lg:flex lg:flex-col">
            <nav className="flex flex-col gap-1 p-3">
              {isProjectContext ? (
                <>
                  <Link
                    href={`/orgs/${orgId}/projects`}
                    className="flex items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
                  >
                    <ArrowLeft className="h-4 w-4 flex-shrink-0" />
                    ← 조직으로 돌아가기
                  </Link>
                  <Separator className="my-1" />
                  <p className="px-3 py-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    {activeProject?.name ?? 'Project'}
                  </p>
                  {(siteChildrenMap.get(null) ?? []).map((site) => {
                    const renderSiteNode = (node: NonNullable<typeof sites>[number], depth: number) => {
                      const children = siteChildrenMap.get(node.id) ?? [];
                      const hasKids = children.length > 0;
                      const isOpen = expandedSites[node.id] ?? true;
                      return (
                        <div key={node.id}>
                          <div className="flex items-center" style={{ paddingLeft: `${depth * 16}px` }}>
                            <button
                              type="button"
                              onClick={() => hasKids && setExpandedSites((prev) => ({ ...prev, [node.id]: !isOpen }))}
                              className={cn('flex h-4 w-4 items-center justify-center text-muted-foreground', !hasKids && 'invisible')}
                              aria-label={isOpen ? 'Collapse' : 'Expand'}
                            >
                              {isOpen ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
                            </button>
                            <Link href={`/orgs/${orgId}/projects/${projectId}/sites/${node.id}`} className={cn('flex flex-1 items-center gap-2.5 rounded-md px-3 py-2 text-sm transition-colors', siteId === node.id ? 'bg-accent text-accent-foreground' : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground')}>
                              <Building2 className="h-3.5 w-3.5 flex-shrink-0" />
                              <span className="truncate">{node.name}</span>
                            </Link>
                          </div>
                          {isOpen && depth < 2 && children.map((child) => renderSiteNode(child, depth + 1))}
                        </div>
                      );
                    };
                    return renderSiteNode(site, 0);
                  })}
                  {/* Project-level map link */}
                  {orgId && projectId && (
                    <Link
                      href={`/orgs/${orgId}/projects/${projectId}/map`}
                      className={cn(
                        'flex items-center gap-2.5 rounded-md px-3 py-2 text-sm transition-colors',
                        pathname.startsWith(`/orgs/${orgId}/projects/${projectId}/map`)
                          ? 'bg-accent text-accent-foreground'
                          : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground',
                      )}
                    >
                      <MapIcon className="h-3.5 w-3.5 flex-shrink-0" aria-hidden />
                      <span className="truncate">Site Map</span>
                    </Link>
                  )}
                  <div className="pt-2">
                    <Button className="w-full" onClick={() => setCreateOpen(true)}>
                      <Plus className="mr-2 h-4 w-4" />+ 새 현장
                    </Button>
                  </div>
                </>
              ) : (
                sidebarLinks.map((link) => {
                const Icon = link.icon;
                const isActive = pathname.startsWith(link.href);
                return (
                  <Link
                    key={link.href}
                    href={link.href}
                    className={cn(
                      'flex items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium transition-colors',
                      isActive
                        ? 'bg-accent text-accent-foreground'
                        : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground',
                    )}
                  >
                    <Icon className="h-4 w-4 flex-shrink-0" />
                    {link.label}
                  </Link>
                );
              })
              )}

              {!isProjectContext && projects.length > 0 && (
                <>
                  <Separator className="my-1" />
                  <p className="px-3 py-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Projects
                  </p>
                  {(projectChildrenMap.get(null) ?? []).map((project) => {
                    const renderProjectNode = (node: ProjectInfo, depth: number) => {
                      const children = projectChildrenMap.get(node.id) ?? [];
                      const hasKids = children.length > 0;
                      const isOpen = expandedProjects[node.id] ?? true;
                      return (
                        <div key={node.id}>
                          <div className="flex items-center" style={{ paddingLeft: `${depth * 16}px` }}>
                            <button
                              type="button"
                              onClick={() => hasKids && setExpandedProjects((prev) => ({ ...prev, [node.id]: !isOpen }))}
                              className={cn('flex h-4 w-4 items-center justify-center text-muted-foreground', !hasKids && 'invisible')}
                              aria-label={isOpen ? 'Collapse' : 'Expand'}
                            >
                              {isOpen ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
                            </button>
                            <Link href={`/orgs/${currentOrg.id}/projects/${node.id}`} className={cn('flex flex-1 items-center gap-2.5 rounded-md px-3 py-2 text-sm transition-colors', pathname.includes(node.id) ? 'bg-accent text-accent-foreground' : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground')}>
                              <FolderOpen className="h-3.5 w-3.5 flex-shrink-0" />
                              <span className="truncate">{node.name}</span>
                            </Link>
                          </div>
                          {isOpen && depth < 2 && children.map((child) => renderProjectNode(child, depth + 1))}
                        </div>
                      );
                    };
                    return renderProjectNode(project, 0);
                  })}
                </>
              )}
            </nav>

            <Dialog
              open={createOpen}
              onOpenChange={(open) => {
                setCreateOpen(open);
                if (!open) {
                  setSiteName('');
                  setSiteLocation(null);
                  setCreateError(null);
                }
              }}
            >
              <DialogContent className="max-w-lg">
                <DialogHeader>
                  <DialogTitle className="font-semibold">새 현장 만들기</DialogTitle>
                </DialogHeader>
                <form onSubmit={handleCreate} className="space-y-4">
                  {createError && (
                    <div role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
                      {createError}
                    </div>
                  )}
                  <div className="space-y-2">
                    <Label htmlFor="sidebar-site-name">현장 이름</Label>
                    <Input
                      id="sidebar-site-name"
                      required
                      value={siteName}
                      onChange={(e) => setSiteName(e.target.value)}
                      placeholder="Factory A"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="sidebar-parent-site">부모 현장</Label>
                    <select
                      id="sidebar-parent-site"
                      className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                      value={parentSiteId}
                      onChange={(e) => setParentSiteId(e.target.value)}
                    >
                      <option value="root">최상위 (루트)</option>
                      {(sites ?? []).map((site) => (
                        <option key={site.id} value={site.id}>{site.name}</option>
                      ))}
                    </select>
                  </div>
                  {/* Location picker — degrades gracefully when Naver Maps key is not set */}
                  <div className="space-y-2">
                    <Label>위치 (선택사항)</Label>
                    <p className="text-xs text-muted-foreground">
                      지도를 클릭해 현장 위치를 설정하세요.
                    </p>
                    <NaverMapsProvider>
                      <SiteLocationPicker
                        value={siteLocation}
                        onChange={setSiteLocation}
                        className="h-48"
                      />
                    </NaverMapsProvider>
                    {siteLocation?.address && (
                      <p className="text-xs text-muted-foreground truncate">
                        {siteLocation.address}
                      </p>
                    )}
                  </div>
                  <DialogFooter>
                    <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
                      취소
                    </Button>
                    <Button type="submit" disabled={createSite.isPending}>
                      {createSite.isPending ? (
                        <><Loader2 className="mr-2 h-4 w-4 animate-spin" />생성 중…</>
                      ) : (
                        '만들기'
                      )}
                    </Button>
                  </DialogFooter>
                </form>
              </DialogContent>
            </Dialog>
          </aside>
        )}

        {/* Main content */}
        <main className="flex-1 overflow-auto p-6">{children}</main>
      </div>
    </div>
  );
}

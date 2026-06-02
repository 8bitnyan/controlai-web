'use client';

import { useEffect, useMemo, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { trpc } from '@/lib/trpc/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Loader2, MapPin, Plus } from 'lucide-react';
import { NaverMapsProvider } from '@/components/providers/navermaps-provider';
import { SiteLocationPicker, type LocationValue } from '@/components/sites/site-location-picker';

export default function ProjectDetailPage() {
  const { orgId, projectId } = useParams<{ orgId: string; projectId: string }>();
  const router = useRouter();
  const [createOpen, setCreateOpen] = useState(false);
  const [siteName, setSiteName] = useState('');
  const [createError, setCreateError] = useState<string | null>(null);
  const [siteLocation, setSiteLocation] = useState<LocationValue | null>(null);

  const { data: sites, isLoading } = trpc.site.list.useQuery({ orgId, projectId });
  const utils = trpc.useUtils();

  const firstSiteId = useMemo(() => {
    if (!sites || sites.length === 0) return null;
    return [...sites].sort((a, b) => +new Date(a.createdAt) - +new Date(b.createdAt))[0]?.id ?? null;
  }, [sites]);

  const createSite = trpc.site.create.useMutation({
    onSuccess: async (createdSite) => {
      await utils.site.list.invalidate({ orgId, projectId });
      setCreateOpen(false);
      setSiteName('');
      setSiteLocation(null);
      router.replace(`/orgs/${orgId}/projects/${projectId}/sites/${createdSite.id}`);
    },
  });

  useEffect(() => {
    if (isLoading || !sites || sites.length === 0) return;
    const key = `lastVisitedSite:${projectId}`;
    const lastVisitedSiteId = window.localStorage.getItem(key);
    const targetSiteId = sites.some((site) => site.id === lastVisitedSiteId)
      ? lastVisitedSiteId
      : firstSiteId;
    if (targetSiteId) {
      router.replace(`/orgs/${orgId}/projects/${projectId}/sites/${targetSiteId}`);
    }
  }, [firstSiteId, isLoading, orgId, projectId, router, sites]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setCreateError(null);
    try {
      await createSite.mutateAsync({
        orgId,
        projectId,
        name: siteName,
        latitude: siteLocation?.latitude ?? undefined,
        longitude: siteLocation?.longitude ?? undefined,
        address: siteLocation?.address ?? undefined,
      });
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : '현장 생성에 실패했습니다');
    }
  }

  if (isLoading) {
    return <div className="text-sm text-muted-foreground">현장을 불러오는 중…</div>;
  }

  if (!sites || sites.length === 0) {
    return (
      <div className="space-y-6">
        <div className="flex flex-col items-center justify-center rounded-lg border border-dashed px-6 py-12 text-center">
          <MapPin className="mb-4 h-10 w-10 text-muted-foreground/50" />
          <p className="text-lg font-semibold tracking-tight text-foreground">이 프로젝트에는 아직 현장이 없습니다</p>
          <Button className="mt-6" onClick={() => setCreateOpen(true)}>
            <Plus className="mr-2 h-4 w-4" />+ 새 현장 만들기
          </Button>
        </div>

        <Dialog
          open={createOpen}
          onOpenChange={(open) => {
            setCreateOpen(open);
            if (!open) { setSiteName(''); setSiteLocation(null); setCreateError(null); }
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
                <Label htmlFor="project-empty-site-name">현장 이름</Label>
                <Input
                  id="project-empty-site-name"
                  required
                  value={siteName}
                  onChange={(e) => setSiteName(e.target.value)}
                  placeholder="Factory A"
                />
              </div>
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
      </div>
    );
  }

  return null;
}

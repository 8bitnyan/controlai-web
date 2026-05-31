'use client';

import { useEffect } from 'react';

export function useLastVisitedSite(projectId: string, siteId: string) {
  useEffect(() => {
    if (!projectId || !siteId) return;
    window.localStorage.setItem(`lastVisitedSite:${projectId}`, siteId);
  }, [projectId, siteId]);
}

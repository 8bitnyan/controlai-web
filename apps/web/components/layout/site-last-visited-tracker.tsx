'use client';

import { useLastVisitedSite } from '@/hooks/use-last-visited-site';

interface SiteLastVisitedTrackerProps {
  projectId: string;
  siteId: string;
}

export function SiteLastVisitedTracker({ projectId, siteId }: SiteLastVisitedTrackerProps) {
  useLastVisitedSite(projectId, siteId);
  return null;
}

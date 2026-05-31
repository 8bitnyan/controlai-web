export default async function OrgAllSitesPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="mt-1 text-2xl font-semibold">All Sites (현장)</h1>
      </div>

      {/* TODO: Implement org-level All Sites listing and management. See openspec/changes/rename-site-hierarchy-ui/design.md Decision 11. */}
      <p className="text-sm text-muted-foreground">
        This page will list all sites (현장) across all projects in this organisation. Coming soon.
      </p>
    </div>
  );
}

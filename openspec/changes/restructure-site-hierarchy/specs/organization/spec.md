# organization Specification (Delta)

## MODIFIED Requirements

### Requirement: An Organization owns Projects, which own Sites (현장)

The Organization → Project → Site (현장) hierarchy SHALL be the primary scoping path for permissions and ownership. Each Site (Prisma model `Site`; physical table `SiteGroup`) MUST represent a sub-project deployment area (e.g. "행복아파트 A단지 1동"), and access to a Site MUST be gated on membership of the owning Organization.

#### Scenario: Listing Sites within a Project

- **GIVEN** a user is a member of Organization `org-1`
- **AND** `org-1` owns Project `proj-1`
- **AND** `proj-1` owns Sites `site-a`, `site-b`
- **WHEN** the user calls `trpc.site.list({ orgId: 'org-1', projectId: 'proj-1' })`
- **THEN** the response includes both `site-a` and `site-b`
- **AND** organization membership is enforced (a user not in `org-1` receives `FORBIDDEN`)

#### Scenario: Backward-compatible alias `trpc.siteGroup.list` still works

- **GIVEN** the same setup
- **WHEN** the user calls `trpc.siteGroup.list({ orgId: 'org-1', projectId: 'proj-1' })`
- **THEN** the response is identical to `trpc.site.list(...)` — the `siteGroup` namespace is an alias of `site` registered on `appRouter`

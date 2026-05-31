# Sidebar Nav: All Sites (현장)

## Overview
A new global navigation item in the main App Shell sidebar pointing to the future org-level Sites view (`/orgs/[orgId]/sites`).

## Implementation Details
- **Location**: `apps/web/components/layout/app-shell.tsx` (around lines 42-60).
- **Placement**: Insert between the existing "Projects" and "Instances" links (Decision 11).
- **Icon Choice**: `Building2` from `lucide-react`. `Building2` is appropriate for physical deployment locations (현장).
- **Label**: "All Sites (현장)"

## Code Example
```tsx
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
      // ... Settings
    ]
  : [];
```

## Styling & State
The link styling should inherit the exact active/inactive states natively handled by the sidebar's map function. No custom CSS is required. The active state highlights the background and text color, matching existing navigation items.

## Reference
- Decision 11: Sidebar menu for "All Sites (현장)" stub.

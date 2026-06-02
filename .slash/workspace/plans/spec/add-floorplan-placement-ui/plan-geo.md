---
plan_status: approved
last_updated: 2026-06-02T07:34:54.229Z
slash_convergence_launched_at: 2026-06-02T07:43:53.885Z
---
# Plan (Extension): Site Geo-Location + Project Naver Map

> Extends the existing change `add-floorplan-placement-ui`. The image-based per-site floor-plan device placement is **already implemented & tested** (89 unit tests green). This extension adds the **second surface** the user asked for: each site can pin its **geographic location** on a project-level **Naver map**, complementing its floor plan.

## What the user wants

```mermaid
flowchart TD
    P["Project"] --> MAP["Project Naver Map (NEW)<br/>all sites as geo markers"]
    MAP -->|click marker| SITE["Site"]
    SITE --> LOC["Site location lat/lng (NEW)<br/>set via map picker"]
    SITE --> FP["Floor plan / blueprint (DONE)<br/>image + device x/y placement"]
```

- **Naver map = project-level**: shows every site of a project as a pin at its real lat/lng. Click a pin → jump to that site (its floor plans).
- **Site location = per-site geo coords**, set with a click-to-place map picker in the site create/edit dialog.
- The **floor plan stays as built** (image + device placement). The two are complementary, not alternatives.

## Reference (sdi_oc)

| Concern | sdi_oc file | controlai-web target |
|---|---|---|
| Naver SDK loader | `apps/web/src/components/providers/navermaps-provider.tsx` | `apps/web/components/providers/navermaps-provider.tsx` (new) |
| Reusable map/marker | `apps/web/src/components/maps/naver-map.tsx` | `apps/web/components/maps/naver-map.tsx` (new) |
| Project site map | `apps/web/src/components/sites/project-map-view.tsx` | `apps/web/components/sites/project-map-view.tsx` (new) |
| Location picker | `apps/web/src/components/sites/naver-map-preview.tsx` | `apps/web/components/sites/site-location-picker.tsx` (new) |
| Geo fields | `Site.location` JSON + `SitePlacement.lat/lng` | `Site.latitude/longitude/address` columns |

## Decisions (proposed — please confirm/edit)

1. **Schema** — add nullable columns to `Site` (model maps to table `SiteGroup`):
   `latitude Float?`, `longitude Float?`, `address String?`. New Prisma migration. (Nullable → no backfill, existing sites unaffected.)
2. **tRPC** — extend `site.create` + `site.update` (`ownerAdminProcedure`) to accept optional `latitude`/`longitude`/`address`; `site.list` already returns sites and will include the new fields. Extend `CreateSiteGroupSchema`/`UpdateSiteGroupSchema` in `packages/shared-types`.
3. **Naver SDK** — load via `next/script` in a `NaverMapsProvider`, **scoped to the project-map route only** (not global) to avoid loading the SDK on every page. New env vars: `NEXT_PUBLIC_NAVER_MAP_CLIENT_ID` (public, for SDK), `NAVER_MAP_CLIENT_ID` + `NAVER_MAP_CLIENT_SECRET` (server, for geocoding). Added to `.env.example` + `docs/`.
4. **Project map route** — new page `app/(app)/orgs/[orgId]/projects/[projectId]/map/page.tsx` + a nav entry. (The current project page auto-redirects to a site, so the map needs its own route.) Markers at each site's lat/lng; click → navigate to `/sites/<id>/floor-plans`. Sites without coords listed in a side panel as "unplaced".
5. **Location picker** — `site-location-picker.tsx`: a Naver map where you click to drop/move the site pin; writes lat/lng back to the create/edit form. **Reverse geocoding** (click → address autofill) via Naver geocoder submodule — included but degrades gracefully if the secret isn't set.
6. **Live status on markers** — MVP: marker shows site name + device count + online/offline aggregate color; **no SSE streaming** on the project map (matches sdi_oc; streaming stays on the floor-plan editor). 
7. **Tests** — unit: `site.update` persists location; project-map-view marker mapping + unplaced panel; location-picker emits coords. Naver SDK fully mocked (no network). E2E: skipped-by-default guard (needs API key + seed), one happy-path stub.

## Open questions (answer any; otherwise I use the defaults above)

- **A. Project map home**: dedicated `/map` route + nav tab (default), OR replace the project page's auto-redirect with the map as the project landing?
- **B. Reverse geocoding**: include address autofill (needs `NAVER_MAP_CLIENT_SECRET`) — yes (default) / skip for MVP?
- **C. Marker live status color**: include online/offline aggregate per site (default) / just a neutral pin for MVP?

## Implementation phases (after approval)

```mermaid
flowchart LR
    G1["G1 schema migration<br/>Site lat/lng/address"] --> G2["G2 shared-types + site.create/update tRPC + tests"]
    G2 --> G3["G3 Naver provider + reusable map comps + env + d.ts"]
    G3 --> G4["G4 location picker (create/edit dialog)"]
    G3 --> G5["G5 project-map-view + /map page + nav"]
    G4 --> G6["G6 tests + E2E + docs"]
    G5 --> G6
    G6 --> V["verify → openspec sync + archive (both modes)"]
```

1. **G1 — Schema**: add columns to `Site`, create migration, `prisma generate`. (Coder, sequential — everything depends on it.)
2. **G2 — Backend**: extend site zod schemas + `site.create`/`site.update` + unit tests. (Coder)
3. **G3 — Naver foundation**: provider + `naver-map.tsx` (container/marker) + `navermaps.d.ts` + env vars + `@types/navermaps` (or local d.ts). (Coder)
4. **G4 — Location picker**: `site-location-picker.tsx` + wire into project create dialog (+ a site edit affordance) + test. (Coder, after G2+G3)
5. **G5 — Project map**: `project-map-view.tsx` + `/map/page.tsx` + nav entry + test. (Coder, after G2+G3)
6. **G6 — Tests/E2E/docs**: integration + Playwright stub + README/storage doc update. (Coder)
7. **Verify + archive**: full unit suites + tsc + `openspec validate --strict`, then sync + archive the change (covers both image + geo modes).

## OpenSpec artifacts I will author on approval

- `proposal.md` — broaden scope: add site geo-location + project Naver map; flip the "no schema change" / "no project-level map" non-goals.
- `design.md` — add Decisions 9–13 (geo columns, Naver SDK provider, project map, location picker, reverse-geocode) + revised Migration Plan.
- `specs/site-geo-map/spec.md` — **NEW capability delta** (requirements: site location persistence, project map rendering, location picker, marker→site navigation).
- `tasks.md` — append §15–§20 for the geo phases.
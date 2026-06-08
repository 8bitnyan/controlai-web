## 1. Data model

- [ ] 1.1 Add `canvasNodeId String?` to `ProvisionedBroker` in
      `packages/db/prisma/schema.prisma` + index `[orgId, projectId, canvasNodeId]`
- [ ] 1.2 Create Prisma migration; `prisma generate`
- [ ] 1.3 Confirm additive (no change to legacy `Broker`/`Site`/apply)

## 2. Provisioning API

- [ ] 2.1 `provisioning.broker.provision` — accept optional `canvasNodeId`, persist on the record
- [ ] 2.2 `provisioning.broker.list` — add `canvasNodeId` filter (and keep existing projectId filter)
- [ ] 2.3 Helper: resolve `projectId` from a `siteGroupId` (Site → Project) for canvas callers
- [ ] 2.4 Router unit tests: provision persists canvasNodeId; list filters by canvasNodeId; projectId
      resolution from site

## 3. Canvas UI — design

- [ ] 3.1 Interface-Designer: extend `.slash/design/` with a "broker provisioning panel" doc
      (status states, Provision/Start/Stop/Deprovision controls, confirm dialog, EMQX form layout),
      consistent with `DESIGN.md`, `broker-creation-modal.md`, `multi-site-canvas.md`

## 4. Canvas UI — implementation

- [ ] 4.1 `broker-node.tsx` — resolve bound broker via `provisioning.broker.list({ projectId,
      canvasNodeId })`; render real `ProvisionStatus`
- [ ] 4.2 Provisioning panel/dialog — module catalog from `provisioning.modules.list` (mqtt/*),
      module-driven config form with EMQX fields + schema validation
- [ ] 4.3 Provision action wired to `provisioning.broker.provision` with `canvasNodeId` + resolved
      `projectId` + derived `subdomain`
- [ ] 4.4 Lifecycle controls (Start/Stop/Deprovision) + status/health readout via
      `provisioning.broker.*`; confirmation on Deprovision
- [ ] 4.5 Status polling reflecting `provisionProgress`/status (mirror existing node status patterns)
- [ ] 4.6 Ensure no `apply`/daemon call path is reachable from the panel

## 5. Verification

- [ ] 5.1 `pnpm typecheck` clean
- [ ] 5.2 `pnpm lint` clean
- [ ] 5.3 `pnpm test` green (router tests; any component tests added)
- [ ] 5.4 Manual/edge: provision → running → stop → start → deprovision round-trip reflects in node
- [ ] 5.5 `openspec validate add-canvas-broker-provisioning --strict` passes
- [ ] 5.6 Confirm legacy daemon/apply tests still pass (parallel-layer regression)

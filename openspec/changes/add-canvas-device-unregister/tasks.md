# Tasks: add-canvas-device-unregister

## 1. Backend — `incomingDevice.unbindNode` mutation
- [ ] 1.1 Add `unbindNode` (orgProcedure) to `packages/api/src/routers/incomingDevice.ts`, input `{ orgId, siteGroupId, deviceKey }`, mirroring `resetOrphanedBinding`'s structure.
- [ ] 1.2 Look up the device by `deviceKey`; throw `NOT_FOUND` when missing; throw `BAD_REQUEST` (Korean message) when `registrationState !== 'REGISTERED'`.
- [ ] 1.3 Resolve the site group's broker ids; find the `IncomingDevice` `LINKED` to this `deviceKey` within that pool.
- [ ] 1.4 In one `$transaction`: update the device (`realUuid = null`, `registrationState = 'UNREGISTERED'`, `registeredAt = null`, `registeredByUserId = null`, `simulationDesired = true`); if a linked IncomingDevice exists, set it `status = 'NEW'`, `linkedDeviceId = null`.
- [ ] 1.5 Write an `AuditLog` row (`writeAudit`) with action `device.unregister`, metadata `{ priorRealUuid, deviceKey, releasedIncomingId }`.
- [ ] 1.6 Return `{ device, released: boolean, incomingId: string | null }`.

## 2. Backend tests
- [ ] 2.1 In `packages/api/src/routers/__tests__/incomingDevice.test.ts`: REGISTERED device with a LINKED IncomingDevice → device becomes UNREGISTERED (realUuid null, simulationDesired true, registeredAt/By null) AND IncomingDevice returns to NEW with linkedDeviceId null.
- [ ] 2.2 REGISTERED device with no linked IncomingDevice → device unregisters, `released = false`.
- [ ] 2.3 Non-REGISTERED device (UNREGISTERED / ORPHANED) → throws BAD_REQUEST, no writes.

## 3. Frontend — Unregister section in Node Detail dialog
- [ ] 3.1 Add `UnregisterSection` to `apps/web/components/canvas/nodes/node-detail-dialog.tsx`, structurally mirroring `OrphanSection` (destructive styling, loader, `data-testid="unregister-section"` / `data-testid="unregister-button"`).
- [ ] 3.2 Wire it to `trpc.incomingDevice.unbindNode.useMutation`; on success toast + invalidate `device.list`, `incomingDevice.listClaimCandidates`, `incomingDevice.listForSiteGroup`, then `onClose`.
- [ ] 3.3 Add `showUnregisterSection` gate: `device?.registrationState === 'REGISTERED' && orgId != null && siteGroupId != null && (deviceKey ?? device?.deviceKey) != null`; render it in the dialog body alongside the existing claim/orphan sections.
- [ ] 3.4 Korean copy: heading "디바이스 등록 해제", explanatory text (returns the node to UNREGISTERED, board reappears as a connection candidate, simulation resumes, canvas node preserved), button "등록 해제".

## 4. Frontend tests
- [ ] 4.1 Component test: section renders for a REGISTERED device, hidden for UNREGISTERED and ORPHANED.
- [ ] 4.2 Component test: clicking "등록 해제" triggers `unbindNode` with the right input and the success invalidations (mocked tRPC).

## 5. Validation
- [ ] 5.1 `openspec validate add-canvas-device-unregister --strict` clean.
- [ ] 5.2 lsp/typecheck clean on changed files; relevant unit + component tests pass.

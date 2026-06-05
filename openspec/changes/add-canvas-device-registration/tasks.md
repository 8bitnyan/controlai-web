---
plan_status: approved
last_updated: 2026-06-04T07:29:21.150Z
---
# Tasks — Canvas Device Registration

> Source of truth: `proposal.md` + `design.md` Decisions + delta `specs/device-lifecycle/spec.md`. No DB migration. Reuses existing `Device`, `IncomingDevice`, `IncomingDeviceStatus`, broker‑pool helpers, and the device‑type registry.

## 0. Preflight

- [ ] 0.1 Confirm `IncomingDevice.lastPayloadSnippet` carries the firmware `type` for live‑discovered rows (see `apps/mqtt-bridge/src/mqtt-manager.ts` snippet write + `device-tree.tsx` `firmwareTypeCode` extraction). Block if the field is unavailable.
- [ ] 0.2 Confirm `descendantsOfPool` + the `brokers under siteGroup` query pattern used by `incomingDevice.listForSiteGroup` (`packages/api/src/routers/incomingDevice.ts`).
- [ ] 0.3 Confirm `.slash/design/DESIGN.md` palette/border tokens for the hatch overlay.

## 1. Shared helper

- [ ] 1.1 Add and export `firmwareToDeviceTypeId(code: string | null | undefined): string | null` from `@controlai-web/shared-types` (device‑types module), resolving via `listDeviceTypes().find(m => m.firmwareTypeIds.includes(code))?.id ?? null`. Cover all categories (sensor + gateway), not just sensors.
- [ ] 1.2 Replace the private `n()`/inline firmware resolver in `packages/api/src/lib/registration-matcher.ts` with the shared helper (behavior‑preserving).
- [ ] 1.3 Replace the inline firmware→manifest lookup in `apps/web/components/devices/device-tree.tsx` with the shared helper.
- [ ] 1.4 Unit tests for `firmwareToDeviceTypeId` (known sensor code, known gateway code, unknown code → null, null/empty input → null).

## 2. Server — match listing + assignment

- [ ] 2.1 Add a lib `firmwareCodeFromIncoming(row): string | null` (extract `lastPayloadSnippet.type` when it is a non‑empty string) in `packages/api/src/lib/` (or inline in the router) with a unit test.
- [ ] 2.2 Implement `incomingDevice.listMatchesForNode` query (`ownerAdminProcedure`): input `{ orgId, siteGroupId, deviceKey }`; load the `Device`, resolve `deviceTypeId`; list `status: NEW` `IncomingDevice` rows whose `rootBrokerId` ∈ brokers under the site group; filter to `firmwareToDeviceTypeId(firmwareCodeFromIncoming(row)) === device.deviceTypeId`; return `[{ id, hwid, firmwareTypeCode, lastSeenAt, lastTopic }]` ordered by `lastSeenAt desc`.
- [ ] 2.3 Implement `incomingDevice.assignToNode` mutation (`ownerAdminProcedure`): input `{ orgId, deviceKey, incomingId }`; guards per delta spec (device `UNREGISTERED` + `realUuid===null`; incoming `NEW`; incoming pool root under device site group; strict firmware‑type match → `BAD_REQUEST` otherwise); `$transaction` updates `Device` (`realUuid`, `registrationState='REGISTERED'`, `registeredAt`, `registeredByUserId`) and `IncomingDevice` (`status='LINKED'`, `linkedDeviceId`); `writeAudit` action `device.assign-discovered`.
- [ ] 2.4 Unit tests for both procedures: match filtering (type match vs mismatch vs missing‑type excluded; pool scoping), successful assignment side effects + audit, and each rejection guard (already‑registered device, non‑NEW incoming, type mismatch, cross‑pool incoming).

## 3. Web — construction overlay

- [ ] 3.1 In `apps/web/components/canvas/nodes/device-node.tsx`, when `isUnregistered`, render a `pointer-events-none` absolutely‑positioned rounded diagonal hatch overlay (CSS `repeating-linear-gradient`, low opacity, muted/border token) layered above the card background and below content; keep existing dashed border. No change for other states.
- [ ] 3.2 Update/extend `apps/web/components/canvas/__tests__/device-node.spec.tsx` to assert the overlay is present for `UNREGISTERED` and absent for `REGISTERED`.

## 4. Web — assign section in Node Detail dialog

- [ ] 4.1 Pass `orgId`, `siteGroupId`, and the device's `deviceKey` (+ registrationState) from `DeviceNode` into `NodeDetailDialog` props.
- [ ] 4.2 In `node-detail-dialog.tsx`, when the device is `UNREGISTERED`, render an "Assign device" section that runs `incomingDevice.listMatchesForNode`; list each match (short hwid, firmware code, last‑seen) with an **Assign** button; empty state copy when no matches. Hide the section entirely for non‑unregistered devices.
- [ ] 4.3 Wire the **Assign** button to `incomingDevice.assignToNode`; on success show a success toast, invalidate `device.list` (`orgId`,`siteGroupId`) and `incomingDevice.listForSiteGroup`, and close the dialog. Handle/inline error on failure.
- [ ] 4.4 Component test for the assign section: renders matches for an unregistered device, hidden for a registered device, Assign triggers the mutation + invalidations (mocked tRPC).

## 5. Wire-up + E2E + verification

- [ ] 5.1 Ensure `incomingDeviceRouter` new procedures are reachable from the client (already mounted on `appRouter`); regenerate/confirm tRPC types.
- [ ] 5.2 Add/extend a Playwright happy‑path stub (e.g. under `apps/web/e2e/`) — unregistered node shows construction overlay → open detail → matching discovered device listed → Assign → node reads REGISTERED. Mock/seed discovery as the existing register E2Es do.
- [ ] 5.3 `pnpm typecheck`, `pnpm lint`, and `pnpm test` (web + api packages) pass for changed scope; fix only regressions caused by this change.
- [ ] 5.4 `openspec validate add-canvas-device-registration --strict` passes.
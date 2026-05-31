# Implementation Tasks

## 1. Prisma Schema + Migration

- [x] 1.1 Add `IncomingDevice` model + `IncomingDeviceStatus` enum to `packages/db/prisma/schema.prisma` per design Decision 6.
- [x] 1.2 Add `incomingDevices IncomingDevice[]` back-relation on `Site` model under name `"PoolRootForIncomingDevices"`.
- [x] 1.3 Add `linkedIncomingDevice IncomingDevice?` back-relation on `Device` model.
- [x] 1.4 Generate migration `add_incoming_device` via `pnpm --filter @controlai-web/db exec prisma migrate dev --name add_incoming_device`.
- [x] 1.5 Verify migration on shadow DB completes cleanly; check generated SQL includes `@@unique([rootBrokerId, hwid])`, `@@index([rootBrokerId, status])`, `@@index([lastSeenAt])`.
- [x] 1.6 Deploy to Neon via `pnpm --filter @controlai-web/db exec prisma migrate deploy`.

## 2. Pool helper (`getPoolId`)

- [x] 2.1 Add `identitySourceBrokerId` to the `ResolveBrokerChainResult` type in `packages/api/src/lib/resolve-broker-chain.ts` (= the broker id chosen as identity source by the existing fallback chain).
- [x] 2.2 Populate `identitySourceBrokerId` in the resolve-broker-chain implementation.
- [x] 2.3 Add and export `getPoolId(brokerId, prisma): Promise<string | null>` from `resolve-broker-chain.ts`. Returns `identitySourceBrokerId` or null when broker not found.
- [x] 2.4 Update `packages/shared-types/src/resolved-broker.ts` to include `identitySourceBrokerId: string`.
- [x] 2.5 Add unit tests `packages/api/src/lib/__tests__/get-pool-id.test.ts`: leaf → root, root → self, system root → self, missing broker → null.

## 3. Shared SSE envelope type

- [x] 3.1 Update or add the SSE message envelope type in `packages/shared-types/src/` to `{ poolId: string; topic: string; payload: unknown; timestamp: string; parseError?: string }`. Remove `siteId` and `nodeId` fields.
- [x] 3.2 Export as `SseBrokerMessage` from shared-types index.
- [x] 3.3 Add a sidecar event type `SseIncomingDeviceUpsertedEvent = { event: 'incoming-device-upserted'; incomingId: string }` for the IncomingDevices page live-refresh.

## 4. mqtt-bridge: pool-keyed connection

- [x] 4.1 Refactor `apps/mqtt-bridge/src/mqtt-manager.ts`: rename `clients: Map<string /*siteId*/, ...>` to pool-keyed. Add internal `ensureClientForPool(poolId, config)` that mirrors the current `ensureClient` but is poolId-keyed.
- [x] 4.2 Keep an exported `ensureClient(siteId)` wrapper that resolves siteId → poolId via `getPoolId` then calls `ensureClientForPool`. Backward-compat for `server.ts`.
- [x] 4.3 Update `client.on('message')` handler: emit envelope with `poolId` (not siteId), drop `nodeId` and `siteId` fields.
- [x] 4.4 Update logger lines from `[mqtt:${siteId}]` to `[mqtt:pool=${poolId}]`.
- [x] 4.5 Update `onSseClientDisconnected(siteId)` to resolve siteId → poolId and check `sseFanout.subscriberCount(poolId)`.

## 5. mqtt-bridge: pool-keyed broker-registry cache

- [x] 5.1 Refactor `apps/mqtt-bridge/src/broker-registry.ts` `brokerConfigCache` from siteId-keyed to poolId-keyed.
- [x] 5.2 Update `getBrokerConfig(siteId)` to resolve poolId first, then check/populate cache by poolId.
- [x] 5.3 Update `clearBrokerCache(brokerId?)`:
  - With brokerId: resolve to poolId, delete that pool's entry.
  - Without: clear all.
- [x] 5.4 Update tests `broker-registry.test.ts`: assert two leaf-siteIds resolving to the same poolId hit the same cache entry.

## 6. mqtt-bridge: pool-keyed sse-fanout

- [x] 6.1 Refactor `apps/mqtt-bridge/src/sse-fanout.ts` to pool-keyed.
- [x] 6.2 `subscribe(poolId, handler)` / `unsubscribe(poolId, handler)` / `subscriberCount(poolId)` / `emit(poolId, message)` signatures.
- [x] 6.3 Caller in `server.ts` resolves siteId → poolId before calling subscribe.
- [x] 6.4 Add internal sidecar emit method for `IncomingDeviceUpserted` events that fan to all subscribers of the same pool.

## 7. mqtt-bridge: pool-keyed redis stream

- [x] 7.1 Refactor `apps/mqtt-bridge/src/redis-writer.ts` `writeMessage` and `readMessagesAfter` to use `${poolId}:${topic}` keys.
- [x] 7.2 Callers (`mqtt-manager.ts`, `server.ts`) pass poolId, not siteId.
- [x] 7.3 No data migration; old keys age out via MAXLEN.

## 8. mqtt-bridge: IncomingDevice upsert

- [x] 8.1 Extend `MODULES_NDATA_TOPIC_RE` to also capture NBIRTH and NDEATH topics. Confirm via grep against existing topic patterns in the codebase.
- [x] 8.2 In `client.on('message')`: after extracting hwid, query `prisma.device.findFirst({ where: { realUuid: hwid, site: { brokers: { some: { id: { in: descendantsOfPool } } } } } })`. If found → existing path. If not → upsert IncomingDevice.
- [x] 8.3 Add in-memory throttle `lastIncomingUpsertByHwid: Map<string, number>` with 30s TTL. Skip DB write if within throttle.
- [x] 8.4 Truncate payload to ≤2KB JSON before storing as `lastPayloadSnippet`.
- [x] 8.5 After upsert, emit sidecar event via sseFanout to the pool's subscribers.
- [x] 8.6 Add test `apps/mqtt-bridge/src/__tests__/incoming-device-upsert.test.ts` per design Decision 14.

## 9. tRPC: `incomingDevice` router

- [x] 9.1 Create `packages/api/src/routers/incomingDevice.ts`. Use `adminProcedure` (or equivalent guard) for all procedures.
- [x] 9.2 Implement `list(input: { rootBrokerId: string, status?: IncomingDeviceStatus, take?: number, skip?: number })` — returns rows ordered by `lastSeenAt DESC`. Default status filter: `['NEW']`.
- [x] 9.3 Implement `link(input: { incomingId: string, deviceId: string })` per design Decision 7 with guards.
- [x] 9.4 Implement `register(input: { incomingId: string, siteId: string, deviceTypeId: string, name: string })` per design.
- [x] 9.5 Implement `dismiss(input: { incomingId: string })`.
- [x] 9.6 Implement `pin(input: { incomingId: string })`.
- [x] 9.7 Implement `sweep(input: { olderThanDays?: number })` (default 30). Admin-only.
- [x] 9.8 Implement `listLinkCandidates(input: { rootBrokerId: string, siteId?: string, deviceTypeId?: string })` per design Decision 9.
- [x] 9.9 Register `incomingDevice` router in `packages/api/src/root.ts`.
- [x] 9.10 Add tests `packages/api/src/routers/__tests__/incomingDevice.test.ts` covering each procedure + each guard rejection path.

## 10. Web: shared-types consumers update

- [x] 10.1 Update `apps/web/components/devices/live-broker-log.tsx` to consume `SseBrokerMessage` (poolId field) instead of siteId. Update source-label rendering to show pool root broker name (fetched via tRPC `broker.get(poolId)`, cached).
- [x] 10.2 Update `apps/web/components/devices/device-tree.tsx`: stop synthesizing DISCOVERED rows from live SSE. Instead read from `trpc.incomingDevice.list` for unregistered hwid display, separately from registered Devices.
- [x] 10.3 Update `apps/web/hooks/use-site-inbound.ts` if it parses envelope fields directly — switch to poolId.
- [x] 10.4 Audit any other consumers of the SSE envelope via `grep -r "siteGroupInbound\|nodeId:.*payload" apps/web/`.

## 11. Web: IncomingDevices page

- [x] 11.1 Create `apps/web/app/(app)/orgs/[orgId]/projects/[projectId]/sites/[siteGroupId]/brokers/[brokerId]/incoming/page.tsx`.
- [x] 11.2 Page resolves brokerId → poolId via `trpc.broker.getPoolId` (new lightweight procedure) or inline `getPoolId` call. Queries `incomingDevice.list(poolId)`.
- [x] 11.3 Render table component `apps/web/components/brokers/incoming-devices-table.tsx`: columns hwid, status badge, firstSeenAt, lastSeenAt, lastTopic, payload preview (collapsible JSON), actions.
- [x] 11.4 Status filter toggle: default "NEW only"; toggle to "Show all". Korean labels per Decision 13.
- [x] 11.5 Empty state per Decision 13.
- [x] 11.6 Live SSE subscription: open `/sites/:brokerId/stream`, listen for `incoming-device-upserted` sidecar events, call `trpc.incomingDevice.list.invalidate()`.
- [x] 11.7 "Clean up old" admin button → calls `trpc.incomingDevice.sweep({ olderThanDays: 30 })` with confirm dialog.

## 12. Web: Link / Register / Dismiss / Pin actions

- [x] 12.1 Action dropdown per row in IncomingDevices table.
- [x] 12.2 "기존 디바이스에 연결" → opens `LinkToExistingDeviceModal` (`apps/web/components/brokers/link-to-existing-device-modal.tsx`):
  - Site filter (dropdown of pool's leaf sites)
  - DeviceType filter
  - Searchable table of `listLinkCandidates` results
  - Confirm button → calls `trpc.incomingDevice.link`, closes modal, invalidates list.
- [x] 12.3 "새 디바이스로 등록" → opens existing Device-create form prefilled with `realUuid = incoming.hwid`. Site picker scoped to pool descendants. On submit calls `trpc.incomingDevice.register`.
- [x] 12.4 "무시" → confirm dialog → `trpc.incomingDevice.dismiss`.
- [x] 12.5 "고정" → toggle (pin/unpin) → `trpc.incomingDevice.pin` or revert to NEW.
- [x] 12.6 Tests `apps/web/components/brokers/__tests__/incoming-devices-table.test.tsx`.

## 13. Web: sidebar broker-list badge

- [x] 13.1 Update `apps/web/components/brokers/brokers-client.tsx`: per broker row, fetch `trpc.incomingDevice.list({ rootBrokerId: poolId, status: ['NEW'] })` count (use `useQuery` with `select` returning only length, or add a `count` procedure).
- [x] 13.2 Render a small badge `들어오는: N` next to the broker name when N > 0. Click navigates to the Incoming page for that broker.

## 14. broker.fork: surface `requiresApply`

- [x] 14.1 Update `packages/api/src/routers/broker.ts` `fork` procedure return type to include `requiresApply: true`.
- [x] 14.2 Update brokers-client.tsx fork flow: on success, show toast `'브로커가 분리되었습니다. 새 인증서 발급을 위해 Apply를 실행하세요.'` with link to apply page (if exists; else just toast).

## 15. Documentation

- [x] 15.1 Add `apps/mqtt-bridge/README.md` section describing the pool model and the IncomingDevice catalog. Link to design.md.
- [x] 15.2 Add an architecture note `docs/broker-pool-model.md` (or extend an existing arch doc) with the mermaid diagrams from design.md.

## 16. Verification

- [x] 16.1 Run `pnpm typecheck` — must pass 13/13.
- [x] 16.2 Run `pnpm test --filter @controlai-web/api` — all pass.
- [x] 16.3 Run `pnpm test --filter @controlai-web/mqtt-bridge` — all pass including new pool-keying + incoming-upsert tests.
- [x] 16.4 Run web component tests for new IncomingDevices UI.
- [x] 16.5 Run `openspec validate add-broker-pool-shared-connection --strict` — must pass.
- [ ] 16.6 Manual smoke: create 2 sites under system-default broker, confirm both can receive physical device messages simultaneously (the bug-fix outcome). Confirm IncomingDevices page lists every observed hwid.
- [ ] 16.7 Manual smoke: link an incoming hwid to an unregistered Device in site A; confirm Device.realUuid populated, IncomingDevice.status = LINKED, hwid disappears from "NEW" filter.
- [ ] 16.8 Manual smoke: fork a leaf broker; confirm it opens its own MQTT connection (check bridge logs for second `[mqtt:pool=<newPoolId>]` line); confirm toast prompts Apply.

## 17. Spec sync + archive

- [ ] 17.1 Run `openspec archive add-broker-pool-shared-connection --yes`.
- [ ] 17.2 Confirm `openspec validate --specs --strict` passes for all specs including new `incoming-device-catalog`.

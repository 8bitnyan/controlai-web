## 1. Provisioning kernel package

- [x] 1.1 Scaffold `packages/provisioning-kernel` (`@controlai-web/provisioning-kernel`): package.json
      (tsup build, vitest), tsconfig extending `tsconfig.base.json`, vitest.config.ts, src/index.ts
- [x] 1.2 Define `ProvisioningModule` interface + lifecycle types (`ProvisionResult`, `ProvisionRef`,
      `StatusResult`, `HealthResult`) in `src/module.ts`
- [x] 1.3 Define capability-neutral `ProjectContext` + `SecretResolver` in `src/context.ts`
- [x] 1.4 Implement module id convention + `parseModuleId` + regex validation in `src/schema.ts`
- [x] 1.5 Implement registry (`register`/`get`/`list`/duplicate + unknown-id errors + test reset) in
      `src/registry.ts`
- [x] 1.6 Re-export public API from `src/index.ts`
- [x] 1.7 Unit tests: registry register/get/list/duplicate/unknown, id parsing valid/invalid,
      context shape neutrality

## 2. Broker-provisioning package (modules)

- [x] 2.1 Scaffold `packages/broker-provisioning` (`@controlai-web/broker-provisioning`) mirroring
      kernel conventions; depend on `@controlai-web/provisioning-kernel`, `@controlai-web/db`,
      AWS SDK clients
- [x] 2.2 `modules/mqtt-mosquitto/index.ts` — register with config schema; `provision` throws
      NotImplemented (stub); other lifecycle methods throw NotImplemented
- [x] 2.3 `modules/kafka/index.ts` — register with config schema; stub like 2.2
- [x] 2.4 `modules/index.ts` aggregator (side-effect registration) + package `src/index.ts`
- [x] 2.5 Unit tests: stubs are discoverable, `configSchema` validates, `provision` throws and
      creates no resources

## 3. EMQX module (full implementation)

- [x] 3.1 Define EMQX config Zod schema (listeners, TLS toggle, auth, sizing, resourceHints mapping)
- [x] 3.2 Extract a reusable ECS orchestration helper from `Ec2ContainerProvisioner`
      (task def + service + secret + capacity provider) WITHOUT changing existing daemon-path
      signatures; add tests proving the daemon path is unchanged
- [x] 3.3 Implement `provision`: register EMQX task def (`emqx/emqx:5.10`, singleton, 1883/8883,
      `/status` health), create service, store TLS cert/key/CA in Secrets Manager (KMS), inject via
      `file://`, register NLB target group, persist `ProvisionedBroker`
- [x] 3.4 Implement `start`/`stop` (desiredCount 1/0, preserve record)
- [x] 3.5 Implement `status` + `healthCheck` (ECS describe + EMQX `/status`)
- [x] 3.6 Implement `update` (config change → task def revision / re-deploy)
- [x] 3.7 Implement `deprovision` (delete service, NLB target group, secret; terminal status)
- [x] 3.8 Implement EMQX REST (`/api/v5`) auth/ACL management (create project user + ACL,
      `no_match=deny`)
- [x] 3.9 Unit tests with mocked AWS SDK + EMQX REST (provision/start/stop/status/deprovision/auth)

## 4. Data model

- [x] 4.1 Add `ProvisionedBroker` model + `ProvisionStatus` enum to
      `packages/db/prisma/schema.prisma` (fields per design §Decision 6)
- [x] 4.2 Create Prisma migration; `prisma generate`
- [x] 4.3 Verify it is additive (no change to `Broker`/`Site`)

## 5. API surface (tRPC)

- [x] 5.1 Add `provisioning` router in `packages/api/src/routers/provisioning.ts`:
      `modules.list`, `broker.provision/start/stop/status/healthCheck/update/deprovision/list`
- [x] 5.2 Keep core logic in transport-agnostic library functions
      (`provisionBroker(moduleId, ctx, config)` etc.) so a future node layer can reuse them
- [x] 5.3 Mount router in `packages/api/src/root.ts`
- [x] 5.4 Org/permission guards + audit writes consistent with existing routers
- [x] 5.5 Router unit tests (mocked modules)

## 6. Infrastructure (CDK)

- [x] 6.1 Add NetworkLoadBalancer + TCP listeners 1883/8883 in
      `packages/infra/lib/ingress-stack.ts`; per-broker target-group registration path
- [x] 6.2 Add daemon SG inbound rules from the NLB (1883/8883)
- [x] 6.3 Export new SSM params (`MQTT_NLB_ARN`, `MQTT_NLB_DNS`, listener ARNs) in
      `packages/infra/bin/cdk.ts`
- [x] 6.4 Document new env-var/SSM contract; note NLB cost
- [x] 6.5 `cdk synth` passes; ALB/Caddy stacks unchanged

## 7. Verification

- [x] 7.1 `pnpm typecheck` clean across new + touched packages
- [x] 7.2 `pnpm lint` clean
- [x] 7.3 `pnpm test` green (kernel + broker-provisioning + api router tests)
- [x] 7.4 `openspec validate add-broker-provisioning-library --strict` passes
- [x] 7.5 Confirm existing daemon/apply tests still pass (parallel-layer regression check)

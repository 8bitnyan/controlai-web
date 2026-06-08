---
plan_status: approved
last_updated: 2026-06-08T08:38:24.594Z
---
# Plan: Modular Provisioning Architecture (n8n-style capability packages)

**Status:** DRAFT — awaiting approval
**Author:** mad-agent
**Date:** 2026-06-08
**OpenSpec change-id (proposed):** `add-broker-provisioning-library`

---

## 1. The Big Picture (사용자 의도)

> "지금부터 모든 기능들을 별개의 패키지로 만들고자 한다. 서버 다음으로는 디바이스,
> 장기 저장소(S3/Neon/Supabase) 연결 API, ingest provision 등도 API로 빼서, 프로젝트를
> 모듈러하게 제작·확장 가능하게 한다. 지금 프로젝트를 버리더라도 이 구조로 점차 개편한다."

핵심은 **broker 프로비저닝 단일 기능이 아니라, 모든 capability를 "API를 가진 독립 라이브러리
패키지"로 빼는 아키텍처 패턴 그 자체를 세우는 것**이다. n8n이 노드 커널 + 플러그인 노드들로
구성되듯, 우리는 **provisioning 커널 + capability 모듈들**로 구성한다.

```mermaid
flowchart TD
    K["@controlai-web/provisioning-kernel<br/>(공유 계약: registry, module 인터페이스,<br/>lifecycle, projectContext, Zod config)"]
    B["@controlai-web/broker-provisioning<br/>modules: mqtt/emqx ✅, mqtt/mosquitto (stub), kafka (stub)"]
    D["@controlai-web/device-provisioning<br/>(미래)"]
    S["@controlai-web/storage-provisioning<br/>modules: storage/s3, storage/neon, storage/supabase (미래)"]
    I["@controlai-web/ingest-provisioning<br/>(미래)"]
    K --> B
    K -.future.-> D
    K -.future.-> S
    K -.future.-> I
    B --> TRPC[tRPC router: provisioning.*<br/>내부 호출 표면]
    TRPC -.future.-> NODE[n8n-style 노드가<br/>이 API를 호출]
```

**이번 change의 범위:** 커널 + broker-provisioning(첫 구현체). 나머지(device/storage/ingest)는
**별도 change**로 같은 패턴을 따라 추가한다. 이번 change가 그 "패턴의 레퍼런스"가 된다.

---

## 2. 확정된 결정 (사용자 답변 기반)

| # | 결정 | 값 |
|---|---|---|
| D1 | MQTT(raw TCP) 노출 | **NLB(L4) 추가 + tenant별 target group** (ingress-stack 확장) |
| D2 | MVP 구현 범위 | **`mqtt/emqx` 하나만 완전 구현**, mosquitto/kafka는 모듈 인터페이스+stub |
| D3 | 기존 daemon/apply와의 관계 | **병행 새 레이어** (기존 건드리지 않음, 리스크 최소) |
| D4 | 상태 저장 | **새 Prisma 모델 `ProvisionedBroker`** |
| D5 | 인증/TLS | **기존 KMS + Secrets Manager 재사용** |
| D6 | 라이프사이클 | **provision / start / stop / status / healthCheck / deprovision / update** |
| D7 | change-id | `add-broker-provisioning-library` |
| D8 | (신규) 아키텍처 목표 | **커널+모듈 패턴**을 세워 향후 모든 capability를 모듈러 패키지로 |

---

## 3. 공유 커널 계약 (`provisioning-kernel`)

모든 capability 모듈이 따르는 공통 인터페이스. n8n의 `INodeType` + 레지스트리에 대응.

```mermaid
classDiagram
    class ProvisioningModule {
        +id: string  // "mqtt/emqx", "storage/s3"
        +category: string  // "mqtt", "storage", "ingest", "device"
        +displayName: string
        +configSchema: ZodTypeAny
        +provision(ctx, config) ProvisionResult
        +start(ctx, ref) void
        +stop(ctx, ref) void
        +status(ctx, ref) StatusResult
        +healthCheck(ctx, ref) HealthResult
        +update(ctx, ref, config) ProvisionResult
        +deprovision(ctx, ref) void
    }
    class ProjectContext {
        +orgId: string
        +projectId: string
        +env: "prod"|"staging"|"dev"
        +subdomain: string
        +resourceHints?: Record  // throughput/retention 등 자유 확장
        +secrets: SecretResolver  // KMS/SM 주입
    }
    class ModuleRegistry {
        +register(module) void
        +get(id) ProvisioningModule
        +list(category?) ProvisioningModule[]
    }
    ModuleRegistry --> ProvisioningModule
    ProvisioningModule --> ProjectContext
```

설계 포인트:
- **id 규칙:** `"<category>/<implementation>"` (예: `mqtt/emqx`). 사용자의 `/mqtt/emqx` 경로 아이디어와 1:1 매핑.
- **`ProjectContext`는 capability-중립적**으로 설계 — broker 전용 필드를 넣지 않는다. 그래야
  device/storage/ingest 모듈도 동일 컨텍스트를 받는다. broker 고유 설정은 `config`(Zod)로 분리.
- **기존 `registerBrokerDriver` 레지스트리 패턴을 일반화**한 것. runtime-drivers의 transport
  계약(connect/subscribe/publish)과는 **별개 관심사**(프로비저닝 vs 데이터 전송)로 분리.
- `ref`(ProvisionRef)는 `ProvisionedBroker.id` 같은 영속 핸들.

---

## 4. broker-provisioning 모듈

```mermaid
flowchart LR
    subgraph "@controlai-web/broker-provisioning"
    EMQX["mqtt/emqx ✅ 완전구현"]
    MOSQ["mqtt/mosquitto (stub)"]
    KAFKA["kafka (stub)"]
    end
    EMQX -->|provision| ECS[Ec2ContainerProvisioner 재사용<br/>ECS task/service/secret]
    EMQX -->|TCP 노출| NLB[NLB target group<br/>1883/8883]
    EMQX -->|동적 유저/ACL| REST[EMQX REST /api/v5]
    EMQX -->|상태기록| DB[(ProvisionedBroker)]
    EMQX -->|cert| SM[Secrets Manager + KMS]
```

**mqtt/emqx 완전구현 내용:**
- ECS task def: `emqx/emqx:5.10`, singleton(클러스터 비활성), 1883/8883 리스너, `/status` 헬스체크.
- TLS: Secrets Manager에 cert/key/CA 저장 → 컨테이너에 주입(`file://`), `verify_peer` mTLS.
- 동적 인증/ACL: EMQX REST API(`/api/v5`)로 프로젝트별 유저/ACL 생성. AuthZ는 `no_match=deny`.
- 네트워크: NLB에 broker별 target group 등록(D1).
- 라이프사이클 전체(D6) 구현.
- mosquitto/kafka: 모듈 등록 + configSchema만 두고 `provision()`은 `NotImplemented` throw(stub).

**기존 자산 재사용:** `Ec2ContainerProvisioner`(instance-provisioner.ts)의 ECS/Secrets/CloudMap
오케스트레이션 로직을 커널/모듈에서 호출 가능하도록 일반화하거나 래핑한다(기존 daemon 경로는 무손상).

---

## 5. 데이터 모델 (신규 `ProvisionedBroker`)

```
ProvisionedBroker {
  id            String  @id @default(cuid())
  orgId         String
  projectId     String
  moduleId      String   // "mqtt/emqx"
  env           String   // prod|staging|dev
  status        ProvisionStatus  // PENDING|PROVISIONING|RUNNING|STOPPED|FAILED|DELETING
  config        Json     // 모듈 Zod config 원본
  // 런타임 핸들
  ecsServiceName     String?
  ecsTaskArn         String?
  endpointHost       String?   // NLB DNS / subdomain
  mqttPort           Int?      // 1883
  mqttsPort          Int?      // 8883
  nlbTargetGroupArn  String?
  secretArn          String?   // Secrets Manager (cert/token)
  // 진행/관측
  provisionProgress  Json?
  lastSeenAt         DateTime?
  createdAt / updatedAt
}
```

기존 `Broker`(Site) 모델과는 **분리** — 병행 레이어(D3) 원칙. 추후 둘을 연결할지는 별도 결정.

---

## 6. API 표면 (tRPC `provisioning` 라우터, 내부 라이브러리)

```
provisioning.modules.list({ category? })        // 등록된 모듈 카탈로그 (n8n 노드 목록 격)
provisioning.broker.provision({ projectId, moduleId, config })
provisioning.broker.start / stop / status / healthCheck / update / deprovision({ id, ... })
provisioning.broker.list({ projectId })
```

- 라이브러리 코어는 transport-agnostic(순수 TS). tRPC는 얇은 어댑터.
- 미래의 n8n식 노드는 같은 코어 함수(`provisionBroker(moduleId, ctx, config)`)를 호출.

---

## 7. 인프라 변경 (CDK)

- `ingress-stack.ts`: **NetworkLoadBalancer 신설**, 1883/8883 TCP 리스너, broker별 target group 동적 등록 경로.
- daemon SG: 인바운드 1883/8883 from NLB 허용 규칙 추가.
- `bin/cdk.ts`: 신규 SSM 파라미터 export(`MQTT_NLB_ARN`, `MQTT_NLB_DNS` 등).
- 기존 ALB/Caddy(L7)는 무손상.

---

## 8. 패키지 구조 (모노레포 컨벤션 준수)

```
packages/
  provisioning-kernel/      # @controlai-web/provisioning-kernel (신규)
    src/{index,registry,module,context,schema}.ts
  broker-provisioning/      # @controlai-web/broker-provisioning (신규)
    src/index.ts
    modules/{mqtt-emqx,mqtt-mosquitto,kafka}/index.ts
```
- `package.json`: `@controlai-web/*`, `main: ./src/index.ts`, tsup 빌드, vitest.
- `tsconfig.json`: extends `../../tsconfig.base.json`.
- api 패키지가 두 패키지를 workspace dep로 참조 → `provisioning` 라우터 추가.

---

## 9. Non-Goals (이번 change에서 제외)

- device / storage / ingest 모듈 (별도 change, 같은 커널 사용).
- mosquitto/kafka 실제 프로비저닝 (stub만).
- 기존 daemon/apply 흐름 변경·대체.
- 기존 `Broker`(Site) ↔ `ProvisionedBroker` 연결/마이그레이션.
- 프론트엔드 UI (별도 change).

---

## 10. 리스크 / 트레이드오프

| 리스크 | 완화 |
|---|---|
| NLB 추가로 인프라 복잡도/비용 증가 | broker별 target group만, ALB는 무손상; 비용은 design.md에 명시 |
| 커널 과설계(아직 모듈 1개뿐인데 일반화) | 계약을 최소화하되 capability-중립 컨텍스트만 보장 → 후속 모듈에서 확장 |
| Ec2ContainerProvisioner 일반화 시 기존 daemon 경로 회귀 | 기존 함수 시그니처 무손상, 새 경로는 래퍼로 추가 |
| EMQX REST 인증/시크릿 관리 | 기존 KMS+SM 패턴 재사용(D5) |

---

## 11. 다음 단계 (승인 시)

1. OpenSpec change `add-broker-provisioning-library` 스캐폴딩
   - `proposal.md`, `design.md`(이 plan을 정식화), `tasks.md`
   - spec deltas: capability `broker-provisioning` (+ 커널 계약을 별도 capability `provisioning-kernel`로 분리할지 design에서 확정)
2. `openspec validate --strict` 통과
3. (별도 세션) 구현 — convergence/apply

---

## 12. 미결 질문 (승인 시 함께 답하면 좋음)

- Q1. 커널을 별도 패키지(`provisioning-kernel`)로 뺄지, 아니면 broker-provisioning 안에 두고 나중에 추출할지?
  (추천: **지금부터 별도 패키지** — 모듈러 의도에 부합)
- Q2. `ProjectContext`에 `resourceHints`(throughput/retention 등 자유 bag)를 두는 안 OK?
- Q3. 이번 change에 인프라(NLB) CDK 변경까지 포함할지, 아니면 인프라는 후속 change로 분리할지?
  (추천: **설계는 포함하되, CDK 코드 변경은 이번 change 태스크에 포함**)
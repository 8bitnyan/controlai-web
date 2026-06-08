# Broker Provisioning Panel

## Overview

A `shadcn/ui` Dialog opened from the broker canvas node's inline "Provision" or "Manage"
button. Provides the full provisioning lifecycle for a real EMQX broker directly from the
canvas, using the `provisioning.*` tRPC layer — **no apply/daemon calls are made**.

Consistent with `DESIGN.md` (data-dense control plane, compact spacing, mono for IDs,
shadcn components, border-tint depth) and `broker-creation-modal.md` (Dialog + footer
pattern).

---

## States & Anatomy

### State 1 — No bound broker (provision form)

```
┌──────────────────────────────────────────────┐
│  [Server icon] 브로커 프로비저닝                  │
│  캔버스 노드에 실제 MQTT 브로커를 프로비저닝...      │
├──────────────────────────────────────────────┤
│  모듈          [mqtt/emqx — EMQX 5.x ▼]      │
│                                              │
│  환경 (Env)    [prod ▼]  서브도메인 [slug...]  │
│  ─────────────────────────────────────────── │
│  모듈 설정 — mqtt/emqx                        │
│  Image tag [5.10]   Throughput [LOW ▼]       │
│  CPU [512]          Memory [1024]            │
│  ┌── TLS / mTLS ─────────── [toggle ON] ──┐ │
│  │  ↳ Server cert (PEM) [textarea]         │ │
│  │    Server key  (PEM) [textarea]         │ │
│  │    CA cert     (PEM) [textarea optional]│ │
│  └──────────────────────────────────────────┘ │
│                                              │
│  [오류 메시지 (조건부)]                         │
├──────────────────────────────────────────────┤
│  [닫기]                    [⚡ 프로비저닝 시작]  │
└──────────────────────────────────────────────┘
```

### State 2 — Broker bound (lifecycle controls)

```
┌──────────────────────────────────────────────┐
│  [Server icon] 브로커 프로비저닝                  │
├──────────────────────────────────────────────┤
│  ┌──────────────────────────────────────────┐│
│  │  mqtt/emqx  [● Running badge]  prod      ││
│  │  abc123def456…                           ││
│  └──────────────────────────────────────────┘│
│                                              │
│  [Provisioning progress bar + log — cond.]  │
│                                              │
│  ┌─ Endpoint ─────────────────────────────┐ │
│  │  Host  mqtt.example.com               │ │
│  │  MQTT  1883   MQTTS  8883             │ │
│  └──────────────────────────────────────── ┘ │
│  ─────────────────────────────────────────── │
│  Lifecycle controls                          │
│  [▶ Start]  [■ Stop]              [🗑 Deprovision]│
├──────────────────────────────────────────────┤
│  [닫기]                                       │
└──────────────────────────────────────────────┘
```

### Deprovision confirmation (AlertDialog)

```
┌──────────────────────────────────────────────┐
│  브로커를 제거하시겠습니까?                        │
│  이 작업은 되돌릴 수 없습니다. 모든 AWS 리소스…     │
├──────────────────────────────────────────────┤
│  [취소]                           [제거]       │
└──────────────────────────────────────────────┘
```

---

## Status Badges

| Status        | Badge style             | Dot color   | Pulse |
|---------------|-------------------------|-------------|-------|
| PROVISIONING  | secondary               | yellow-500  | ✓     |
| RUNNING       | default (green-600)     | green-500   | —     |
| STOPPED       | outline (muted)         | gray-400    | —     |
| UPDATING      | secondary               | blue-500    | ✓     |
| DEPROVISIONING| secondary               | orange-500  | ✓     |
| DELETED       | destructive             | red-500     | —     |
| FAILED        | destructive             | red-600     | —     |

---

## Broker Node Inline Footer

The broker node canvas card grows a compact footer section (below the telemetry row):

```
─────────────────────────────────────────────
● Running                            [Manage]   ← provisioning layer
```

Or when unprovisioned:

```
─────────────────────────────────────────────
Not provisioned                   [Provision]
```

The legacy daemon "Legacy Provisioned" badge continues to appear only when the new layer
has no bound broker (parallel coexistence).

---

## Interaction Model

- **Provision button** (inline node): opens Dialog in form mode.
- **Manage button** (inline node): opens Dialog in status/lifecycle mode.
- **Start / Stop**: instant optimistic feedback → refetch broker list.
- **Deprovision**: opens AlertDialog for confirmation first.
- **Status polling**: 4 s interval while PROVISIONING / UPDATING / DEPROVISIONING.
- **No apply/daemon**: no `provision.apply`, `synthesizePlan`, or daemon calls are made.

---

## Module-Driven Form

The module catalog comes from `provisioning.modules.list` (filtered to `category === 'mqtt'`).
For the `mqtt/emqx` module, a fully typed form is rendered (imageTag, tlsEnabled, certs, cpu,
memory, throughputTier). For any other module, a generic schema-driven renderer iterates over
the schema's `shape` keys.

Unknown future modules (e.g. mqtt/mosquitto when fully implemented) are handled by the
generic fallback without node code changes — satisfying the "n8n payoff" goal.

---

## Reference

- DESIGN.md — data-dense control plane conventions
- broker-creation-modal.md — Dialog anatomy pattern
- multi-site-canvas.md — node footer badge pattern
- Spec: `add-canvas-broker-provisioning / broker-provisioning / spec.md`

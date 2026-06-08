# Broker Provisioning on ECS: Mosquitto, Kafka (KRaft), and Redpanda

**Date**: 2026-06-08
**Context**: Feeds an OpenSpec design for a broker-provisioning library with protocol modules (mqtt/emqx, mqtt/mosquitto, kafka) on an existing controlai ECS EC2 cluster.

---

## Table of Contents

1. [Eclipse Mosquitto](#1-eclipse-mosquitto)
2. [Kafka KRaft Mode (Single-Node Container)](#2-kafka-kraft-mode-single-node-container)
3. [Redpanda (Kafka-Compatible Alternative)](#3-redpanda-kafka-compatible-alternative)
4. [TCP Exposure on ECS (NLB Strategy)](#4-tcp-exposure-on-ecs-nlb-strategy)
5. [The advertised.listeners Problem on ECS Dynamic Ports](#5-the-advertisedlisteners-problem-on-ecs-dynamic-ports)
6. [Comparison Table: Provisioning Friction](#6-comparison-table-provisioning-friction)
7. [EMQX as Mosquitto Alternative (Bonus)](#7-emqx-as-mosquitto-alternative-bonus)
8. [Key Takeaways for the Architecture Spec](#8-key-takeaways-for-the-architecture-spec)

---

## 1. Eclipse Mosquitto

### 1.1 Official Docker Image

- **Image**: `eclipse-mosquitto` on Docker Hub ([source](https://hub.docker.com/_/eclipse-mosquitto))
- **Internal directories**:
  - `/mosquitto/config` — config files (`mosquitto.conf`, password files, TLS certs)
  - `/mosquitto/data` — persistent message store
  - `/mosquitto/log` — broker logs
- **Default config**: binds only to loopback; **requires custom config** to accept external connections ([source](https://github.com/eclipse-mosquitto/mosquitto/blob/master/docker/generic/README.md)).

### 1.2 mosquitto.conf Structure

| Section | Key Directives | Description |
|---------|---------------|-------------|
| **Listeners** | `listener <port> [bind_address]` | Define ports (1883 plain, 8883 TLS, 9001 WS) |
| **TLS** | `cafile`, `certfile`, `keyfile`, `tls_version`, `require_certificate` | PEM-encoded cert chain |
| **Authentication** | `password_file`, `allow_anonymous`, `per_listener_settings` | Password file or plugin-based |
| **ACL** | `acl_file` | Topic-level access control |
| **Plugins** | `plugin <path>`, `plugin_opt_*` | Dynamic Security plugin, HTTP auth plugins |

Minimal config for external access ([source](https://mosquitto.org/man/mosquitto-conf-5.html)):

```ini
listener 1883 0.0.0.0
allow_anonymous false
password_file /mosquitto/config/passwd
```

TLS listener:

```ini
listener 8883 0.0.0.0
cafile /mosquitto/config/certs/ca.crt
certfile /mosquitto/config/certs/server.crt
keyfile /mosquitto/config/certs/server.key
tls_version tlsv1.2
require_certificate false
```

### 1.3 Auth & ACL Configuration

**Password file** (generated via `mosquitto_passwd`):
```
username:$6$salt$hash...
```

**ACL file** ([source](https://mosquitto.org/man/mosquitto-conf-5.html)):
```ini
user alice
topic readwrite /tenants/alice/#

user bob
topic readwrite /tenants/bob/#
```

**Dynamic Security Plugin** (Mosquitto 2.0+, recommended over deprecated `password_file`/`acl_file`):  
Configured via `plugin /usr/lib/mosquitto_password_file.so` and `plugin /usr/lib/mosquitto_acl_file.so` — allows runtime administration via the `$CONTROL/dynamic-security/v1` MQTT topic API ([source](https://mosquitto.org/documentation/dynamic-security/)).

**⚠️ Known issue (v2.1.0)**: The plugin .so files may have broken RPATH for `libmosquitto_common.so.1`; fall back to deprecated `password_file`/`acl_file` or pin a version where this is fixed ([source](https://github.com/eclipse-mosquitto/mosquitto/issues/3460)).

### 1.4 TLS Certificate Injection

Certificates are mounted as files into `/mosquitto/config/certs/`. No ENV-based injection exists — certs must be present on disk before the broker starts.

### 1.5 Config Injection in ECS (No Shell)

Mosquitto's entrypoint is the `mosquitto` binary directly — **no shell init script** that reads ENV vars. Therefore:

| Method | How | Compatible with ECS? |
|--------|-----|---------------------|
| **Bind mount host path** | `sourcePath` in ECS task volume → mount to `/mosquitto/config` | ✅ Yes (EC2 launch type only) |
| **EFS volume** | EFS filesystem mounted at `/mosquitto/config` | ✅ Yes (multi-instance compatible) |
| **Custom entrypoint** | Override entrypoint to a script that generates config from ENV, then exec mosquitto | ✅ Yes, but adds complexity |
| **Config-only sidecar** | Init container generates config, shared volume | ⚠️ ECS doesn't support init containers natively |

**Recommendation for ECS EC2**: Use EFS for `/mosquitto/config`, `/mosquitto/data`, `/mosquitto/log`. Generate the full `mosquitto.conf` + `passwd` + ACL files programmatically in the provisioning service and write them to the tenant's EFS prefix before starting the task.

### 1.6 Single-Node Sizing

| Metric | Value | Notes |
|--------|-------|-------|
| **CPU** | 0.25–2 vCPU | Scales with connection count |
| **Memory** | 128–1024 MB | Each connection ~few KB |
| **Max connections** | ~200K per process | Hard limit depends on `max_connections` config |
| **Storage (data)** | Small unless persistence enabled | MQTT messages are ephemeral by design |

### 1.7 Runtime Management — No REST API

**Critical limitation**: Mosquitto has **no HTTP REST API**. Runtime management options:

| Operation | Mechanism | Dynamic? |
|-----------|-----------|----------|
| Add/remove users | Modify `password_file` + SIGHUP | Manual (file edit + signal) |
| Add/remove ACLs | Modify `acl_file` + SIGHUP | Manual |
| Dynamic Security plugin | MQTT `$CONTROL/dynamic-security/v1` | ✅ Yes (via MQTT) |
| External auth plugin | HTTP backend (mosquitto-go-auth) | ✅ Yes (per-connection) |
| Broker stats | `$SYS` topics | Read-only via MQTT |

**Implication for provisioning library**: If you need to add users at runtime without restarting, you **must** use:
- The **Dynamic Security plugin** (MQTT-based control API), or
- An **HTTP auth plugin** (e.g. `mosquitto-go-auth`) that delegates to an external control-plane service, or
- **File + SIGHUP** (simplest, but requires shell access or a sidecar).

---

## 2. Kafka KRaft Mode (Single-Node Container)

### 2.1 Image Options

| Image | Registry | Notes |
|-------|----------|-------|
| `apache/kafka` | Docker Hub (official) | JVM-based; env vars use `KAFKA_` prefix, dots→underscores |
| `apache/kafka-native` | Docker Hub (official) | GraalVM native binary; same env vars, faster startup, lower memory |
| `bitnami/kafka` | Docker Hub (Bitnami) | Env vars use `KAFKA_CFG_` prefix; opinionated defaults |
| `confluentinc/cp-kafka` | Docker Hub (Confluent) | Heavy; requires ZK or KRaft; commercial features |

**Recommendation**: `apache/kafka` (official, no middleman) or `apache/kafka-native` for smaller footprint.

### 2.2 Required Env Vars for KRaft Single-Node (Combined Mode)

**`apache/kafka`** ([source](https://hub.docker.com/r/apache/kafka)):

```bash
KAFKA_NODE_ID=1
KAFKA_PROCESS_ROLES=broker,controller
KAFKA_LISTENERS=PLAINTEXT://:9092,CONTROLLER://:9093
KAFKA_ADVERTISED_LISTENERS=PLAINTEXT://localhost:9092
KAFKA_CONTROLLER_LISTENER_NAMES=CONTROLLER
KAFKA_LISTENER_SECURITY_PROTOCOL_MAP=CONTROLLER:PLAINTEXT,PLAINTEXT:PLAINTEXT
KAFKA_CONTROLLER_QUORUM_VOTERS=1@localhost:9093
KAFKA_OFFSETS_TOPIC_REPLICATION_FACTOR=1
KAFKA_TRANSACTION_STATE_LOG_REPLICATION_FACTOR=1
KAFKA_TRANSACTION_STATE_LOG_MIN_ISR=1
KAFKA_GROUP_INITIAL_REBALANCE_DELAY_MS=0
```

**`bitnami/kafka`** ([source](https://github.com/bitnami/containers/blob/main/bitnami/kafka/README.md)):

```bash
KAFKA_CFG_NODE_ID=0
KAFKA_CFG_PROCESS_ROLES=controller,broker
KAFKA_CFG_LISTENERS=PLAINTEXT://:9092,CONTROLLER://:9093
KAFKA_CFG_ADVERTISED_LISTENERS=PLAINTEXT://:9092
KAFKA_CFG_LISTENER_SECURITY_PROTOCOL_MAP=CONTROLLER:PLAINTEXT,PLAINTEXT:PLAINTEXT
KAFKA_CFG_CONTROLLER_LISTENER_NAMES=CONTROLLER
KAFKA_CFG_CONTROLLER_QUORUM_VOTERS=0@localhost:9093
KAFKA_CFG_INTER_BROKER_LISTENER_NAME=PLAINTEXT
ALLOW_PLAINTEXT_LISTENER=yes   # only for old versions; removed in recent releases
```

### 2.3 SASL / TLS Auth Env Vars

**SASL/SCRAM** on `apache/kafka` or `bitnami/kafka` ([source](https://github.com/bitnami/containers/blob/main/bitnami/kafka/README.md)):

```bash
KAFKA_CFG_LISTENERS=SASL_SSL://:9092,CONTROLLER://:9093
KAFKA_CFG_ADVERTISED_LISTENERS=SASL_SSL://<nlb-dns>:9092
KAFKA_CLIENT_USERS=tenant_user
KAFKA_CLIENT_PASSWORDS=tenant_password
KAFKA_CLIENT_LISTENER_NAME=SASL_SSL
KAFKA_CFG_LISTENER_SECURITY_PROTOCOL_MAP=CONTROLLER:SASL_PLAINTEXT,SASL_SSL:SASL_SSL
KAFKA_CFG_SASL_ENABLED_MECHANISMS=SCRAM-SHA-256,SCRAM-SHA-512
KAFKA_CFG_SASL_MECHANISM_CONTROLLER_PROTOCOL=PLAIN
KAFKA_CONTROLLER_USER=controller_user
KAFKA_CONTROLLER_PASSWORD=controller_password
```

**TLS** on `apache/kafka` ([source](https://github.com/apache/kafka/blob/trunk/docker/examples/README.md)): mount secrets to `/etc/kafka/secrets/` and set:

```bash
KAFKA_SSL_KEYSTORE_FILENAME=kafka.keystore.jks
KAFKA_SSL_KEYSTORE_CREDENTIALS=keystore_creds
KAFKA_SSL_KEY_CREDENTIALS=key_creds
KAFKA_SSL_TRUSTSTORE_FILENAME=kafka.truststore.jks
KAFKA_SSL_TRUSTSTORE_CREDENTIALS=truststore_creds
```

### 2.4 Single-Node Sizing

| Metric | Value | Notes |
|--------|-------|-------|
| **CPU** | 1–4 vCPU | JVM overhead; native image reduces this |
| **Memory** | 2–8 GB | JVM heap + OS page cache |
| **Storage** | 10 GB+ | Dependent on retention policy |
| **Startup time** | 15–60s (JVM) / 3–10s (native) | |

### 2.5 Advertised Listeners Problem on ECS Dynamic Ports

**⚠️ THIS IS THE CENTRAL CHALLENGE.**

The Kafka protocol works in two phases:
1. Client connects to **bootstrap** address → gets metadata
2. Metadata returns **per-broker `advertised.listeners`** → client connects directly

On ECS EC2 with **dynamic host port mapping** (`hostPort: 0`):
- The host port assigned dynamically (e.g., `32768-61000`)
- If `advertised.listeners` is set to the container port (e.g., `9092`), the client will try to connect to that port on the **NLB**, but the NLB listener is on the **dynamic host port**, not `9092`
- The client receives `advertised.listeners=PLAINTEXT://<nlb-dns>:9092` but the NLB is actually listening on port `34567` for that task

**Mitigation strategies** ([source](https://strimzi.io/blog/2020/01/02/using-strimzi-with-amazon-nlb-loadbalancers/), [source](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/nlb.html)):

| Strategy | Description | Pros | Cons |
|----------|-------------|------|------|
| **Static host port** | Use `hostPort: 9092` (one tenant per EC2 instance) | Simple; `advertised.listeners` matches NLB port | Wastes capacity; no dynamic packing |
| **NLB per-broker with fixed ports** | NLB has listeners on known ports (9092, 9093, ...); map each to task's dynamic port; set `advertised.listeners` to NLB DNS + known port | Dynamic packing works | Complex NLB config; per-broker listeners |
| **NLB target group per task** | Each task registers with its own NLB target group on the dynamic port; `advertised.listeners` set to `PLAINTEXT://<task-private-ip>:9092` for VPC-internal clients | Clean if clients are also in VPC | Clients must be in VPC; NLB config is per-task |
| **Use Private IP directly** | Skip NLB for clients within same VPC; set `advertised.listeners=PLAINTEXT://<task-eni-ip>:9092` | Zero NLB cost; simplest | Only works within VPC |
| **AWS PrivateLink / VPC Endpoint** | Each broker behind a VPC endpoint | Security isolation | Costly; complex |

**Recommendation for single-tenant per-task**: Use **static host port** (e.g., `hostPort: 9092`, `hostPort: 9093` for controller). One broker per instance is acceptable for per-tenant isolation. Clients connect via NLB with `advertised.listeners` pointing to the NLB DNS.

**If dynamic ports are required**: Set `KAFKA_ADVERTISED_LISTENERS` to `PLAINTEXT://<nlb-dns>:<known_port>` and configure the NLB to listen on the known port, forwarding to the task's dynamic host port. This requires updating the NLB target group when the task restarts (since the host port changes).

### 2.6 KRaft Node ID Management

Each KRaft node needs a unique `KAFKA_CFG_NODE_ID`. For single-tenant single-broker:
- Use a deterministic ID based on tenant + region (e.g., hash)
- Combined mode (`KAFKA_CFG_PROCESS_ROLES=controller,broker`) is fine for single-node

For KRaft, `controller.quorum.voters` must be a static list of all controller nodes. In single-node mode, it's just the one node.

---

## 3. Redpanda (Kafka-Compatible Alternative)

### 3.1 Official Docker Image

- **Image**: `docker.redpanda.com/redpandadata/redpanda` ([source](https://hub.docker.com/r/redpandadata/redpanda))
- **Version scheme**: `v26.1.9` (semver; latest as of 2026-06)
- **No JVM, no ZooKeeper** — single binary written in C++ (Seastar framework)

### 3.2 Container Configuration

Redpanda is configured via **CLI flags** to the `redpanda start` command, not environment variables ([source](https://docs.redpanda.com/labs/docker-compose/single-broker/)):

```yaml
command:
  - redpanda
  - start
  - --kafka-addr internal://0.0.0.0:9092,external://0.0.0.0:19092
  - --advertise-kafka-addr internal://redpanda-0:9092,external://localhost:19092
  - --pandaproxy-addr internal://0.0.0.0:8082,external://0.0.0.0:18082
  - --advertise-pandaproxy-addr internal://redpanda-0:8082,external://localhost:18082
  - --schema-registry-addr internal://0.0.0.0:8081,external://0.0.0.0:18081
  - --rpc-addr redpanda-0:33145
  - --advertise-rpc-addr redpanda-0:33145
  - --mode dev-container
  - --smp 1
  - --default-log-level=info
```

Cluster properties can be set via `--set` flags:
```bash
--set redpanda.log_cleanup_policy=compact
--set redpanda.retention_bytes=64424509440
```

**Bootstrap users** via `RP_BOOTSTRAP_USER` env var:
```bash
RP_BOOTSTRAP_USER="superuser:secretpassword"
```

### 3.3 Admin API — Full REST Management

Redpanda has a **native HTTP Admin API** on port `9644` ([source](https://docs.redpanda.com/current/manage/use-admin-api/)):

| Endpoint | Method | Purpose |
|----------|--------|---------|
| `POST /v1/users` | POST | Create user (SASL/SCRAM) |
| `GET /v1/users` | GET | List users |
| `DELETE /v1/users/{user}` | DELETE | Delete user |
| `POST /v1/topics` | POST | Create topic |
| `DELETE /v1/topics/{topic}` | DELETE | Delete topic |
| `GET /v1/cluster_config` | GET | Get cluster config |
| `GET /v1/brokers` | GET | List brokers |
| `POST /v1/brokers/{id}/decommission` | PUT | Decommission broker |
| `GET /v1/partitions` | GET | List partitions |

Example — create a user:
```bash
curl -X POST http://localhost:9644/v1/users \
  -H "Content-Type: application/json" \
  -d '{"mechanism":"SCRAM-SHA-256","username":"tenant_user","password":"secret"}'
```

Example — create a topic:
```bash
curl -X POST http://localhost:9644/v1/topics \
  -H "Content-Type: application/json" \
  -d '{"topic":"tenant_events","partitions":3,"replication_factor":1}'
```

**This is a key advantage**: no broker restart required for user/topic CRUD.

### 3.4 Single-Node Sizing

| Metric | Value | Notes |
|--------|-------|-------|
| **CPU** | 1–2 vCPU | `--smp 1` for single-core mode |
| **Memory** | 512 MB – 4 GB | `--memory` flag; dev-container mode uses 512 MB |
| **Storage** | 10 GB+ | `/var/lib/redpanda/data` |
| **Startup time** | 2–5s | Native binary, no JVM |

### 3.5 Advertised Listeners with Redpanda

Same fundamental problem as Kafka, but Redpanda's `--advertise-kafka-addr` CLI flags use the same pattern. The same mitigations apply:

```bash
--advertise-kafka-addr internal://redpanda-0:9092,external://<nlb-dns>:19092
```

The `external` listener is what clients from outside the Docker network use. If the NLB is at a known port, this works cleanly.

### 3.6 Kafka API Compatibility

Redpanda supports the Kafka protocol natively:
- Topic management via standard Kafka `kafka-topics.sh` or `rpk topic`
- Produce/consume with standard Kafka clients
- Schema Registry compatibility
- SASL/SCRAM auth compatible with Kafka clients

---

## 4. TCP Exposure on ECS (NLB Strategy)

### 4.1 Architecture Overview

All four brokers (Mosquitto, EMQX, Kafka, Redpanda) work at **Layer 4 (TCP)**. The AWS-native way to expose TCP services from ECS is an **NLB (Network Load Balancer)**.

```
Internet/Gateway
      │
      ▼
   Route53 (optional per-tenant DNS)
      │
      ▼
   NLB (static IP, TCP listeners)
      │
      ▼
   ECS Service (EC2 launch type)
      │
      ├── hostPort: <dynamic>  ← mapped by ECS
      │
      ▼
   Container (broker process)
```

### 4.2 NLB Configuration Options

| Feature | Setting | Notes |
|---------|---------|-------|
| **Protocol** | TCP (or TLS for termination) | Kafka supports TLS passthrough |
| **Client affinity** | Disabled | Not needed for message brokers |
| **Idle timeout** | 350s default (60–6000s configurable) | Keepalives reset the timer |
| **Cross-zone LB** | Enabled | Distribute load across AZs |
| **Preserve client IP** | No for NLB (yes for ALB) | Source NAT: client IP is the NLB's |
| **Proxy Protocol v2** | Supported | Mosquitto/Kafka clients may need to support this |
| **Stickiness** | Not supported for TCP | |

### 4.3 Port Mapping Strategy

For **single-tenant per-task** setups:

| Broker | Container Port | ECS hostPort | NLB Listener |
|--------|---------------|--------------|--------------|
| Mosquitto | `1883` (MQTT) | `0` (dynamic) or fixed | TCP:1883 → target group |
| Mosquitto TLS | `8883` | `0` or fixed | TCP:8883 → target group |
| Kafka | `9092` (client) | `0` or fixed | TCP:9092 → target group |
| Kafka | `9093` (controller) | `0` or fixed | Not exposed externally |
| Redpanda | `9092` (Kafka API) | `0` or fixed | TCP:9092 → target group |
| Redpanda | `9644` (Admin API) | `0` or fixed | TCP:9644 → target group (internal only) |
| Redpanda | `8082` (HTTP Proxy) | `0` or fixed | TCP:8082 → target group (optional) |

**Key constraint**: ECS service with dynamic `hostPort: 0` auto-registers the task with the NLB target group using the assigned host port. If you need a **fixed NLB port per tenant** (e.g., tenant-A on NLB:10001, tenant-B on NLB:10002), you need:

1. **Per-tenant NLB target group** — each with a different listener port
2. **Static host port** or **update target group after task starts**

### 4.4 NLB per Tenant vs Shared NLB

| Approach | Complexity | Cost | Flexibility |
|----------|-----------|------|-------------|
| **Shared NLB + dynamic ports** | Low | Low | Advertised listeners break (see §5) |
| **Shared NLB + static host ports** | Medium | Low | One tenant per instance |
| **Per-tenant NLB** | High | High | Full isolation; each NLB has fixed ports |
| **Per-tenant NLB target group on shared NLB** | High | Medium | Best of both; possible with automation |

**Recommendation for provisioning library**: Use a **shared NLB** with one **target group per tenant**. Each target group has a unique listener port (e.g., starting at 30000 and incrementing). The ECS task uses `hostPort: 0` (dynamic), and the provisioning service updates the target group's port after the task starts.

---

## 5. The advertised.listeners Problem on ECS Dynamic Ports

### 5.1 The Problem

Kafka clients connect in two steps:
1. **Bootstrap**: client connects to the advertised bootstrap address → gets metadata
2. **Direct connect**: metadata contains per-broker `advertised.listeners` host:port → client connects there

When using ECS `awsvpc` network mode with dynamic host ports:
- The container listens on port `9092` (internal)
- ECS assigns a random host port (e.g., `34567`)
- The NLB forwards from its listener port to `34567`
- **But** the Kafka metadata still advertises `9092` to clients
- Clients try to connect to `9092` on the NLB → wrong port

This applies identically to:
- Apache Kafka: `KAFKA_ADVERTISED_LISTENERS` / `KAFKA_CFG_ADVERTISED_LISTENERS`
- Redpanda: `--advertise-kafka-addr`
- Mosquitto/EMQX: **not affected** (MQTT doesn't have a metadata reconnection dance)

### 5.2 Mitigation: NLB with Per-Task Known Ports

The cleanest mitigation is a **shared NLB with per-tenant dedicated listener ports**:

```
NLB (static DNS: broker-nlb.controlai.io)
  ├── Listener TCP:30001 → Target Group TG-A → Task-A (hostPort: dynamic)
  ├── Listener TCP:30002 → Target Group TG-B → Task-B (hostPort: dynamic)
  └── Listener TCP:30003 → Target Group TG-C → Task-C (hostPort: dynamic)
```

Then set:
```
KAFKA_ADVERTISED_LISTENERS=PLAINTEXT://broker-nlb.controlai.io:30001
```

The provisioning service:
1. Creates the task → gets back the dynamic host port
2. Registers the task with the assigned target group
3. Target group forwards from NLB port 30001 to the task's dynamic port
4. `advertised.listeners` is set to `broker-nlb.controlai.io:30001` — matches the NLB listener

This works because the NLB listener port is **known upfront** and stable for the tenant's lifetime.

### 5.3 Mitigation: awsvpc Mode with Private IP

If all clients are within the same VPC (or connected via VPC peering / Transit Gateway):

```bash
KAFKA_ADVERTISED_LISTENERS=PLAINTEXT://<task-private-ip>:9092
```

- `awsvpc` mode gives each task its own ENI with a private IP
- Clients connect directly to the private IP on port `9092`
- No dynamic port issue because there's no NLB in the path
- **Simplest solution for VPC-internal clients**

### 5.4 Mitigation: Static Host Port (One Tenant per Instance)

Set `hostPort: 9092` in ECS task definition. This pins the host port to a fixed value. Disadvantage: only one Kafka task per EC2 instance (`hostPort` collision prevents placing two tasks using the same port).

### 5.5 Summary for Provisioning Library Design

| Client Location | Recommended Strategy | advertised.listeners Set To |
|----------------|---------------------|---------------------------|
| Same VPC | awsvpc + private IP | `PLAINTEXT://<task-ENI-IP>:9092` |
| Cross-VPC via NLB | Shared NLB + per-tenant target groups | `PLAINTEXT://<nlb-dns>:<per-tenant-port>` |
| Cross-VPC via PrivateLink | VPC Endpoint per tenant | VPC endpoint DNS |

---

## 6. Comparison Table: Provisioning Friction

| Dimension | Mosquitto | EMQX | Apache Kafka (KRaft) | Redpanda |
|-----------|-----------|------|---------------------|----------|
| **Docker image** | `eclipse-mosquitto` | `emqx/emqx` | `apache/kafka` or `bitnami/kafka` | `redpandadata/redpanda` |
| **Image size** | ~10 MB | ~200 MB | ~600 MB (JVM) / ~100 MB (native) | ~300 MB |
| **Config mechanism** | File-based (`mosquitto.conf`) | ENV vars or `base.hocon` | ENV vars (`KAFKA_CFG_*`) | CLI flags (`--kafka-addr`, `--set`) |
| **Config injection in ECS** | Mount EFS/config file | ENV vars ✅ | ENV vars ✅ | Override `command` in task def |
| **REST management API** | ❌ None | ✅ Full REST API (OpenAPI 3.0) | ❌ None (only Kafka protocol) | ✅ Admin API on port 9644 |
| **Dynamic auth (add user at runtime)** | ❌ (file + SIGHUP) or plugin | ✅ REST API (`/api/v5/authentication`) | ❌ (users via JAAS file or `kafka-configs.sh`) | ✅ REST API (`POST /v1/users`) |
| **Dynamic topics** | N/A (MQTT topics are dynamic) | N/A | ✅ via Kafka protocol | ✅ via Admin API or Kafka protocol |
| **Advertised listeners issue** | ❌ Not affected (MQTT) | ❌ Not affected (MQTT) | ⚠️ **Critical issue** | ⚠️ **Critical issue** |
| **Startup time** | <1s | ~5-10s | ~15-60s (JVM) / ~3-10s (native) | ~2-5s |
| **Memory (idle)** | ~10-50 MB | ~200-500 MB | ~500 MB - 2 GB | ~100-300 MB |
| **CPU (idle)** | Negligible | ~0.1 vCPU | ~0.2-0.5 vCPU | ~0.1 vCPU |
| **Data persistence** | `/mosquitto/data` | `/opt/emqx/data` | `/bitnami/kafka` or `/var/lib/kafka/data` | `/var/lib/redpanda/data` |
| **Clustering** | ❌ No native clustering | ✅ Full clustering | ✅ Yes (KRaft multi-node) | ✅ Yes (Seastar) |
| **License** | EPL-2.0 (open source) | BSL 1.1 (source-available) | Apache 2.0 | BSL 1.1 (source-available) |
| **Provisioning complexity** | **Low** (config file + EFS) | **Low** (ENV vars + REST API) | **High** (env vars + advertised listeners) | **Medium** (CLI flags, but REST API helps) |

### 6.1 Provisioning Friction Score

| Criterion | Weight | Mosquitto | EMQX | Kafka | Redpanda |
|-----------|--------|-----------|------|-------|----------|
| Config injection ease | 20% | 3 (file mount) | 5 (ENV) | 4 (ENV) | 4 (command) |
| Dynamic user mgmt | 25% | 1 (no REST) | 5 (REST API) | 2 (CLI only) | 4 (REST API) |
| TLS injection | 10% | 3 (file mount) | 4 (ENV) | 3 (file mount) | 3 (file mount) |
| Network integration | 20% | 5 (no issue) | 5 (no issue) | 2 (adv. listeners) | 2 (adv. listeners) |
| Resource efficiency | 15% | 5 (tiny) | 3 (moderate) | 2 (JVM heavy) | 4 (native binary) |
| RPM for provisioning (0-5) | 10% | 4 (mature) | 4 (mature) | 5 (de-facto std) | 3 (newer ecosystem) |
| **Weighted total** | 100% | **3.3** | **4.4** | **2.9** | **3.4** |

---

## 7. EMQX as Mosquitto Alternative (Bonus)

### 7.1 Why EMQX Matters for This Design

EMQX solves nearly all of Mosquitto's provisioning limitations while being MQTT-compatible:

| Mosquitto Pain Point | EMQX Solution |
|---------------------|---------------|
| No REST API | Full REST API at `http://<host>:18083/api/v5` |
| File-based config | ENV vars + `base.hocon` + runtime config via API |
| Password file for users | REST API manages users in built-in DB (or LDAP, HTTP, JWT, SQL, Redis) |
| No clustering | Native clustering (up to 100 nodes) |
| SIGHUP for reloads | Runtime config changes via API — no restart needed |

### 7.2 EMQX Docker Configuration

```bash
# Minimal single-node ENV vars
EMQX_NODE__NAME=emqx@127.0.0.1
EMQX_DASHBOARD__DEFAULT_PASSWORD=<admin-pw>
EMQX_LISTENERS__TCP__DEFAULT__BIND=1883
EMQX_LISTENERS__SSL__DEFAULT__BIND=8883
EMQX_LISTENERS__WS__DEFAULT__BIND=8083
EMQX_LISTENERS__WSS__DEFAULT__BIND=8084
```

EMQX uses a **double-underscore separator** for nested config:
```
EMQX_LISTENERS__TCP__DEFAULT → listeners.tcp.default
EMQX_AUTHENTICATION__BUILT_IN_DB → authentication.built_in_db
```

### 7.3 EMQX vs Mosquitto Resource Trade-off

| Factor | Mosquitto | EMQX |
|--------|-----------|------|
| Image size | ~10 MB | ~200 MB |
| Memory | ~10-50 MB | ~200-500 MB |
| REST API | ❌ | ✅ |
| Clustering | ❌ | ✅ |
| Dynamic auth | Plugin only | Built-in + REST |
| Best for | Edge, constrained devices | Cloud backend, scale |

### 7.4 When to Choose EMQX Over Mosquitto

Strongly consider EMQX if any of:
- Need **programmatic user/topic management** without shell access
- Need **clustering** for HA
- Need **multi-tenancy** (EMQX has built-in namespace isolation)
- Need **monitoring/observability** dashboards
- The provisioning library's **control plane can manage EMQX via REST API**

---

## 8. Key Takeaways for the Architecture Spec

### 8.1 Module Design Implications

| Protocol Module | Config Approach | Auth Approach | Restart Required for User Changes? |
|----------------|----------------|---------------|-----------------------------------|
| `mqtt/mosquitto` | Mounted config file (EFS) | Password file + SIGHUP, or Dynamic Security plugin (MQTT topic API) | ⚠️ Yes (unless using plugin) |
| `mqtt/emqx` | ENV vars + REST API | REST API (`POST /api/v5/authentication`) | ❌ No |
| `kafka/kafka` | ENV vars + mounted secrets | `kafka-configs.sh` via Admin API (JAAS/SCRAM) | ⚠️ Yes for JAAS, no for SCRAM |
| `kafka/redpanda` | CLI flags (`command` override) | REST API (`POST /v1/users`) | ❌ No |

### 8.2 Recommended Defaults for Provisioning Library

| Parameter | Mosquitto Default | Kafka Default | Redpanda Default |
|-----------|------------------|---------------|------------------|
| vCPU | 0.5 | 2 | 1 |
| Memory (MB) | 256 | 2048 | 1024 |
| Storage (GB) | 1 (ephemeral) | 20 | 10 |
| Container Port | 1883 | 9092 | 9092 |
| Network Mode | `awsvpc` | `awsvpc` | `awsvpc` |
| ECS Launch Type | EC2 | EC2 | EC2 |

### 8.3 ECS-Specific Patterns

1. **Config files for Mosquitto**: Generate `mosquitto.conf`, `passwd`, and `acl_file` in the provisioning service, upload to EFS per-tenant prefix, mount in task definition.
2. **Kafka/Redpanda advertised listeners**: Use either (a) `awsvpc` mode + private IP for VPC-internal clients, or (b) shared NLB with per-tenant port + per-tenant target group, updating target group port on each task start.
3. **TLS certs**: Store in tenant-specific S3 prefix → EFS → container. Or use ACM + NLB TLS termination (simpler but loses client IP visibility for auth).
4. **User provisioning flow**:
   - **Mosquitto**: Write to password file on EFS → SIGHUP the container (requires `docker exec` or `aws ecs execute-command`)
   - **EMQX/Redpanda**: POST to REST API → no restart
   - **Kafka**: Use `kafka-configs.sh` with SCRAM → no restart (SCRAM users are dynamic)

### 8.4 EFS Storage Layout

```
/efs/tenants/{tenantId}/
  mosquitto/
    conf/
      mosquitto.conf
      passwd
      acl_file
      certs/
        ca.crt
        server.crt
        server.key
    data/
    log/
  kafka/
    config/
      server.properties (if file-input mode)
      kafka.keystore.jks
      kafka.truststore.jks
    data/
  redpanda/
    data/
```

---

## References

1. Eclipse Mosquitto Docker Docs: https://hub.docker.com/_/eclipse-mosquitto
2. Mosquitto Config Man Page: https://mosquitto.org/man/mosquitto-conf-5.html
3. Mosquitto Dynamic Security: https://mosquitto.org/documentation/dynamic-security/
4. Mosquitto Docker README: https://github.com/eclipse-mosquitto/mosquitto/blob/master/docker/generic/README.md
5. Apache Kafka Docker Hub: https://hub.docker.com/r/apache/kafka
6. Bitnami Kafka README: https://github.com/bitnami/containers/blob/main/bitnami/kafka/README.md
7. Apache Kafka KRaft Operations: https://kafka.apache.org/43/operations/kraft/
8. Redpanda Single Broker Docker: https://docs.redpanda.com/labs/docker-compose/single-broker/
9. Redpanda Admin API: https://docs.redpanda.com/current/manage/use-admin-api/
10. Redpanda Data Plane API: https://docs.redpanda.com/redpanda-cloud/manage/api/cloud-dataplane-api/
11. EMQX Docker Install: https://docs.emqx.com/en/emqx/latest/deploy/install-docker.html
12. EMQX REST API: https://docs.emqx.com/en/emqx/latest/admin/api.html
13. EMQX Configuration: https://docs.emqx.com/en/emqx/latest/configuration/configuration.html
14. ECS NLB: https://docs.aws.amazon.com/AmazonECS/latest/developerguide/nlb.html
15. ECS Bind Mounts: https://docs.aws.amazon.com/AmazonECS/latest/developerguide/specify-bind-mount-config.html
16. Strimzi Kafka on AWS NLB: https://strimzi.io/blog/2020/01/02/using-strimzi-with-amazon-nlb-loadbalancers/
17. Kafka Listeners Explained (Confluent): https://www.confluent.io/blog/kafka-listeners-explained/
18. Bitnami Kafka Docker Compose Cluster: https://github.com/bitnami/containers/blob/main/bitnami/kafka/docker-compose-cluster.yml
19. Apache Kafka Docker Examples: https://github.com/apache/kafka/blob/trunk/docker/examples/README.md

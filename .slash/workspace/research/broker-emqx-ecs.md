# EMQX MQTT Broker on AWS ECS (EC2) — Architecture Reference

**Target version**: EMQX 5.x (Open Source & Enterprise)  
**Date**: 2026-06-08  
**Status**: Research / Reference Doc  
**Context**: Per-tenant isolated broker instances provisioned programmatically on an existing controlai ECS cluster (EC2 launch type).

---

## Table of Contents

1. [Docker Image & Version Strategy](#1-docker-image--version-strategy)
2. [Environment Variable Config System](#2-environment-variable-config-system)
3. [Minimal Single-Node (Isolated Tenant) Config](#3-minimal-single-node-isolated-tenant-config)
4. [Listeners — Ports & Protocols](#4-listeners--ports--protocols)
5. [TLS / mTLS](#5-tls--mtls)
6. [Authentication (AuthN)](#6-authentication-authn)
7. [Authorization / ACL (AuthZ)](#7-authorization--acl-authz)
8. [Clustering vs Singleton](#8-clustering-vs-singleton)
9. [REST API — Runtime Management](#9-rest-api--runtime-management)
10. [Health Check for ECS](#10-health-check-for-ecs)
11. [Resource Sizing (t3.medium)](#11-resource-sizing-t3medium)
12. [ECS Networking — NLB vs TCP Proxy](#12-ecs-networking--nlb-vs-tcp-proxy)
13. [Putting It All Together — Env Var Reference Table](#13-putting-it-all-together--env-var-reference-table)
14. [Key Documentation Links](#14-key-documentation-links)

---

## 1. Docker Image & Version Strategy

| Aspect | Value |
|--------|-------|
| **Docker Hub** | [`emqx/emqx`](https://hub.docker.com/r/emqx/emqx) (OSS), [`emqx/emqx-enterprise`](https://hub.docker.com/r/emqx/emqx-enterprise) (Enterprise) |
| **Latest stable** | `5.10.x` / `6.2.x` Enterprise as of 2026 |
| **Tag pattern** | Pin to minor, e.g. `emqx/emqx:5.10` — do not use `:latest` in production |
| **Base image** | `alpine:3.20`-based; entrypoint at `/usr/bin/entrypoint.sh` |
| **Image size** | ~180 MB compressed |

> **Source**: [Docker Hub — emqx/emqx](https://hub.docker.com/r/emqx/emqx), [Install EMQX Using Docker (docs)](https://docs.emqx.com/en/emqx/latest/deploy/install-docker.html)

### Container Filesystem Layout

| Path | Purpose |
|------|---------|
| `/opt/emqx/etc` | Static config files (`emqx.conf`, `base.hocon`) |
| `/opt/emqx/etc/certs` | Default cert location (for path-based TLS) |
| `/opt/emqx/data` | Persistent data (Mnesia DB, `cluster.hocon`, configs) |
| `/opt/emqx/data/configs` | Runtime config overrides (`cluster.hocon`) |
| `/opt/emqx/data/mnesia/<node_name>` | Mnesia data — **node-name-dependent** |
| `/opt/emqx/log` | Log output |
| `/opt/emqx/bin/emqx` | Main control binary (`emqx ctl status`, etc.) |

> **Source**: [Configuration Files — Docker Paths](https://docs.emqx.com/en/emqx/latest/configuration/configuration.html)

---

## 2. Environment Variable Config System

EMQX maps environment variables to HOCON config keys via a transformation rule:

```
EMQX_<KEY>  →  lowercase + __ → .
```

### Transformation Rules

| Env Var | HOCON Config |
|---------|-------------|
| `EMQX_NODE__NAME` | `node.name` |
| `EMQX_LISTENERS__TCP__DEFAULT__BIND` | `listeners.tcp.default.bind` |
| `EMQX_LISTENERS__SSL__DEFAULT__SSL_OPTIONS__CERTFILE` | `listeners.ssl.default.ssl_options.certfile` |
| `EMQX_DASHBOARD__DEFAULT_PASSWORD` | `dashboard.default_password` |
| `EMQX_CLUSTER__DISCOVERY_STRATEGY` | `cluster.discovery_strategy` |

> Rule: strip `EMQX_` prefix, replace `__` with `.`, lowercase everything.

> **Source**: [Configuration — Environment Variables](https://docs.emqx.com/en/emqx/latest/configuration/configuration.html#environment-variables)

### Config Override Priority (highest wins)

```
base.hocon < cluster.hocon < emqx.conf < environment variables
```

- **`base.hocon`**: Lowest priority; ideal for "configuration-as-code" defaults.
- **`cluster.hocon`**: Runtime mutations from Dashboard / REST API / CLI.
- **`emqx.conf`**: Shipped defaults; avoid editing.
- **Environment variables**: Highest priority (use for deployment-specific immutable values).

> **Source**: [Config Override Rules](https://docs.emqx.com/en/emqx/latest/configuration/configuration.html#config-override-rules)

### `file://` URI for Secrets

EMQX 5.4+ supports `file:///path/to/secret` as a value in env vars to read from a file (Docker secrets, mounted files):

```bash
EMQX_DASHBOARD__DEFAULT_PASSWORD=file:///run/secrets/dashboard_password
```

This allows using AWS ECS secrets mounted as files without exposing values in the task definition.

> **Source**: [GitHub Issue #10028 — Docker secrets support](https://github.com/emqx/emqx/issues/10028)

### API Key Bootstrap File

To provision an API key for programmatic access at boot:

```bash
EMQX_API_KEY__BOOTSTRAP_FILE=/opt/emqx/etc/api_keys.conf
```

File format (one key per line):
```
my-app-key:my-secret-key:administrator
```

> **Note**: From EMQX 5.8+ you can also use scoped API keys:  
> `my-app-key:my-secret-key:administrator:monitoring,access_control`

> **Source**: [REST API — API Key Management](https://docs.emqx.com/en/emqx/latest/admin/api.html#api-key-management)

---

## 3. Minimal Single-Node (Isolated Tenant) Config

For per-tenant isolation, each broker is a **singleton** (no clustering). This is the simplest and most isolated model.

### Essential Env Vars for a Single-Node Broker

```bash
# ── Node identity ──────────────────────────────────────
EMQX_NODE__NAME=emqx@127.0.0.1
# Use a stable node name so persisted data survives restarts.
# For ECS with awsvpc, use the container hostname or a fixed pattern
# like emqx@<tenant-id>.local.

# ── Cluster: DISABLE ───────────────────────────────────
EMQX_CLUSTER__DISCOVERY_STRATEGY=singleton
# "singleton" rejects all cluster join attempts. The node is standalone.

# ── Listeners ──────────────────────────────────────────
EMQX_LISTENERS__TCP__DEFAULT__BIND="0.0.0.0:1883"
EMQX_LISTENERS__SSL__DEFAULT__BIND="0.0.0.0:8883"
EMQX_LISTENERS__WS__DEFAULT__BIND="0.0.0.0:8083"
EMQX_LISTENERS__WSS__DEFAULT__BIND="0.0.0.0:8084"
EMQX_LISTENERS__TCP__DEFAULT__ENABLE=true

# ── Dashboard ──────────────────────────────────────────
EMQX_DASHBOARD__DEFAULT_USERNAME=admin
EMQX_DASHBOARD__DEFAULT_PASSWORD=file:///run/secrets/dashboard_password
# Dashboard listens on 0.0.0.0:18083 by default (REST API on same port)

# ── API Key for programmatic management ────────────────
EMQX_API_KEY__BOOTSTRAP_FILE=/opt/emqx/etc/api_keys.conf
```

> **Source**: [Create and Manage Cluster — singleton mode](https://docs.emqx.com/en/emqx/latest/deploy/cluster/create-cluster.html)

### Persistence Volumes

Mount these if you need data to survive container restarts:

| Container path | Purpose | Required for ECS? |
|---------------|---------|-------------------|
| `/opt/emqx/data` | Mnesia DB + runtime config | Recommended |
| `/opt/emqx/log` | Logs | Optional |

> In ECS with ephemeral storage, skip volumes if the broker is disposable. For production, mount an EFS or use a Docker volume with a lifecycle policy.

> **Source**: [Docker Hub — Persisting Data](https://hub.docker.com/r/emqx/emqx)

---

## 4. Listeners — Ports & Protocols

### Default Port Map

| Listener | Protocol | Default Port | Purpose | ECS Exposure |
|----------|----------|-------------|---------|-------------|
| `tcp.default` | MQTT over TCP | **1883** | Plain-text MQTT | NLB TCP :1883 |
| `ssl.default` | MQTT over TLS | **8883** | Encrypted MQTT | NLB TCP :8883 |
| `ws.default` | MQTT over WebSocket | **8083** | Browser apps, WS | NLB TCP :8083 |
| `wss.default` | MQTT over Secure WS | **8084** | Encrypted WS | NLB TCP :8084 |
| Dashboard HTTP | REST API + UI | **18083** | Management API | Internal only (or NLB) |

> **Source**: [EMQX Default Ports](https://docs.emqx.com/en/emqx/latest/deploy/install-docker.html)

### Custom Listener Binding via Env Vars

```bash
# Set MQTT TCP port
EMQX_LISTENERS__TCP__DEFAULT__BIND="0.0.0.0:1883"

# Set MQTT TLS port
EMQX_LISTENERS__SSL__DEFAULT__BIND="0.0.0.0:8883"

# Disable a listener entirely
EMQX_LISTENERS__WSS__DEFAULT__ENABLE=false

# Max connections per listener
EMQX_LISTENERS__TCP__DEFAULT__MAX_CONNECTIONS=1024000
```

> **Source**: [Configuration Manual — Listeners](https://docs.emqx.com/en/emqx/latest/configuration/configuration-manual.html)

---

## 5. TLS / mTLS

EMQX supports two TLS provisioning methods:
1. **Path-based** (traditional PEM file paths) — best for ECS with mounted secrets
2. **Managed certificates** (EMQX 6.1+ Enterprise) — referenced by name

### 5.1 Path-Based TLS (Recommended for ECS)

Mount certs from ECS secrets or S3 into the container and reference them via env vars.

```bash
# ── SSL Listener Config ────────────────────────────────
EMQX_LISTENERS__SSL__DEFAULT__ENABLE=true
EMQX_LISTENERS__SSL__DEFAULT__BIND="0.0.0.0:8883"

EMQX_LISTENERS__SSL__DEFAULT__SSL_OPTIONS__CERTFILE=/opt/emqx/etc/certs/server-cert.pem
EMQX_LISTENERS__SSL__DEFAULT__SSL_OPTIONS__KEYFILE=/opt/emqx/etc/certs/server-key.pem
EMQX_LISTENERS__SSL__DEFAULT__SSL_OPTIONS__CACERTFILE=/opt/emqx/etc/certs/ca-cert.pem

# ── One-way TLS (server verifies to client) ────────────
EMQX_LISTENERS__SSL__DEFAULT__SSL_OPTIONS__VERIFY=verify_none
EMQX_LISTENERS__SSL__DEFAULT__SSL_OPTIONS__FAIL_IF_NO_PEER_CERT=false
```

> **Source**: [Enable SSL/TLS Connections](https://docs.emqx.com/en/emqx/latest/network/emqx-mqtt-tls.html)

### 5.2 Mutual TLS (mTLS)

Require clients to present a certificate signed by a trusted CA.

```bash
EMQX_LISTENERS__SSL__DEFAULT__SSL_OPTIONS__VERIFY=verify_peer
EMQX_LISTENERS__SSL__DEFAULT__SSL_OPTIONS__FAIL_IF_NO_PEER_CERT=true
EMQX_LISTENERS__SSL__DEFAULT__SSL_OPTIONS__CACERTFILE=/opt/emqx/etc/certs/ca-cert.pem
```

For mTLS:
- `verify = verify_peer` — EMQX requests and validates client cert
- `fail_if_no_peer_cert = true` — connection rejected if no client cert presented
- `cacertfile` must contain the CA chain that signed client certs

> **Source**: [Enable SSL/TLS — mTLS section](https://docs.emqx.com/en/emqx/latest/network/emqx-mqtt-tls.html#enable-mutual-tls-authentication)

### 5.3 Certificate Auto-Reload

EMQX polls certificate files every **120 seconds** by default. No restart required after replacement.

> **Source**: [SSL/TLS Certificates — Auto-Reload](https://docs.emqx.com/en/emqx/latest/network/tls-certificate.html#update-path-based-certificates)

### 5.4 ECS Secret Mount Strategy

| Pattern | Description |
|---------|-------------|
| **AWS Secrets Manager → ECS env** | Inject as `EMQX_LISTENERS__SSL__DEFAULT__SSL_OPTIONS__KEYFILE` pointing to a mounted path |
| **S3 → ECS sidecar** | Use a sidecar to fetch latest certs from S3, write to shared volume |
| **EFS volume** | Mount EFS with certs at `/opt/emqx/etc/certs` — allows cert rotation without redeploy |

> Certs are base64-encoded PEM in Secrets Manager; use `secrets` in the task definition to mount as files.

---

## 6. Authentication (AuthN)

EMQX 5.x supports a chain of authenticators evaluated in sequence.

### 6.1 Supported Auth Methods

| Mechanism | Backend | Config Identifier |
|-----------|---------|------------------|
| Password-based | Built-in DB | `password_based:built_in_database` |
| Password-based | HTTP server | `password_based:http` |
| JWT | HMAC / JWKS / Public Key | `jwt` |
| Password-based | MySQL | `password_based:mysql` |
| Password-based | PostgreSQL | `password_based:postgresql` |
| Password-based | LDAP | `password_based:ldap` |
| Password-based | Redis | `password_based:redis` |
| Password-based | MongoDB | `password_based:mongodb` |
| SCRAM | Built-in DB | `scram:built_in_database` |

> **Source**: [Authentication Overview](https://docs.emqx.com/en/emqx/latest/access-control/authn/authn.html)

### 6.2 Built-in DB (Simplest for Per-Tenant)

Configured via environment variables:

```bash
# Enable built-in DB password authenticator
EMQX_AUTHENTICATION__1__MECHANISM=password_based
EMQX_AUTHENTICATION__1__BACKEND=built_in_database
EMQX_AUTHENTICATION__1__USER_ID_TYPE=username
EMQX_AUTHENTICATION__1__PASSWORD_HASH_ALGORITHM__NAME=sha256
EMQX_AUTHENTICATION__1__PASSWORD_HASH_ALGORITHM__SALT_POSITION=suffix
```

Users are managed at runtime via the REST API (see §9).

> **Source**: [Built-in Database Authentication](https://docs.emqx.com/en/emqx/latest/access-control/authn/mnesia.html)

### 6.3 JWT Authentication

```bash
EMQX_AUTHENTICATION__1__MECHANISM=jwt
EMQX_AUTHENTICATION__1__JWT_FROM=password
EMQX_AUTHENTICATION__1__ALGORITHM=hmac-based
EMQX_AUTHENTICATION__1__SECRET=your-hmac-secret
EMQX_AUTHENTICATION__1__SECRET_BASE64_ENCODED=false
EMQX_AUTHENTICATION__1__USE_JWKS=false
EMQX_AUTHENTICATION__1__VERIFY_CLAIMS__USERNAME='${username}'
```

> **Source**: [JWT Authentication](https://docs.emqx.com/en/emqx/latest/access-control/authn/jwt.html)

### 6.4 HTTP Authentication (Delegation)

```bash
EMQX_AUTHENTICATION__1__MECHANISM=password_based
EMQX_AUTHENTICATION__1__BACKEND=http
EMQX_AUTHENTICATION__1__METHOD=post
EMQX_AUTHENTICATION__1__URL=https://auth.example.com/mqtt-auth
EMQX_AUTHENTICATION__1__HEADERS__CONTENT_TYPE=application/json
EMQX_AUTHENTICATION__1__BODY__USERNAME='${username}'
EMQX_AUTHENTICATION__1__BODY__PASSWORD='${password}'
EMQX_AUTHENTICATION__1__REQUEST_TIMEOUT=5s
```

> **Source**: [HTTP Authentication](https://docs.emqx.com/en/emqx/latest/access-control/authn/http.html)

---

## 7. Authorization / ACL (AuthZ)

### 7.1 Base Authorization Config

```bash
EMQX_AUTHORIZATION__NO_MATCH=allow
EMQX_AUTHORIZATION__DENY_ACTION=ignore
EMQX_AUTHORIZATION__CACHE__ENABLE=true
EMQX_AUTHORIZATION__CACHE__MAX_SIZE=32
EMQX_AUTHORIZATION__CACHE__TTL=1m
```

> **Note**: Configuring `authorization.sources` via env vars is fragile before EMQX 5.8.4 (see [GitHub Issue #14587](https://github.com/emqx/emqx/issues/14587)).  
> **Recommendation**: Use a **mounted `emqx.conf`** or **HTTP API at runtime** for authorization sources.

> **Source**: [Authorization Overview](https://docs.emqx.com/en/emqx/latest/access-control/authz/authz.html)

### 7.2 Supported Authorization Sources

| Source | Use Case |
|--------|----------|
| `file` (ACL file) | Simple static rules — default, with `{allow, all}` fallback |
| `built_in_database` | Per-client ACL rules stored in Mnesia |
| `http` | Delegated authz decision to external service |
| `mysql`, `postgresql`, `redis`, `mongodb`, `ldap` | External DB-driven ACL |

### 7.3 HTTP Authorization (Recommended for Per-Tenant)

Delegate ACL decisions to the controlai management API:

```bash
EMQX_AUTHORIZATION__SOURCES__1__TYPE=http
EMQX_AUTHORIZATION__SOURCES__1__ENABLE=true
EMQX_AUTHORIZATION__SOURCES__1__URL=https://auth.example.com/mqtt-acl
EMQX_AUTHORIZATION__SOURCES__1__METHOD=post
EMQX_AUTHORIZATION__SOURCES__1__HEADERS__CONTENT_TYPE=application/json
EMQX_AUTHORIZATION__SOURCES__1__BODY__USERNAME='${username}'
EMQX_AUTHORIZATION__SOURCES__1__BODY__CLIENTID='${clientid}'
EMQX_AUTHORIZATION__SOURCES__1__BODY__TOPIC='${topic}'
EMQX_AUTHORIZATION__SOURCES__1__BODY__ACTION='${action}'
```

The HTTP response must return:
```json
{"result": "allow"}

```

---

## 8. Clustering vs Singleton

### For Per-Tenant Isolation: Use `singleton`

```bash
EMQX_CLUSTER__DISCOVERY_STRATEGY=singleton
```

The `singleton` strategy disables clustering entirely. The node:
- Rejects all incoming cluster join requests
- Never attempts to discover or join other nodes
- Operates as a fully independent broker

| Strategy | Description | Use Case |
|----------|-------------|----------|
| `singleton` | Clustering disabled | **Per-tenant isolated broker** |
| `manual` | Manual `emqx ctl cluster join` | Dev/test |
| `static` | Static seed node list | Multi-node cluster |
| `dns` | DNS A/SRV record discovery | Multi-node cluster |
| `k8s` | Kubernetes API discovery | K8s deployments |
| `etcd` | etcd-based discovery | Multi-node cluster |

> **Source**: [Create and Manage Cluster](https://docs.emqx.com/en/emqx/latest/deploy/cluster/create-cluster.html)

---

## 9. REST API — Runtime Management

### 9.1 API Base & Auth

| Attribute | Value |
|-----------|-------|
| **Base path** | `http://<host>:18083/api/v5` |
| **Auth method** | HTTP Basic Auth or Bearer token |
| **Dashboard port** | 18083 (REST API + Dashboard share this port) |

> **Source**: [REST API Overview](https://docs.emqx.com/en/emqx/latest/admin/api.html)

### 9.2 Authentication

**Option A: API Key (recommended for automation)**

```
POST /api/v5/login
```
Or use HTTP Basic Auth directly:

```bash
curl -u "<API_KEY>:<SECRET_KEY>" http://localhost:18083/api/v5/nodes
```

**Option B: Bearer Token**

```bash
curl -X POST http://localhost:18083/api/v5/login \
  -H "Content-Type: application/json" \
  -d '{"username": "admin", "password": "..."}'
# Response includes bearer_token
```

Then:

```bash
curl -H "Authorization: Bearer <TOKEN>" http://localhost:18083/api/v5/clients
```

> API Keys are set via bootstrap file at boot (see §2) or created via Dashboard → System → API Keys.

> **Source**: [REST API — Authentication](https://docs.emqx.com/en/emqx/latest/admin/api.html#authentication)

### 9.3 Essential Endpoints

| Method | Path | Purpose |
|--------|------|---------|
| `GET` | `/status` | Health check (no auth needed; returns 200/503) |
| `GET` | `/nodes` | List cluster nodes |
| `GET` | `/clients` | List connected clients (paginated: `?page=1&limit=100`) |
| `GET` | `/clients/{clientid}` | Get specific client |
| `DELETE` | `/clients/{clientid}` | Kick a client |
| `POST` | `/publish` | Publish an MQTT message |
| `GET` | `/authentication` | List authN chain |
| `POST` | `/authentication/password_based:built_in_database/users` | Create a user in built-in DB |
| `GET` | `/authentication/{id}/users` | List users |
| `DELETE` | `/authentication/{id}/users/{userId}` | Delete a user |
| `GET` | `/authorization/settings` | Get authZ settings |
| `GET` | `/authorization/sources` | List authZ sources |
| `GET` | `/listeners` | List all listeners |
| `GET` | `/configs` | Get runtime config snapshot |

> **Source**: [REST API Docs (5.x)](https://docs.emqx.com/en/emqx/latest/admin/api.html), [User Management API](https://docs.emqx.com/en/emqx/latest/access-control/authn/user_management.html)

### 9.4 Create a User (Built-in DB) — Concrete Example

```bash
curl -u "my-api-key:my-api-secret" \
  -X POST "http://localhost:18083/api/v5/authentication/password_based:built_in_database/users" \
  -H "Content-Type: application/json" \
  -d '{
    "user_id": "tenant_device_01",
    "password": "securePassword123",
    "is_superuser": false
  }'
```

> **Source**: [User Management — Create User API](https://docs.emqx.com/en/emqx/latest/access-control/authn/user_management.html), [GitHub Discussion #13808](https://github.com/emqx/emqx/discussions/13808)

### 9.5 List Connected Clients

```bash
curl -u "my-api-key:my-api-secret" \
  "http://localhost:18083/api/v5/clients?page=1&limit=100"
```

---

## 10. Health Check for ECS

EMQX provides two health check mechanisms suitable for ECS task health checks:

### 10.1 HTTP Health Check (Recommended for NLB)

```
GET /status
```

| Response | Meaning |
|----------|---------|
| **200 OK** — body: `Node <name> is started\nemqx is running` | Healthy |
| **503 Service Unavailable** — body: `emqx is not_running` | Unhealthy (starting or restarting) |

**No authentication required** on this endpoint.

Supports `?format=json` to return:
```json
{
  "rel_vsn": "5.8.7",
  "node_name": "emqx@127.0.0.1",
  "broker_status": "started",
  "app_status": "running"
}
```

> **Source**: [Health Check Endpoint](https://github.com/emqx/emqx/blob/rel/i18n/emqx_mgmt_api_status.hocon), [PR #9230 — /status alias](https://github.com/emqx/emqx/pull/9230)

### 10.2 CLI Health Check (for ECS Docker `healthCheck`)

```json
{
  "healthCheck": {
    "command": ["CMD-SHELL", "/opt/emqx/bin/emqx ctl status || exit 1"],
    "interval": 10,
    "timeout": 5,
    "retries": 3,
    "startPeriod": 30
  }
}
```

> **Source**: [Docker Compose example — official docs](https://docs.emqx.com/en/emqx/latest/deploy/install-docker.html)

### 10.3 NLB Target Group Health Check

When using NLB with TCP protocol, configure:

| NLB Health Check Setting | Value |
|--------------------------|-------|
| **Protocol** | `TCP` (or `HTTP` on port 18083) |
| **Port** | `traffic port` (e.g., 1883) or a dedicated health check port |
| **Interval** | `10` seconds |
| **Timeout** | `5` seconds |
| **Healthy threshold** | `2` |
| **Unhealthy threshold** | `3` |

For TCP health checks, NLB just checks that the TCP port is open — no application-level verification.

---

## 11. Resource Sizing (t3.medium)

### EMQX Official Hardware Spec

| Metric | Minimum | Recommended (100K connections, 100K msg/s) |
|--------|---------|-------------------------------------------|
| **CPU cores** | 1 | 16 |
| **Memory** | 512 MB | 32 GB |
| **Disk** | 1 GB | 50 GB (SSD) |

> **Source**: [Installation — Hardware Spec](https://docs.emqx.com/en/emqx/latest/deploy/install.html#hardware-specification)

### Estimated Sizing for Per-Tenant Broker

| AWS Instance | vCPU | RAM | Estimated Capacity | Best For |
|-------------|------|-----|-------------------|----------|
| **t3.medium** | 2 | 4 GB | ~500–1000 clients, moderate TPS | Dev / low-volume tenants |
| **t3.large** | 2 | 8 GB | ~2000–5000 clients, medium TPS | Production tenants |
| **t3.xlarge** | 4 | 16 GB | ~10K+ clients, high TPS | Heavy tenants |
| **m6i.large** | 2 | 8 GB | Better baseline CPU than t3 | Production (no burst) |

**Perf reference** (EMQX 5.1.6, 4 vCPU / 8 GB):
- QoS 0: ~57K TPS at 78% CPU
- QoS 1: ~40K TPS at 75% CPU
- QoS 2: ~20K TPS at 69% CPU

> **Source**: [EMQX Performance Reference](https://docs.emqx.com/en/emqx/latest/performance/performance-reference.html)

### ECS Task CPU/Memory Config

```json
{
  "cpu": "1024",
  "memory": "2048"
}
```

Or for t3.medium:
```json
{
  "cpu": "2048",
  "memory": "4096"
}
```

**Disk**: Use EBS-backed ECS (EC2 launch type) with at least 20 GB for the Docker overlay + EMQX data. For persistence, mount an EFS volume at `/opt/emqx/data`.

---

## 12. ECS Networking — NLB vs TCP Proxy

### 12.1 Why Not ALB?

MQTT is a **TCP-level protocol** (not HTTP). Application Load Balancers operate at Layer 7 and cannot route raw MQTT traffic. **ALB is NOT an option** for MQTT.

### 12.2 Option A: Network Load Balancer (NLB) — Recommended

**Architecture:**

```
MQTT Client → DNS → NLB (TCP:1883 / TCP:8883) → ECS EC2 (hostPort) → EMQX Container
```

**Key points:**
- NLB routes at Layer 4 (TCP) — preserves the raw MQTT stream
- Supports TCP, TLS, TCP_UDP protocols for target groups
- Supports **dynamic host port mapping** (hostPort = 0 in ECS)
- **Preserves client source IP** (no proxy protocol needed for TCP)
- Provides a **static IP per AZ** (useful for allow-listing)

**ECS Network Mode Compatibility:**

| ECS Network Mode | NLB Target Type | How Targets Register |
|-----------------|-----------------|---------------------|
| **awsvpc** (default for EC2 + Fargate) | `IP` | By ENI private IP |
| **bridge** | `instance` (or `IP`) | By EC2 instance ID + hostPort |
| **host** | `instance` | By EC2 instance ID + port |

**For EC2 launch type with awsvpc mode:**
```json
{
  "networkMode": "awsvpc",
  "portMappings": [
    { "containerPort": 1883, "protocol": "tcp" },
    { "containerPort": 8883, "protocol": "tcp" }
  ]
}
```

→ Create NLB with target group type `IP`, protocol `TCP`, port `1883`.

> **Source**: [AWS Docs — NLB for ECS](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/nlb.html), [AWS NLB Introduction](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/introduction.html)

### 12.3 Option B: Traefik TCP

Traefik can be deployed as a sidecar or shared service on ECS and configured with **TCP routers**:

```yaml
tcp:
  routers:
    mqtt-tls:
      entryPoints: ["mqtts"]
      rule: "HostSNI(`*`)"
      service: emqx-tcp
      tls:
        passthrough: true
  services:
    emqx-tcp:
      loadBalancer:
        servers:
          - address: "127.0.0.1:8883"
```

**Pros**: Single LB entry point for multiple protocols; supports SNI-based routing for TLS  
**Cons**: Adds operational complexity; another container to manage; TLS passthrough requires specific config

### 12.4 Option C: sslip.io / DNS-based Patterns

Use `sslip.io` (or Route53 with dynamic DNS) to point a `<tenant>.sslip.io` hostname at the EC2 instance's public IP. This works but:

- Requires EC2 instances to have public IPs
- No load balancing or failover
- Port collisions if multiple tenants share an instance (use dynamic host ports + unique ports)
- **Not recommended for production**

### 12.5 Recommendation

| Pattern | Use When |
|---------|----------|
| **NLB + awsvpc + IP target groups** | Most ECS setups — clean, supported, static IPs |
| **NLB + bridge + instance target groups** | Existing ECS cluster using bridge mode, dynamic host ports |
| **NLB per tenant** | Each tenant gets a dedicated NLB (for true isolation) |
| **Shared NLB + unique ports per tenant** | Many tenants, cost-sensitive; route on port number |
| **Traefik TCP sidecar** | Multi-protocol ingress desired (MQTT + HTTP on same LB) |

### 12.6 Dynamic Host Port Mapping

For EC2 launch type with `bridge` network mode (or when using `hostPort=0`):

```json
{
  "portMappings": [
    {
      "containerPort": 1883,
      "hostPort": 0,
      "protocol": "tcp"
    }
  ]
}
```

ECS assigns a random high port (32768–61000) from the EC2 host's ephemeral range. The NLB target group auto-registers the instance ID + assigned host port. This allows **multiple broker tasks per EC2 instance** without port conflicts.

---

## 13. Putting It All Together — Env Var Reference Table

### 13.1 Per-Tenant Broker Template (Env Vars)

```bash
# ═══════════════════════════════════════════════════════
# NODE
# ═══════════════════════════════════════════════════════
EMQX_NODE__NAME=emqx@tp-<tenant-id>.local
EMQX_NODE__COOKIE=<random-cookie>                    # cluster auth cookie (unused in singleton but required)

# ═══════════════════════════════════════════════════════
# CLUSTER — explicitly disabled
# ═══════════════════════════════════════════════════════
EMQX_CLUSTER__DISCOVERY_STRATEGY=singleton

# ═══════════════════════════════════════════════════════
# LISTENERS
# ═══════════════════════════════════════════════════════
EMQX_LISTENERS__TCP__DEFAULT__BIND=0.0.0.0:1883
EMQX_LISTENERS__TCP__DEFAULT__ENABLE=true
EMQX_LISTENERS__TCP__DEFAULT__MAX_CONNECTIONS=5000   # per-tenant cap

EMQX_LISTENERS__SSL__DEFAULT__BIND=0.0.0.0:8883
EMQX_LISTENERS__SSL__DEFAULT__ENABLE=true

# ═══════════════════════════════════════════════════════
# TLS (path-based, certs mounted via ECS secrets)
# ═══════════════════════════════════════════════════════
EMQX_LISTENERS__SSL__DEFAULT__SSL_OPTIONS__CERTFILE=/opt/emqx/etc/certs/server-cert.pem
EMQX_LISTENERS__SSL__DEFAULT__SSL_OPTIONS__KEYFILE=/opt/emqx/etc/certs/server-key.pem
EMQX_LISTENERS__SSL__DEFAULT__SSL_OPTIONS__CACERTFILE=/opt/emqx/etc/certs/ca-cert.pem

# One-way TLS (mTLS: change to verify_peer + fail_if_no_peer_cert=true)
EMQX_LISTENERS__SSL__DEFAULT__SSL_OPTIONS__VERIFY=verify_none
EMQX_LISTENERS__SSL__DEFAULT__SSL_OPTIONS__FAIL_IF_NO_PEER_CERT=false

# ═══════════════════════════════════════════════════════
# AUTHENTICATION (JWT + built-in DB chain)
# ═══════════════════════════════════════════════════════
# Position 1: JWT (primary)
EMQX_AUTHENTICATION__1__MECHANISM=jwt
EMQX_AUTHENTICATION__1__JWT_FROM=password
EMQX_AUTHENTICATION__1__ALGORITHM=hmac-based
EMQX_AUTHENTICATION__1__SECRET=file:///run/secrets/jwt-secret
EMQX_AUTHENTICATION__1__USE_JWKS=false
EMQX_AUTHENTICATION__1__VERIFY_CLAIMS__USERNAME='${username}'

# Position 2: Built-in DB fallback
EMQX_AUTHENTICATION__2__MECHANISM=password_based
EMQX_AUTHENTICATION__2__BACKEND=built_in_database
EMQX_AUTHENTICATION__2__USER_ID_TYPE=username
EMQX_AUTHENTICATION__2__PASSWORD_HASH_ALGORITHM__NAME=sha256

# ═══════════════════════════════════════════════════════
# AUTHORIZATION
# ═══════════════════════════════════════════════════════
EMQX_AUTHORIZATION__NO_MATCH=deny
EMQX_AUTHORIZATION__DENY_ACTION=disconnect
EMQX_AUTHORIZATION__CACHE__ENABLE=true
EMQX_AUTHORIZATION__CACHE__MAX_SIZE=32
EMQX_AUTHORIZATION__CACHE__TTL=1m

# ═══════════════════════════════════════════════════════
# DASHBOARD + API KEY
# ═══════════════════════════════════════════════════════
EMQX_DASHBOARD__DEFAULT_USERNAME=admin
EMQX_DASHBOARD__DEFAULT_PASSWORD=file:///run/secrets/dashboard-password
EMQX_API_KEY__BOOTSTRAP_FILE=/opt/emqx/etc/api_keys.conf

# ═══════════════════════════════════════════════════════
# LOGGING
# ═══════════════════════════════════════════════════════
EMQX_LOG__CONSOLE__HANDLER__LEVEL=warning
EMQX_LOG__FILE__HANDLERS__1__LEVEL=error
EMQX_LOG__FILE__HANDLERS__1__FILE=/opt/emqx/log/emqx.log
```

### 13.2 api_keys.conf bootstrap file

```
# Format: <key_id>:<secret_key>:<role>[:<scopes>]
provisioner-tenant-abc:Ks8dJ2...:administrator
health-checker-tabc:XkL3...:viewer:monitoring
```

---

## 14. Key Documentation Links

| Topic | URL |
|-------|-----|
| EMQX Docker Hub | https://hub.docker.com/r/emqx/emqx |
| Install EMQX via Docker (latest docs) | https://docs.emqx.com/en/emqx/latest/deploy/install-docker.html |
| Configuration — Environment Variables | https://docs.emqx.com/en/emqx/latest/configuration/configuration.html |
| Configuration Manual (full reference) | https://docs.emqx.com/en/emqx/latest/configuration/configuration-manual.html |
| Listeners — SSL/TLS | https://docs.emqx.com/en/emqx/latest/network/emqx-mqtt-tls.html |
| SSL/TLS Certificates (managed + path-based) | https://docs.emqx.com/en/emqx/latest/network/tls-certificate.html |
| Authentication Overview | https://docs.emqx.com/en/emqx/latest/access-control/authn/authn.html |
| Built-in DB AuthN | https://docs.emqx.com/en/emqx/latest/access-control/authn/mnesia.html |
| JWT AuthN | https://docs.emqx.com/en/emqx/latest/access-control/authn/jwt.html |
| HTTP AuthN | https://docs.emqx.com/en/emqx/latest/access-control/authn/http.html |
| User Management API | https://docs.emqx.com/en/emqx/latest/access-control/authn/user_management.html |
| Authorization Overview | https://docs.emqx.com/en/emqx/latest/access-control/authz/authz.html |
| REST API (auth, scopes, endpoints) | https://docs.emqx.com/en/emqx/latest/admin/api.html |
| Cluster — singleton mode | https://docs.emqx.com/en/emqx/latest/deploy/cluster/create-cluster.html |
| Hardware Spec | https://docs.emqx.com/en/emqx/latest/deploy/install.html |
| Performance Reference | https://docs.emqx.com/en/emqx/latest/performance/performance-reference.html |
| GitHub — emqx-docker README | https://github.com/emqx/emqx-docker/blob/main/README.md |
| NLB for Amazon ECS | https://docs.aws.amazon.com/AmazonECS/latest/developerguide/nlb.html |
| NLB Introduction | https://docs.aws.amazon.com/elasticloadbalancing/latest/network/introduction.html |
| NLB + MQTT support (AWS re:Post) | https://repost.aws/questions/QU1jC47iEFRYiQQLIFkwcZHg/does-nlb-support-mqtt |
| Convox — NLB for MQTT example | https://docsv2.convox.com/networking/nlb |

---

## Summary of Architecture Decisions

| Decision | Recommendation | Rationale |
|----------|---------------|-----------|
| **EMQX version** | 5.10.x (OSS) | Stable, well-documented env var system |
| **Clustering** | `singleton` | Per-tenant isolation; no cross-tenant state |
| **Config method** | Environment variables | Highest priority, works with ECS task def, supports `file://` for secrets |
| **AuthN** | JWT + built-in DB chain | JWT for first-party devices, built-in DB as fallback/admin |
| **AuthZ** | HTTP delegation | Delegate to controlai API for per-tenant policy |
| **TLS certs** | Path-based via ECS secrets mount | Simple, ECS-native, auto-reload every 120s |
| **Networking** | NLB + ECS awsvpc (IP target) | Clean TCP routing, source IP preserved, no proxy overhead |
| **Health check** | `GET /status` + Docker `emqx ctl status` | Application-aware, no auth needed |
| **EC2 instance** | t3.medium (2 vCPU, 4 GB) | Adequate for small-to-moderate per-tenant broker |
| **Dynamic ports** | hostPort=0 with instance target groups if bridge mode | Allows multiple brokers per host |

# Research: Sparkplug-B Edge Node Re-homing / Reconfiguration

**Date:** 2026-06-04

## Summary

The Sparkplug B specification v3.0 provides well-defined lifecycle semantics (NBIRTH/NDEATH/DBIRTH) but **does not define a formal mechanism for changing an edge node's `group_id` at runtime**. Changing namespace (`group_id`) requires a full MQTT session teardown -- the edge node must disconnect, publish an NDEATH with the old descriptor, reconnect under the new `group_id` with a fresh MQTT CONNECT containing the new Will Message (NDEATH topic), then publish a new NBIRTH sequence. NCMD (Node Command) provides a standard channel for pushing config writes to an edge node, and the spec defines `Node Control/Rebirth`, `Node Control/Next Server`, and `Node Control/Reboot` as reserved metric names. Broker-side ACL/tenant isolation depends on MQTT server capabilities (EMQX Namespace, HiveMQ ACLs, topic mount points). Eclipse Tahu provides reference implementations but no built-in "re-home to different group_id" command.

---

## 1. Sparkplug B Edge Node Lifecycle (BIRTH/DEATH/Rebirth)

### 1.1 Topic Namespace

Every Sparkplug message follows the rigid topic shape:

```
spBv1.0/<group_id>/<message_type>/<edge_node_id>[/<device_id>]
```

Sources:
- [Sparkplug 3.0 Spec - Topic Namespace](https://sparkplug.eclipse.org/specification/version/3.0/documents/sparkplug-specification-3.0.0.pdf) §4.1
- [Understanding MQTT Sparkplug Topic Namespace - HiveMQ](https://www.hivemq.com/blog/understanding-mqtt-topic-namespace-iiot/)

### 1.2 Session Establishment

1. Edge Node MQTT client connects to broker, registering a **Will Message** (LWT) on topic `spBv1.0/<group_id>/NDEATH/<edge_node_id>` with a `bdSeq` number.
2. Edge Node subscribes to `spBv1.0/<group_id>/NCMD/<edge_node_id>` (QoS 0/1, spec v3.0 REQUIRED; spec v3.0+ split REBIRTH to separate topic).
3. Edge Node subscribes to `spBv1.0/<group_id>/REBIRTH/<edge_node_id>` (v3.0+ spec change - rebirth moved from NCMD to dedicated REBIRTH verb).
4. If a **Primary Host** is configured, the Edge Node waits for an `online=true` STATE message from that host before publishing BIRTH.
5. Edge Node publishes `spBv1.0/<group_id>/NBIRTH/<edge_node_id>` containing full metric inventory, alias map, and the same `bdSeq` from the Will Message.
6. For each device, Edge Node publishes `spBv1.0/<group_id>/DBIRTH/<edge_node_id>/<device_id>`.
7. Normal NDATA/DDATA messages flow, each with an incrementing `seq` number (0-255, wraps).

Sources:
- [Operational Behavior (spec v3.x)](https://github.com/eclipse-sparkplug/sparkplug/blob/3.x/specification/src/main/asciidoc/chapters/Sparkplug_5_Operational_Behavior.adoc) - Edge Node Session Establishment
- [Decoding Operational Behavior - HiveMQ](https://www.hivemq.com/blog/decoding-operational-behavior-mqtt-sparkplug-iiot/)
- [Sparkplug 3.0 Spec §5.4 Edge Node Session Establishment](https://sparkplug.eclipse.org/specification/version/3.0/documents/sparkplug-specification-3.0.0.pdf)

### 1.3 Session Termination (NDEATH)

- **Unexpected disconnect:** Broker publishes the registered Will Message (NDEATH) on behalf of the dead edge node.
- **Intentional disconnect:** Edge Node should publish NDEATH directly before disconnecting (and optionally send MQTT DISCONNECT packet to suppress LWT).
- NDEATH payload carries the `bdSeq` number so Host Applications can correlate death with the preceding birth.

### 1.4 Rebirth Sequence

In v3.0 of the spec (2024 commits to the sparkplug repo):

1. **REBIRTH verb** (dedicated topic): A Host sends `spBv1.0/<group_id>/REBIRTH/<edge_node_id>` with payload including `source` field set to the host's ID.
2. Edge Node **pauses** DATA message publishing.
3. Edge Node publishes **NREBIRTH** (same topic shape as NBIRTH but with `NREBIRTH` verb) -- contains all node-level metrics.
4. Edge Node publishes **DREBIRTH** for each device.
5. The seq number in NREBIRTH is chosen to integrate into the existing data stream (e.g., pending DATA seq=100 → NREBIRTH=97, DREBIRTH1=98, DREBIRTH2=99, DATA=100).
6. After the REBIRTH sequence, DATA messages resume.

Previously (v2.2 and earlier), rebirth was triggered via NCMD with metric `"Node Control/Rebirth": true`. The 2024 commit [9fe34c7](https://github.com/eclipse-sparkplug/sparkplug/commit/9fe34c7c4cd3476ad3c45f72eaf9983f8ca36d7c) broke rebirth into its own verb.

Sources:
- [PR #447 - Rebirth requests moved to own topic verb](https://github.com/eclipse-sparkplug/sparkplug/commit/9fe34c7c4cd3476ad3c45f72eaf9983f8ca36d7c)
- [PR #306 - 'source' field for REBIRTH and CMD messages](https://github.com/eclipse-sparkplug/sparkplug/commit/ef29918f7ddfe4f271554abc56c0d1d8de824ce8)
- [Eclipse Sparkplug Spec v3.0 Operational Behavior (master)](https://github.com/eclipse-sparkplug/sparkplug/blob/master/specification/src/main/asciidoc/chapters/Sparkplug_5_Operational_Behavior.adoc)

---

## 2. Re-homing an Edge Node: group_id Change (No Prior Art)

### 2.1 Why the Spec Does Not Define This

The **Edge Node Descriptor** (`group_id` + `edge_node_id`) is baked into every message topic and into the MQTT CONNECT packet's Will Message topic. The spec mandates:

> "The Edge Node Descriptor MUST be unique within the context of all other Edge Nodes within the Sparkplug infrastructure."
> "No two Edge Nodes within a Sparkplug environment can have the same Group ID and same Edge Node ID."

Source: [Sparkplug 1_Introduction.adoc - Edge Node Descriptor](https://github.com/eclipse-sparkplug/sparkplug/blob/master/specification/src/main/asciidoc/chapters/Sparkplug_1_Introduction.adoc#L76-L105)

There is **no spec-defined NCMD metric** for changing `group_id`, broker URL, or credentials. The standard NCMD controls are:
| Metric Name | Type | Purpose |
|---|---|---|
| `Node Control/Rebirth` | Boolean | Republish BIRTH certs (v2.2) |
| `Node Control/Next Server` | Boolean | Disconnect and walk to next MQTT server in list |
| `Node Control/Reboot` | Boolean | Reboot the edge node |
| `Node Control/Primary Network (PRI_NETWORK)` | Int (1=Cell, 2=Ethernet) | Set primary network path |

Source: [Sparkplug 5_Operational_Behavior.adoc - NCMD section](https://github.com/eclipse-sparkplug/sparkplug/blob/3.x/specification/src/main/asciidoc/chapters/Sparkplug_5_Operational_Behavior.adoc)

### 2.2 What "Re-home" Requires at the Protocol Level

Changing the `group_id` (or broker) requires:

1. **Publish NDEATH** on the **old** topic (`spBv1.0/<old_group>/NDEATH/<edge_node_id>`) so the old group's Host marks the node offline.
2. **Disconnect** the MQTT session (or: change clean session, depending on broker).
3. **Reconnect** with a new MQTT CONNECT carrying a new Will Message on the **new** topic: `spBv1.0/<new_group>/NDEATH/<edge_node_id>`.
4. **Subscribe** to the new NCMD topic: `spBv1.0/<new_group>/NCMD/<edge_node_id>`.
5. **Publish NBIRTH** on the new topic: `spBv1.0/<new_group>/NBIRTH/<edge_node_id>`.
6. **Publish DBIRTH** per device under the new group.

**This is a full MQTT session disconnect/reconnect, not a lightweight protocol rebind.** The edge node client must be capable of changing its identity at the MQTT layer (client ID, Will topic, subscriptions) without a process restart.

### 2.3 Eclipse Tahu EdgeClient Analysis

The Eclipse Tahu Java `EdgeClient` manages connections via `TahuClient`. Key characteristics:
- The EdgeClient's MQTT client ID, group_id, edge_node_id, and server URLs are set at construction time.
- The `connectToTargetServer()` method creates a new `TahuClient` per server definition.
- The spec example Python code (in `examples/example_simple.py` and `examples/example.py`) handles `Node Control/Next Server` but only to cycle through a **pre-configured list** of MQTT servers -- not to change group_id.

Source: [Eclipse Tahu GitHub - EdgeClient.java](https://github.com/eclipse/tahu/blob/master/java/lib/edge/src/main/java/org/eclipse/tahu/edge/EdgeClient.java)
Source: [Tahu Python example - NCMD handling](https://github.com/eclipse-tahu/tahu/blob/master/python/examples/example_simple.py#L50-L70)

**Recommendation:** The edge node implementation must provide a custom NCMD handler for reconfiguration metrics that triggers MQTT disconnect → reconnect with new parameters. No off-the-shelf library does this.

---

## 3. Command-Driven (NCMD/DCMD) Reconfiguration

### 3.1 NCMD Configuration Write Pattern

The spec's NCMD/DCMD pattern for writing configuration:

1. Host publishes NCMD on `spBv1.0/<group_id>/NCMD/<edge_node_id>`.
2. Payload contains a metric (named per the NBIRTH-declared schema) with a compatible value.
3. Edge Node applies the write, then publishes NDATA/DDATA confirming the new value.
4. Spec says: NCMD message SHOULD include a metric name that was in the NBIRTH; edge nodes SHOULD be resilient to receiving un-declared metric names.

Source: [PR #306 - NCMD source and metric rules](https://github.com/eclipse-sparkplug/sparkplug/commit/ef29918f7ddfe4f271554abc56c0d1d8de824ce8)

### 3.2 Proposed Custom Configuration Metrics

We can extend the standard Sparkplug NCMD with custom metrics to support reconfiguration. Suggested metric names for the edge node's NBIRTH declaration:

| Metric Name | DataType | Description |
|---|---|---|
| `Config/GroupId` | String | New group_id to switch to |
| `Config/BrokerUrl` | String | New MQTT broker URL (e.g., `tcp://new-broker:1883`) |
| `Config/BrokerUsername` | String | MQTT username for new broker |
| `Config/BrokerPassword` | String | MQTT password for new broker (or token reference) |
| `Config/EdgeNodeId` | String | New edge_node_id (if also changing, rare) |
| `Config/Ack` | Boolean | Set to true by edge node in NDATA to confirm reconfig commit |

### 3.3 ACK Semantics

Standard Sparkplug ACK pattern for commands: the edge node confirms an NCMD write by publishing the updated metric value in an **NDATA** message. For reconfiguration commands specifically:

1. Host sends NCMD with `Config/GroupId="new_group"` (+ other config fields).
2. Edge Node receives and validates config.
3. Edge Node publishes NDATA with `Config/Ack=true` to confirm acceptance.
4. Edge Node may publish a **separate NDATA** showing the pending config values.
5. Edge Node proceeds with disconnect/reconnect sequence.
6. After reconnecting under the new group, Edge Node publishes NBIRTH on the new topic, which implicitly confirms the switch.

**Note:** Step 3 publishes to the **old** group topic. There is no spec-level guarantee that the Host receives this ack before the edge node disconnects. A practical approach is to:
- Set a delay between ack publish and disconnect.
- Use MQTT QoS 1 for the ack (though spec mandates QoS 0 for NDATA per v3.0, the reconfiguration ack is exceptional).

---

## 4. Safe Rebirth/Rebind Sequencing

### 4.1 Recommended Disconnect/Rebind Sequence

```
Phase 1: RECONFIG_COMMAND
  Host → Edge (NCMD): Config/GroupId="new_group", Config/BrokerUrl="tcp://new-broker:1883", ...
  Edge validates config, stores persistently.

Phase 2: CONFIRM_ACK (optional, on old group)
  Edge → Host (NDATA): Config/Ack=true
  (Optional: NDATA with preview of pending config)

Phase 3: GRACEFUL_DISCONNECT (on old group)
  Edge → Broker: publish NDEATH on spBv1.0/<old_group>/NDEATH/<edge_node_id>
  Edge → MQTT: DISCONNECT packet (suppresses LWT, but NDEATH already published)

Phase 4: RECONNECT (on new group)
  Edge → Broker: MQTT CONNECT with new Will Message on spBv1.0/<new_group>/NDEATH/<edge_node_id>
  Edge subscribes: spBv1.0/<new_group>/NCMD/<edge_node_id>
  Edge subscribes: spBv1.0/<new_group>/REBIRTH/<edge_node_id>
  If Primary Host configured: wait for STATE online=true

Phase 5: BIRTH (on new group)
  Edge → Broker: NBIRTH on spBv1.0/<new_group>/NBIRTH/<edge_node_id>
  Edge → Broker: DBIRTH per device on spBv1.0/<new_group>/DBIRTH/<edge_node_id>/<device_id>
  Resume normal NDATA/DDATA.
```

### 4.2 Key Design Decisions

| Decision | Rationale |
|---|---|
| **NDEATH before disconnect** | Ensures Hosts in old group see the node go offline. Without this, the old group's NDEATH LWT fires only after keepalive timeout (potentially minutes). |
| **MQTT DISCONNECT after NDEATH** | Suppresses the duplicate LWT NDEATH. Some brokers will still deliver both; Client IDs should handle this with timestamp comparison (discard older). |
| **bdSeq resets on new session** | The new MQTT CONNECT under the new group is a new session. The LWT bdSeq in the new Will Message becomes the reference. |
| **New subscriptions per new group** | NCMD and REBIRTH subscriptions are group-scoped. The edge node must re-subscribe under the new group after reconnection. |
| **Persistent configuration** | The edge node must persist the new config (group_id, broker URL, credentials) before initiating Phase 3 so a crash during rebind doesn't lose the target. |

### 4.3 Edge Cases

- **Crash during Phase 4 (reconnect):** If the edge node crashes between publishing NDEATH on the old group and connecting to the new group, the old group sees offline state correctly. On restart, the node should read persisted config and attempt connection to the new broker/group. If the persisted config is unreadable or unreachable, fall back to the last-known-good config.
- **Rejection by new broker:** If the new broker rejects credentials or the group_id is unauthorized, the edge node should publish an error metric (e.g., `Config/Error="auth failed"`) and fall back to the original config.
- **Host-side stale state:** The old group's Primary Host will see NDEATH and eventually clean up. The new group's Primary Host discovers the node upon NBIRTH. There is a window of ambiguity if both hosts see the same edge_node_id across different groups (they shouldn't, since Edge Node Descriptor includes group_id).

---

## 5. Broker-Side ACL / Tenant Isolation

### 5.1 Sparkplug ACL Recommendations

The spec explicitly recommends MQTT ACLs:

> "An Access Control List (ACL) can be used to allow one or more Sparkplug Host Applications to publish NCMD and DCMD messages to one or more Edge Nodes. Furthermore, the ability to publish NCMD or DCMD messages by other Sparkplug Host Applications could be blocked."

Source: [Sparkplug 5_Operational_Behavior.adoc](https://github.com/eclipse-sparkplug/sparkplug/blob/3.x/specification/src/main/asciidoc/chapters/Sparkplug_5_Operating_Behavior.adoc)

Additional ACL guidance from [Bishop Fox Sparkplug Fuzzing research](https://bishopfox.com/blog/sparkplug-b-protocol-fuzzing-with-ai-assistance):
> "Apply topic ACLs that match the Sparkplug B namespace (spBv1.0/{group}/+/+/+ ) scoped per group, per role. A single subscriber authorized for spBv1.0/# is a blast-radius problem."

### 5.2 Tenant Isolation in Brokers

**HiveMQ** supports Sparkplug-aware extensions that track NBIRTH/DBIRTH certificates in a system topic (`$sparkplug/certificates/...`). ACLs can be configured per-group at the MQTT client level.

Source: [HiveMQ Sparkplug Aware Extension](https://github.com/hivemq/hivemq-sparkplug-aware-extension)

**EMQX** provides the **Namespace** feature (v5.9+, enhanced v6.1):
- Clients are assigned to a namespace identified by the `tns` client attribute.
- Namespace enables client ID isolation and **topic mount points**: the namespace is prefixed to every topic (e.g., `{namespace}/spBv1.0/{group_id}/...`).
- Authorization checks can include the mountpoint prefix (`authorization.include_mountpoint = true`).

Source: [EMQX Namespace Docs](https://docs.emqx.com/en/emqx/latest/multi-tenancy/namespace-overview.html)

**For re-homing:** If using broker-level namespaces (like EMQX namespaces) for tenant isolation, re-homing an edge node means changing which namespace it authenticates into, which is handled at the MQTT CONNECT authentication layer (username, TLS certificate, or SNI). The namespace "mount point" then automatically scopes the edge node's topics.

### 5.3 Recommended ACL Approach for Re-homing

- Each `group_id` maps to a broker entity (EMQX namespace, HiveMQ client group, or Mosquitto ACL pattern).
- Edge nodes authenticate with credentials that determine their authorized topic scope (e.g., MQTT username encodes the group: `edge_n_<group_id>`).
- ACL pattern example (Mosquitto):
  ```
  # Edge node publishing within its own group only
  user edge_<edge_node_id>
  topic write spBv1.0/<group_id>/NBIRTH/<edge_node_id>
  topic write spBv1.0/<group_id>/NDEATH/<edge_node_id>
  topic write spBv1.0/<group_id>/NDATA/<edge_node_id>
  topic read  spBv1.0/<group_id>/NCMD/<edge_node_id>
  topic read  spBv1.0/<group_id>/REBIRTH/<edge_node_id>
  topic read  spBv1.0/STATE/+
  ```
- On re-homing, the edge node authenticates with new credentials (or the same credentials if the broker route allows cross-group auth) and its ACL scope shifts.

---

## 6. Prior Art: Open-Source Sparkplug Host Implementations

### 6.1 Eclipse Tahu

- Java, Python, C, and JavaScript reference implementations of the Sparkplug spec.
- `EdgeClient.java`: Manages MQTT connection, birth/death sequence, NCMD subscription handling.
- `HostApplication.java`: Host-side implementation with STATE message handling, sequence reordering, rebirth command publishing.
- **No built-in group_id reconfiguration.** The NCMD handler in example code covers only `Node Control/Rebirth`, `Node Control/Next Server`, `Node Control/Reboot`.

Sources:
- [Eclipse Tahu GitHub](https://github.com/eclipse/tahu/)
- [Tahu Python example - NCMD handling](https://github.com/eclipse-tahu/tahu/blob/master/python/examples/example_simple.py#L42-L70)

### 6.2 Apache Camel Tahu Components

- `tahu-edge:` component for Edge Node/Device.
- `tahu-host:` component for Host Application.
- The Edge Node's `groupId` and `edgeNodeId` are fixed at endpoint URI construction time.
- No runtime reconfiguration mechanism.

Source: [Camel Tahu Edge Component](https://camel.apache.org/components/4.18.x/tahu-edge-component.html)

### 6.3 Eclipse Kura Sparkplug Cloud Connector

- Kura acts as an Edge Node with configurable group_id, edge_node_id, and primary host application.
- Supports NCMD handling: "upon reception of a valid NCMD message, it checks for `Node Control/Rebirth` and restarts the session establishment procedure without sending an MQTT CONNECT packet."
- **No group_id reconfiguration via NCMD.**

Source: [Eclipse Kura Sparkplug Docs](https://eclipse-kura.github.io/kura/docs-release-5.6/cloud-platform/kura-sparkplug/)

### 6.4 ThingsBoard Sparkplug 3.0 PR

- Merged 2025-06-03: Adds Sparkplug 3.0 support including:
  - `$sparkplug/certificates/` system topics for NBIRTH/DBIRTH certificate storage.
  - ACL enforcement for Sparkplug clients per group/edge.
  - NCMD/DCMD command support with aliases.
  - State messages (`spBv1.0/STATE/<host_id>`).

Source: [ThingsBoard PR #12502](https://github.com/thingsboard/thingsboard/pull/12502)

### 6.5 UMH (United Manufacturing Hub) Benthos Sparkplug Plugin

- Acts as an Edge Node publishing Sparkplug B messages.
- `group_id`, `edge_node_id` are static configuration fields.
- Handles rebirth commands on NCMD topic.
- bdSeq management (increments on reconnection, resets on component restart).

Source: [UMH Sparkplug B Output Docs](https://docs.umh.app/benthos-umh/output/sparkplug-b-output)

---

## 7. Recommendations

### 7.1 Protocol Design

1. **Extend NCMD with custom reconfiguration metrics.** Declare `Config/GroupId`, `Config/BrokerUrl`, `Config/BrokerUsername`, `Config/BrokerPassword` in the NBIRTH metric list so they are discoverable and writable. Follow the Sparkplug pattern: NCMD writes → NDATA confirms.

2. **Graceful teardown is required for clean re-homing.** Publish NDEATH on the old group topic before disconnecting. This lets the old group's Host(s) mark the node offline. Then disconnect and reconnect under the new group.

3. **Persist config before executing.** Write the new configuration to non-volatile storage before publishing NDEATH. This prevents a crash during the rebind window from losing the target config.

4. **bdSeq is per-session, not per-node.** Each new MQTT CONNECT (under either old or new group) gets a fresh bdSeq. The new group's Host has no knowledge of the old bdSeq -- this is correct by design.

### 7.2 Edge Node Implementation

5. **Add a custom NCMD handler** in the edge node that interprets the `Config/` metrics and orchestrates the disconnect/reconnect dance. The handler should:
   - Validate the new config (broker reachable? credentials valid?).
   - Persist the config.
   - Send ACK on old group.
   - Publish NDEATH.
   - Disconnect MQTT (with DISCONNECT packet to suppress LWT).
   - Reconnect with new config.

6. **Subscription management:** After reconnecting, the edge node must subscribe to NCMD and REBIRTH under the new group topic. These subscriptions are group-scoped and do not carry over from the old session.

### 7.3 Host / Broker Integration

7. **Broker ACLs should be group-scoped.** Edge node MQTT credentials should restrict publishing to topics matching `<group_id>/<edge_node_id>`. When the node re-homes, it authenticates into a different ACL scope.

8. **Host multi-group awareness:** A Host can subscribe to all groups (`spBv1.0/+/NBIRTH/+`) and track nodes across groups. On receiving NDEATH from old_group followed by NBIRTH from new_group with the same edge_node_id, the Host can correlate the two and update its internal mapping.

9. **Rebirth after re-home:** In the new group, the Host can use `REBIRTH` verb (v3.0+) or `NCMD` with `Node Control/Rebirth` (v2.2) to request a full BIRTH sequence if state is missing.

### 7.4 What Not To Do

- **Do not try to reuse an existing MQTT session for a different group_id.** The group_id is in the topic path and the Will Message topic; this requires a new MQTT CONNECT.
- **Do not skip NDEATH on the old group.** Without it, the old group's consumers will cache stale state until keepalive timeout (potentially minutes).
- **Do not attempt to re-home via DCMD.** DCMD targets devices, not edge nodes. Use NCMD.
- **Do not assume all Host implementations handle cross-group node migration.** Custom host-side logic may be needed to correlate NDEATH(old) → NBIRTH(new) for the same edge_node_id.

---

## References (Retained Links)

| Source | URL |
|---|---|
| Sparkplug 3.0 Specification (PDF) | https://sparkplug.eclipse.org/specification/version/3.0/documents/sparkplug-specification-3.0.0.pdf |
| Sparkplug Operational Behavior (master, v3.x) | https://github.com/eclipse-sparkplug/sparkplug/blob/master/specification/src/main/asciidoc/chapters/Sparkplug_5_Operational_Behavior.adoc |
| Sparkplug Introduction - Edge Node Descriptor | https://github.com/eclipse-sparkplug/sparkplug/blob/master/specification/src/main/asciidoc/chapters/Sparkplug_1_Introduction.adoc |
| PR #447 - REBIRTH as own verb | https://github.com/eclipse-sparkplug/sparkplug/commit/9fe34c7c4cd3476ad3c45f72eaf9983f8ca36d7c |
| PR #306 - source field for CMD/REBIRTH | https://github.com/eclipse-sparkplug/sparkplug/commit/ef29918f7ddfe4f271554abc56c0d1d8de824ce8 |
| Eclipse Tahu GitHub | https://github.com/eclipse/tahu/ |
| Tahu Python example (NCMD handling) | https://github.com/eclipse-tahu/tahu/blob/master/python/examples/example_simple.py |
| Tahu Java EdgeClient | https://github.com/eclipse/tahu/blob/master/java/lib/edge/src/main/java/org/eclipse/tahu/edge/EdgeClient.java |
| Camel Tahu Edge Component | https://camel.apache.org/components/4.18.x/tahu-edge-component.html |
| Eclipse Kura Sparkplug Connector | https://eclipse-kura.github.io/kura/docs-release-5.6/cloud-platform/kura-sparkplug/ |
| HiveMQ Sparkplug Aware Extension | https://github.com/hivemq/hivemq-sparkplug-aware-extension |
| EMQX Namespace (Multi-tenancy) | https://docs.emqx.com/en/emqx/latest/multi-tenancy/namespace-overview.html |
| Bishop Fox - Sparkplug Fuzzing & ACL | https://bishopfox.com/blog/sparkplug-b-protocol-fuzzing-with-ai-assistance |
| ThingsBoard Sparkplug 3.0 PR | https://github.com/thingsboard/thingsboard/pull/12502 |
| HiveMQ - Sparkplug Topic Namespace | https://www.hivemq.com/blog/understanding-mqtt-topic-namespace-iiot/ |
| HiveMQ - Sparkplug Session Management | https://www.hivemq.com/blog/mqtt-sparkplug-session-management-iiot/ |
| UMH Benthos Sparkplug Output | https://docs.umh.app/benthos-umh/output/sparkplug-b-output |
| PulseMQ - What is Sparkplug B | https://pulsemq.com/insights/what-is-sparkplug-b.html |
| Access Control for Sparkplug Systems (SciTePress) | https://www.scitepress.org/publishedPapers/2024/130557/pdf/index.html |

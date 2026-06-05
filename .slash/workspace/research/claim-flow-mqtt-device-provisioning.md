# Research: MQTT IoT Device Claiming / Provisioning — Industry Patterns & Recommendations

**Date**: 2026-06-04

## Summary

This research covers industry-standard patterns for moving an MQTT IoT device from a shared "unclaimed/factory" identity to a per-tenant operational identity. The dominant approaches are (1) **bootstrap claim certificate exchange** (AWS IoT Fleet Provisioning, Azure DPS, BRSKI), (2) **claim-code/secret-key pairing** (Particle, ThingsBoard, NXP EdgeLock 2GO), and (3) **zero-touch voucher-based bootstrapping** (IETF BRSKI RFC 8995). Each has trade-offs in manufacturing complexity, security posture (revocation granularity), and tenant isolation guarantees. All patterns converge on a two-phase architecture: a **bootstrap/claim identity** with tightly scoped permissions is used only to obtain a **per-tenant operational identity**, after which the bootstrap credential is deactivated.

---

## 1. Provisioning & Claiming Approaches — Comparison

### 1.1 AWS IoT Fleet Provisioning by Claim

**How it works**: Devices are manufactured with a *provisioning claim certificate* (X.509) and private key embedded. On first boot, the device connects to AWS IoT Core over MQTT using this claim certificate. It calls `CreateKeysAndCertificate` or `CreateCertificateFromCsr` on `$aws/certificates/create/*` topics to obtain a permanent device certificate, then calls `RegisterThing` on `$aws/provisioning-templates/{templateName}/provision/json` to register itself as an IoT Thing. The device then disconnects and reconnects using the permanent certificate.

| Aspect | Detail |
|---|---|
| Bootstrap credential | Shared X.509 "claim" cert per device fleet |
| Operational credential | Unique X.509 per-device cert issued by AWS CA or custom CA |
| Claim → operational handover | Device disconnects claim session, reconnects with permanent cert |
| Revocation granularity | Deactivate the claim cert (stops all future claims); deactivate individual device certs |
| Tenant isolation | Via provisioning template → Thing Groups / IAM policies scoped to `iot:Connection.Thing.ThingName` |
| Token expiry | `certificateOwnershipToken` expires in 1 hour; temp certs from mobile flow expire in 5 minutes |

**Sources**:
- [AWS IoT Fleet Provisioning by Claim docs](https://docs.aws.amazon.com/iot/latest/developerguide/provision-wo-cert.html)
- [Device Provisioning MQTT API](https://docs.aws.amazon.com/iot/latest/developerguide/fleet-provision-api.html)
- [Automated Fleet Provisioning by Claim sample](https://github.com/aws-samples/automated-iot-fleet-provisioning-by-claim)

---

### 1.2 Azure IoT Hub Device Provisioning Service (DPS)

**How it works**: DPS is a separate helper service from IoT Hub that provides zero-touch, just-in-time provisioning. Devices connect to the DPS endpoint with pre-configured credentials (X.509, TPM, or symmetric key). DPS validates against an enrollment list (individual or group), assigns the device to the correct IoT Hub, and returns the hub connection details + device ID. The device then connects directly to its assigned IoT Hub.

| Aspect | Detail |
|---|---|
| Bootstrap credential | X.509 cert (individual or group enrollment), TPM EKpub, or symmetric key derived from group key |
| Operational credential | The same bootstrap credential authenticates to the assigned IoT Hub post-provisioning (no cert exchange in basic flow; CSR-based issuance is an extension) |
| Claim → operational handover | DPS returns `assignedHub` + `deviceId`; device connects to IoT Hub directly |
| Tenant isolation | Enrollment groups map to specific IoT Hubs; custom allocation policies can distribute tenants across hubs |
| Claim prevention | Enrollment list check + optional reprovision policy |
| MQTT topics for DPS | `$dps/registrations/PUT/iotdps-register/?$rid={request_id}` and `$dps/registrations/GET/iotdps-get-operationstatus/?$rid={request_id}&operationId={operationId}` |

**Sources**:
- [Azure DPS Overview](https://learn.microsoft.com/en-us/azure/iot-dps/about-iot-dps)
- [DPS MQTT communication](https://learn.microsoft.com/en-us/azure/iot-dps/iot-mqtt-connect-to-iot-dps)
- [X.509 certificate issuance via ADR + DPS](https://github.com/MicrosoftDocs/azure-docs/blob/main/articles/iot-hub/concept-certificate-issuance.md)
- [Symmetric key enrollment groups](https://learn.microsoft.com/en-us/azure/iot-dps/how-to-legacy-device-symm-key)

---

### 1.3 ThingsBoard Claiming (Open-Source)

**How it works**: Devices are pre-provisioned under a tenant account. An end customer claims a device by presenting a **secret key** that the device generates (on-device UI/PIN) or that the tenant pre-sets as a server-side attribute (`claimingData`). The customer calls REST endpoint `POST /api/customer/device/{deviceName}/claim` with the secret, and ownership transfers from the tenant to the customer.

| Aspect | Detail |
|---|---|
| Bootstrap state | Device pre-created under tenant; `claimingAllowed` attribute = true |
| Claim credential | Time-limited secret key (default 24h) — device publishes via MQTT: `{"secretKey": "your-secret", "durationMs": 60000}` |
| Operational identity | Same device identity; ownership metadata changes on platform side only |
| Revocation | Unclaim via `DELETE /api/customer/device/{deviceName}/claim`; re-claiming requires re-enabling `claimingAllowed` |
| Double-claim prevention | After claiming succeeds, `claimingAllowed` attribute removed (unless globally enabled) |
| No cert exchange | Credential attestation does not change on the device; only ownership mapping changes server-side |

**Sources**:
- [ThingsBoard Claiming (PE)](https://thingsboard.io/docs/pe/user-guide/claiming/)
- [ThingsBoard MQTT Claiming API](https://thingsboard.io/docs/pe/reference/mqtt-api/claiming/)

---

### 1.4 Particle Claim Codes

**How it works**: A claim code (one-time-use token) is generated server-side via `POST /v1/products/{productIdOrSlug}/device_claims` authenticated with a customer's access token. The claim code is sent to the device (e.g., via a mobile app over the device's Wi-Fi AP). When the device connects to the Particle cloud, it presents the claim code, which links the device to the customer's account.

| Aspect | Detail |
|---|---|
| Claim credential | Server-generated one-time claim code; tied to customer identity |
| Operational identity | Device retains its existing Particle cloud identity; ownership mapping changes |
| Security model | Claim code requires OAuth customer credentials; safe to embed in mobile apps since scoped to claim-only |
| Offline claiming | Product devices can be claimed while offline via cloud API (during manufacturing) |
| Double-claim prevention | Device must be unclaimed before re-claiming; claimed status checked on connect |

**Sources**:
- [Particle Device Claiming docs](https://docs.particle.io/getting-started/cloud/device-claiming/)
- [Particle Authentication reference](https://docs.particle.io/reference/cloud-apis/authentication/)

---

### 1.5 IETF BRSKI (RFC 8995) — Zero-Touch Bootstrapping

**How it works**: The IETF standardized protocol for zero-touch device onboarding. Devices (pledges) ship with an IEEE 802.1AR **IDevID** (Initial Device Identifier) X.509 certificate from the manufacturer. On first boot, the device discovers a local registrar (via GRASP/mDNS proxy), presents a signed voucher-request that includes its serial number and IDevID. The registrar contacts the manufacturer's **MASA** (Manufacturer Authorized Signing Authority), which issues a signed **voucher** authorizing the domain to take ownership. The device imprints the domain's trust anchor, then enrolls a domain-specific **LDevID** (Local Device Identifier) via EST.

| Aspect | Detail |
|---|---|
| Bootstrap credential | IDevID — IEEE 802.1AR X.509 cert installed at manufacturing |
| Operational credential | LDevID — domain-signed X.509 cert obtained via EST after imprint |
| Claim token | Signed voucher (CMS or COSE) from MASA — cryptographically binds device serial to registrar |
| Revocation | MASA can refuse vouchers for compromised IDevIDs; domain CA can revoke LDevIDs |
| Double-claim prevention | MASA maintains audit log; registrar must prove ownership via IDevID chain + proximity |
| Offline variants | Nonceless vouchers for disconnected deployments; BRSKI-AE (RFC 9733) for alternative enrollment protocols |
| Constrained devices | cBRSKI (draft-ietf-anima-constrained-voucher) uses CBOR/COSE vouchers + CoAP/DTLS |
| Cloud variant | BRSKI-cloud (draft-ietf-anima-brski-cloud) adds "call-home" mechanism when no local infrastructure |

**Sources**:
- [RFC 8995: BRSKI](https://www.rfc-editor.org/rfc/rfc8995)
- [RFC 9733: BRSKI-AE](https://www.rfc-editor.org/rfc/rfc9733)
- [cBRSKI draft (constrained)](https://datatracker.ietf.org/doc/html/draft-ietf-anima-constrained-voucher-30)
- [BRSKI-cloud draft](https://datatracker.ietf.org/doc/html/draft-ietf-anima-brski-cloud)

---

### 1.6 SmartThings Direct-Connected Devices

**How it works**: Devices register with the SmartThings cloud via ED25519 key pairs. At manufacturing, a serial number + public key is generated (`keygen.py`) and registered in the SmartThings Console. An onboarding profile (`onboarding_config.json`) with the device type, ownership validation types (JUSTWORKS, BUTTON, PIN, QR), and product ID is embedded in the firmware. Ownership validation happens during the SmartThings app pairing flow (QR scan or manual code entry).

| Aspect | Detail |
|---|---|
| Bootstrap identity | ED25519 public key + serial number registered in Developer Workspace |
| Operational identity | Same ED25519 key pair; device authenticates mTLS with SmartThings cloud |
| Onboarding channel | QR code URL encodes `mnId`, `onboardingId`, and `serialNumber` |
| Security | Private key stored in secure STNV partition; public key pre-registered |

**Sources**:
- [SmartThings Device Registration](https://developer.smartthings.com/docs/devices/direct-connected/register-your-device)
- [SmartThings Device SDK Getting Started](https://github.com/SmartThingsCommunity/st-device-sdk-c/blob/main/doc/getting_started.md)

---

### 1.7 NXP EdgeLock 2GO Claiming

**How it works**: A claim code blob is injected into device flash during manufacturing. On first boot, the EdgeLock 2GO agent presents the claim code to the NXP service, which registers the device and provisions operational keys/certificates for cloud connectivity (AWS IoT / Azure IoT Hub).

| Aspect | Detail |
|---|---|
| Claim credential | Pre-generated claim code injected at factory |
| Operational credential | ECC key pairs + X.509 certs provisioned post-claim |
| Cloud targets | AWS IoT Core, Azure IoT Hub MQTT |
| Secure element | Claim code + private keys stored in hardware secure element |

**Source**: [NXP EdgeLock 2GO Agent](https://docs.mcuxpresso.nxp.com/mcuxsdk/latest/html/examples/el2go_examples/el2go_agent/el2go_agent_ns/readme.html)

---

## 2. mTLS Per-Device Certificate Issuance & Rotation

### 2.1 Bootstrap → Operational Certificate Handover

The industry consensus is a **hard credential switch**: the device must disconnect the bootstrap session and reconnect with the operational credential.

| Approach | Flow | MQTT details |
|---|---|---|
| AWS Fleet Provisioning | Connect with claim cert → `CreateKeysAndCertificate` → `RegisterThing` → disconnect → reconnect with new cert | Topics: `$aws/certificates/create/json`, `$aws/provisioning-templates/{name}/provision/json` |
| BRSKI + EST | mTLS with IDevID → obtain voucher → imprint domain trust anchor → CSR enrollment of LDevID → reconnect with LDevID | HTTPS (not MQTT) during enrollment; operational MQTT with LDevID |
| CSR-based (generic) | Device generates keypair locally, sends CSR over bootstrap connection → receives signed cert → stores it → reconnects | CSR sent as MQTT payload or via CoAP/HTTP; private key never leaves device |
| Server-side key generation (SKG) | Server generates keypair + cert, pushes both private key + cert to device | For constrained devices without local entropy; less secure — private key traverses network |

**Key principle**: The **private key of the permanent credential never crosses the network** when using CSR-based enrollment. AWS `CreateKeysAndCertificate` generates the keypair server-side and delivers the private key over TLS — acceptable when the bootstrap connection is itself mTLS-authenticated. SKG should be used only when the device lacks the ability to generate its own keypair.

### 2.2 Certificate Rotation Patterns

| Pattern | Trigger | Mechanism |
|---|---|---|
| Pre-expiry rotation | Device monitors cert expiry (e.g., daily check) | Re-run provisioning flow with `isRotation=True` flag; old cert deactivated after new one issued |
| Server-initiated rotation | Cloud publishes rotation command to device | Device subscribes to `$aws/things/{thingName}/jobs/*` (AWS IoT Jobs) or command topic; re-runs provisioning MQTT API |
| EST `simplereenroll` | Device connects to EST endpoint, presents existing LDevID | EST server returns renewed certificate; no bootstrap credential needed |

AWS Fleet Provisioning sample implements cert rotation via a Lambda that detects `cert_issuance` attribute age, publishes a rotation alert, and the device re-runs `run_provisioning(isRotation=True)`.

### 2.3 Revoking the Bootstrap Cert After Claim

**Critical security step**: The bootstrap/claim certificate must be **deactivated** after a device successfully claims to prevent reuse.

| Method | How |
|---|---|
| AWS IoT | Call `UpdateCertificate` to set status to `INACTIVE` (or `REVOKED` for compromised) for the claim certificate. This stops all future provisioning by that claim cert. |
| Azure DPS | Disable or remove the enrollment entry (individual or group). Existing provisioned devices are not affected. |
| Generic | Server-side: after claim completes, remove the device's bootstrap credential from the valid set. For shared claim certs, track which serial numbers have claimed and reject duplicate `RegisterThing` calls. |
| ThingsBoard | After claiming, `claimingAllowed` attribute is removed (unless globally enabled). Device cannot be re-claimed without explicit re-enable. |

**Protip**: For shared claim certificates (one cert per fleet), deactivation blocks all unclaimed devices in that fleet. Mitigations:
- Use one claim cert per batch (revocable per batch)
- Use Azure DPS **individual enrollments** with unique device credentials for per-device revocation
- Use BRSKI MASA audit logs — each voucher issuance creates an auditable record

**Source**: [AWS docs: "if you detect misuse, turn off the provisioning claim certificate"](https://docs.aws.amazon.com/iot/latest/developerguide/provision-wo-cert.html)

---

## 3. Config/Credential OTA Delivery Over MQTT

### 3.1 Delivery Strategies

| Strategy | How | Idempotency | Rollback |
|---|---|---|---|
| **Retained config message** | Cloud publishes retained message to `{deviceId}/config`. Device reads on connect. | Device stores `config_version` locally; ignores older versions. | Publish previous retained message to revert. |
| **Command topic** | Cloud publishes to `{tenantId}/{deviceId}/commands/config`. Device ACKs. | Device confirms with `config_version + checksum`; cloud retries on mismatch. | Cloud sends rollback command with prior config. |
| **Bootstrap → operational broker switch** | Device gets operational broker URL + creds via bootstrap topic. Disconnects bootstrap broker, connects operational broker. | Device switches only after validating operational broker connectivity; keeps bootstrap creds as fallback. | If operational connection fails, device reconnects to bootstrap broker and reports error. |
| **AWS IoT Jobs** | Cloud creates a job with config document targeted at thing. Device picks it up via MQTT Jobs topic. | Job execution ID ensures idempotency; device reports status. | Cloud can cancel job or push rollback job. |

### 3.2 Bootstrap → Operational Broker Switch (Full Handover)

This is the most thorough isolation pattern — the device physically switches MQTT brokers between bootstrap and operational phases.

```
Phase 1: Bootstrap
  Device ←→ Bootstrap Broker (shared, scoped)
    ↓ obtains {operational_broker_url, operational_credentials, group_id, topic_namespace}
Phase 2: Validate
  Device connects to operational broker (WITHOUT disconnecting bootstrap yet)
  Device subscribes to a test topic, publishes a "hello" message
  If success → proceed; if failure → stay on bootstrap, report error
Phase 3: Cutover
  Device disconnects bootstrap broker
  Device commits operational config to persistent storage
  Device operates exclusively on operational broker
```

**Idempotency**: The device should store the **operational config version hash** in persistent storage. On future boots:
- If operational config is valid (passes `connectivity_test`) → skip bootstrap
- If operational config is expired/missing → re-run bootstrap
- The bootstrap broker MUST reject already-provisioned devices (check `provisioned` flag server-side)

**Rollback**: If the operational broker connection fails after cutover, the device should have a watchdog:
1. Retry N times with backoff
2. If all retries fail → reboot into bootstrap mode using stored bootstrap credentials
3. Report the failure on a bootstrap "error" topic

---

## 4. Tenant/Topic-Namespace Migration Safety

### 4.1 Preventing Cross-Tenant Leakage

| Risk | Mitigation |
|---|---|
| Device A telemetry visible to Tenant B | Topic namespace scoped to `{tenantId}/{groupId}/{deviceId}/...`; broker ACLs enforce per-tenant prefix |
| Device A subscribes to Device B's commands | MQTT ACL (e.g., `authz` on EMQX/HiveMQ) restricts subscriptions to `{tenantId}/{deviceId}/#` |
| Re-assigned device reads old tenant data | On tenant reassignment, device gets new operational credentials + new topic prefix; old credentials revoked |

**Tenant isolation patterns**:

- **Topic prefix isolation**: Every topic is prefixed with `tenant/{tenantId}/{deviceId}/`. ACLs enforce read/write per prefix.
- **Separate brokers per tenant** (deployment stamps pattern): Each tenant gets its own MQTT broker/namespace. DPS custom allocation policies can route to the correct hub.
- **MQTT v5 user property** (RobustMQ): Tenant ID passed in CONNECT packet's user property: `tenant: acme`. Broker isolates sessions per tenant. Source: [RobustMQ Multi-Tenancy](https://robustmq.com/en/RobustMQ-MQTT/MultiTenant)
- **Cumulocity device isolation**: Each client gets its own private topic space; microservices explicitly route messages between clients. Source: [Cumulocity device isolation](https://community.cumulocity.com/t/august-7-2025-mqtt-service-device-isolation-is-enabled-by-default/12561)

### 4.2 Double-Claim Prevention

| Pattern | Implemented By |
|---|---|
| **Server-side claim flag**: Device has a `claimed: true` attribute. `RegisterThing` fails if already claimed. | AWS IoT (provisioning template + Lambda hook); ThingsBoard (claimingAllowed attribute) |
| **Enrollment list check**: DPS checks enrollment record. Device ID must not already be registered in target IoT Hub. | Azure DPS |
| **MASA audit log**: Each voucher issuance is logged. Second voucher for same serial number can be refused. | BRSKI (RFC 8995 §5.7) |
| **Claim code TTL**: Code expires after N minutes; server invalidates after single use. | Particle, ThingsBoard (durationMs), AWS IoT (5-min temp cert) |
| **Ownership token expiry**: `certificateOwnershipToken` expires in 1 hour; device cannot complete `RegisterThing` if token invalid. | AWS IoT |

### 4.3 Ownership Proof

| Proof Method | Strength | Examples |
|---|---|---|
| Physical possession (proximity) | Low (relies on LAN) | BRSKI link-local IPv6 proximity; Particle Wi-Fi AP setup |
| Pre-registered public key | High (cryptographic) | SmartThings (ED25519 at factory); BRSKI (IDevID) |
| Secret key / claim code display | Medium (visual/out-of-band) | ThingsBoard device-side PIN; light bulb blinking pattern |
| Manufacturer sales record | Highest (legal + cryptographic) | BRSKI MASA with sales channel integration |
| QR code on device/package | Medium (copyable but tamper-evident) | SmartThings, Tuya Matter QR; Particle |

---

## 5. Security: Preventing One User Claiming Another's Board

### 5.1 Threat Model

| Attack | Impact | Mitigation |
|---|---|---|
| **Pre-claim hijack**: Attacker claims a device before legitimate owner | Attacker gains control of the device | Claim code TTL; single-use tokens; device must be unclaimed first |
| **Re-claim hijack**: Attacker re-claims an already-owned device | Ownership transfer to attacker | Server rejects claim if device already claimed; requires explicit unclaim |
| **Bootstrap credential theft**: Attacker extracts shared claim cert from device firmware | Attacker provisions a rogue device | Shared certs = weak; use per-device identities; deactivate compromised claim certs |
| **MASA spoofing**: Attacker runs a fake MASA | Attacker issues vouchers for rogue registrar | IDevID contains trusted MASA URL; DNS + TLS + certificate pinning |
| **Replay of provisioning request**: Attacker replays a captured `RegisterThing` | Duplicate registration | `certificateOwnershipToken` one-time use + 1h expiry; nonce in each request |

### 5.2 Claim Authorization & Audit

| Control | Detail |
|---|---|
| **AuthZ for claim initiation** | Only authenticated users with `claim:write` permission can claim. Particle uses OAuth customer tokens; ThingsBoard uses JWT per customer. |
| **Audit log of claims** | Record `{device_id, claimed_by, claimed_at, method}`. AWS CloudWatch, Azure Monitor, ThingsBoard Audit Log. |
| **Rate-limiting claims** | Throttle claim attempts per user/IP to prevent brute-force. |
| **Pre-provisioning hooks** | Lambda function that approves/denies provisioning based on custom logic (serial number whitelist, geolocation, customer account matching). AWS IoT supports this natively. |
| **MASA audit (BRSKI)** | MASA maintains ownership tracking log. Registrar can query it to verify device hasn't been previously claimed. |

**Source**: [AWS IoT pre-provisioning hooks](https://docs.aws.amazon.com/iot/latest/developerguide/provision-wo-cert.html#hooks-cli-instruc)

---

## 6. Recommendations

### Tier 1: Recommended Architecture (Greenfield)

Adopt a **two-phase bootstrap + CSR-based mTLS** pattern modelled on AWS IoT Fleet Provisioning by Claim:

```
┌─────────────────────────────────────────────────┐
│ Phase 1: Manufacturing                          │
│   • Establish a device CA / CA hierarchy         │
│   • Issue PER-DEVICE bootstrap X.509 certs       │
│     (or one-time claim codes for constrained)    │
│   • Burn cert + private key into secure element  │
│   • Pre-register device identity (serial, pubkey)│
│     in cloud enrollment database                 │
└─────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────┐
│ Phase 2: First Boot (Bootstrap Broker)           │
│   • Device connects using bootstrap credential   │
│   • Subscribe to provisioning response topics    │
│   • Device generates local keypair                │
│   • Device sends CSR over MQTT bootstrap topic   │
│   • Cloud signs CSR → returns per-tenant cert    │
│   • Device receives operational config           │
│     {broker_url, tenant_id, group_id, namespace} │
│   • Bootstrap credential deactivated server-side │
└─────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────┐
│ Phase 3: Validation & Cutover                    │
│   • Device connects to operational broker        │
│     (WITHOUT dropping bootstrap connection)      │
│   • Published "hello" telemetry on test topic    │
│   • If success → persist config, disconnect      │
│     bootstrap, continue on operational broker    │
│   • If fail → report error on bootstrap topic,   │
│     retry with exponential backoff               │
└─────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────┐
│ Phase 4: Operational Lifecycle                   │
│   • mTLS with per-tenant device cert             │
│   • Topic namespace: tenant/{id}/device/{id}/... │
│   • ACLs enforce strict prefix isolation         │
│   • Cert rotation: re-CSR before expiry          │
│     (e.g., at 70% of cert lifetime)              │
│   • Watchdog: if operational broker unreachable  │
│     after N retries → fall back to bootstrap     │
└─────────────────────────────────────────────────┘
```

### Tier 2: Specific Technology Choices

| Decision | Recommended | Rationale |
|---|---|---|
| Bootstrap credential | Per-device X.509 (or symmetric for constrained) | Shared claim certs are a single point of failure — compromise stops all future provisioning |
| Operational credential | CSR-enrolled X.509 (private key generated on device) | Private key never leaves device. AWS `CreateKeysAndCertificate` if device can't generate |
| Certificate rotation | Pre-expiry via CSR (re-enroll), with grace period | Avoids connection drops. Set grace window = 2× expected rotation latency |
| Bootstrap cert revocation | Deactivate after successful claim; monitor for misuse via CloudWatch/Metrics | Block replay of provisioning flow |
| Tenant isolation | Topic prefix `{tenantId}/{deviceId}/` + broker ACLs | Simple, proven. MQTT v5 user properties for multi-tenant broker |
| Double-claim prevention | Server-side `claimed` flag + claim token TTL + ownership token | Defense in depth: any one control failing still blocks double-claim |
| Claim authorization | Signed JWT token from platform API with claim:write scope | Standard OAuth2 pattern; easy to audit |
| Audit | Log every claim attempt (success + failure) with device_id, claimant, timestamp | Essential for incident response; feed into SIEM |

### Tier 3: Implementation Approach for Your System

1. **Bootstrap MQTT broker** — dedicated, isolated, runs only provisioning topics (`$provisioning/{serial}/...`).
2. **Provisioning Lambda/service** — receives CSR from device, validates serial against enrollment DB, signs cert with tenant-specific CA, returns cert + config.
3. **Operational MQTT broker** — main broker with tenant-scoped ACLs. Devices join with per-tenant certs.
4. **Device firmware state machine**:
   - `UNPROVISIONED` → connect bootstrap → send CSR → get config
   - `VALIDATING` → probe operational broker → pass time T
   - `OPERATIONAL` → persist config → reconnect with new cert
   - `FALLBACK` → on operational broker failure → reconnect bootstrap → report error
5. **Config payload** (delivered over MQTT retained message or in provisioning response):
   ```json
   {
     "config_version": 1,
     "operational_broker_url": "mqtts://broker.tenant-abc.example.com:8883",
     "operational_cert_pem": "...",
     "tenant_id": "tenant-abc",
     "group_id": "factory-line-3",
     "topic_namespace": "tenant-abc/device-xyz/",
     "telemetry_interval_s": 300
   }
   ```
6. **Idempotency**: Store config_version + SHA256(operational_cert) in NVRAM. On boot, if matches, skip provisioning.
7. **Rollback**: If operational connection fails, device should have a preset timeout (e.g., 30s) before triggering fallback.

---

## References

1. [AWS IoT Fleet Provisioning by Claim](https://docs.aws.amazon.com/iot/latest/developerguide/provision-wo-cert.html)
2. [AWS IoT Device Provisioning MQTT API](https://docs.aws.amazon.com/iot/latest/developerguide/fleet-provision-api.html)
3. [AWS Fleet Provisioning by Claim Sample](https://github.com/aws-samples/automated-iot-fleet-provisioning-by-claim)
4. [Azure DPS Overview](https://learn.microsoft.com/en-us/azure/iot-dps/about-iot-dps)
5. [Azure DPS MQTT Protocol](https://learn.microsoft.com/en-us/azure/iot-dps/iot-mqtt-connect-to-iot-dps)
6. [Azure DPS Symmetric Key Enrollment](https://learn.microsoft.com/en-us/azure/iot-dps/how-to-legacy-device-symm-key)
7. [Azure Device Certificate Issuance (ADR + DPS)](https://github.com/MicrosoftDocs/azure-docs/blob/main/articles/iot-hub/concept-certificate-issuance.md)
8. [ThingsBoard Device Claiming](https://thingsboard.io/docs/pe/user-guide/claiming/)
9. [ThingsBoard MQTT Claiming API](https://thingsboard.io/docs/pe/reference/mqtt-api/claiming/)
10. [Particle Device Claiming](https://docs.particle.io/getting-started/cloud/device-claiming/)
11. [Particle Auth & Claim Codes](https://docs.particle.io/reference/cloud-apis/authentication/)
12. [RFC 8995: BRSKI (Bootstrapping Remote Secure Key Infrastructure)](https://www.rfc-editor.org/rfc/rfc8995)
13. [RFC 9733: BRSKI-AE (Alternative Enrollment)](https://www.rfc-editor.org/rfc/rfc9733)
14. [cBRSKI (Constrained BRSKI) — draft-ietf-anima-constrained-voucher-30](https://datatracker.ietf.org/doc/html/draft-ietf-anima-constrained-voucher-30)
15. [BRSKI-cloud (call-home) — draft-ietf-anima-brski-cloud](https://datatracker.ietf.org/doc/html/draft-ietf-anima-brski-cloud)
16. [SmartThings Device Registration](https://developer.smartthings.com/docs/devices/direct-connected/register-your-device)
17. [SmartThings Device SDK — getting_started.md](https://github.com/SmartThingsCommunity/st-device-sdk-c/blob/main/doc/getting_started.md)
18. [NXP EdgeLock 2GO Agent — claim code provisioning](https://docs.mcuxpresso.nxp.com/mcuxsdk/latest/html/examples/el2go_examples/el2go_agent/el2go_agent_ns/readme.html)
19. [RobustMQ Multi-Tenancy](https://robustmq.com/en/RobustMQ-MQTT/MultiTenant)
20. [Cumulocity MQTT Device Isolation](https://community.cumulocity.com/t/august-7-2025-mqtt-service-device-isolation-is-enabled-by-default/12561)
21. [Azure IoT Hub Multitenant Architecture](https://github.com/microsoftdocs/architecture-center/blob/main/docs/guide/multitenant/approaches/iot.md)
22. [MQTT Device Provisioning Security — Sachith Dassanayake](https://www.sachith.co.uk/mqtt-and-device-provisioning-security-pitfalls-fixes-practical-guide-mar-24-2026/)
23. [EST Server for IoT Zero-Touch Provisioning (AWS Sample)](https://github.com/aws-samples/est-server-for-iot-zero-touch-provisioning)
24. [Azure IoT Edge EST Authentication](https://github.com/Azure/iotedge/blob/main/edgelet/doc/est.md)
25. [MASA Considerations for BRSKI — draft-ietf-anima-masa-considerations](https://datatracker.ietf.org/doc/draft-ietf-anima-masa-considerations/)
26. [Tuya Developer: Configure Pairing Guide](https://developer.tuya.com/en/docs/iot/network?id=K93ixswusxyea)

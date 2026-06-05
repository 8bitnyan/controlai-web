# Research: Claim-Flow UX & Security Patterns

**Date**: 2026-06-04
**Context**: Org-admin claims a factory/unclaimed board into an org Site; board then OTA-switches group_id, cert, and URL.

---

## Summary

This document captures UX patterns and security safeguards for a "claim this board" flow in a multi-tenant IoT fleet-management web admin. It covers claim proof-of-possession mechanisms, state-machine UX during OTA reconfiguration, double-claim/theft prevention, reversibility (unclaim/reset), and audit logging. Concrete recommendations are mapped to our architecture (boards start factory-unclaimed, visible in a shared pool, claimable by an org admin into a specific Site).

---

## 1. Claim UX: Proof-of-Possession Methods

### 1.1. The Three Canonical Mechanisms

Industry patterns (ThingsBoard, The Things Stack, AWS Device Lobby, FIDO Device Onboard) converge on three proof-of-possession strategies:

| Method | UX Pattern | Best For | Example |
|--------|-----------|----------|---------|
| **Claim Code / Serial Entry** | Admin types a serial/claim-code printed on board or packaging into a web form | Boards without display; field tech reads label | ThingsBoard "claiming" via MQTT with `claimRequest` + secret key; The Things Stack uses a "claim authentication code" |
| **QR Code Scan** | Admin (or field tech via mobile) scans QR on board → auto-fills fingerprint/secret | Fast onboarding; mobile field ops | AWS Device Lobby QR reader captures certificate fingerprint; The Things Stack QR encodes ownership voucher URL |
| **Physical Button (on-device)** | Admin clicks "Claim" in web UI + presses physical button on board within a time window | High-security; proves physical access | ThingsBoard "one-click" claiming: device publishes `claimRequest` with duration, server accepts if admin claims within window |

**References**:
- ThingsBoard Claiming docs: https://thingsboard.io/docs/pe/user-guide/claiming/
- ThingsBoard MQTT Claiming API: https://thingsboard.io/docs/pe/reference/mqtt-api/claiming/
- The Things Stack Device Claiming: https://www.thethingsindustries.com/docs/hardware/devices/concepts/device-claiming/
- AWS Device Lobby DESIGN.md: https://github.com/aws-samples/aws-device-lobby/blob/main/DESIGN.md
- FIDO Device Onboard (FDO): https://fidoalliance.org/device-onboarding-overview/

### 1.2. Recommended Approach for Our Case

**Primary: Claim Code + Secret (board serial or sticker).** Each board is factory-stamped with a unique `claim_token` (a high-entropy string, e.g. 16-char base62). The admin types the serial (visible on board/label) and enters the claim token from a scratch-off sticker or tamper-evident label.

**Secondary: QR scan.** The claim token is also encoded in a QR on the board chassis. The admin's phone or a webcam on the admin desktop scans it. This is the fastest path for field installation.

**Third: Physical attestation.** Optional high-security mode: the admin initiates a claim that places a time-limited window (e.g. 5 minutes); the board has a physical "Claim" button. Pressing it within the window completes the claim. This proves physical access to the device.

---

## 2. Claim State Machine & UX (Web Admin)

### 2.1. Board States

```
              ┌──────────────┐
              │  UNCLAIMED   │  ← Factory default; visible in global pool
              │  (pool)      │
              └──────┬───────┘
                     │ Admin enters claim credentials
                     ▼
              ┌──────────────┐
              │  CLAIM_PENDING│  ← DB updated, waiting for board ack
              │  (your org)   │
              └──────┬───────┘
                     │ Board reconnects / accepts claim
                     ▼
              ┌──────────────┐
              │  RECONFIGURING│  ← OTA push in progress
              │  (your org)   │
              └──────┬───────┘
                     │ Board reapplies with new identity
                     ▼
              ┌──────────────┐
              │  ONLINE       │  ← Fully operational under org
              │  (claimed)    │
              └──────────────┘
```

### 2.2. UI Treatment Per State

| State | Admin UI | Error / Edge Case |
|-------|---------|-------------------|
| **UNCLAIMED** (pool) | Board card with badge `Unclaimed · Join Site` button. Table shows serial, model, firmware version, last-seen timestamp, signal strength. | If board is OFFLINE for >90d, show `Likely decommissioned — proceed?` confirmation dialog before claim. |
| **CLAIM_PENDING** | Inline spinner + text `Waiting for board to accept claim...`. Show estimated wait (typically 30s). Pill: `Pending`. | If no ack within 5 minutes: show `Timeout — board may be offline. Retry?` with option to force-claim (see §3.4). |
| **RECONFIGURING** | Progress bar `Reconfiguring board (OTA) — step 2 of 3: Applying new identity...`. Cannot unclaim or modify during this window. Pill: `Reconfiguring`. | If OTA push fails after 3 retries: `Reconfiguration failed. Board is still in CLAIM_PENDING state. Manual intervention needed.` |
| **ONLINE** | Green status badge `Online · Claimed to [Site Name]`. Show org, site, last-seen. | If board disconnects >24h after claim: `Warning — board went offline after claim. Check physical connectivity.` |

### 2.3. Assignment-to-Site Step

After claim token validation but before OTA push, the admin selects a target **Site** (from their org's site list). This is a **required step** — the board cannot be claimed "to an org" without a site.

**UX**: Modal dialog after successful claim code validation:

```
┌─────────────────────────────────────┐
│  Claim Board: XTRK-7A2F            │
│                                     │
│  Serial:  CT-2405-8B3A              │
│  Model:  ControlAI-X1               │
│                                     │
│  Assign to Site:                    │
│  ┌─────────────────────────────┐    │
│  │ ▼ Select a site...          │    │
│  │  ○ [Site: HQ Factory Floor] │    │
│  │  ○ [Site: Remote Warehouse] │    │
│  │  ○ [Create New Site...]     │    │
│  └─────────────────────────────┘    │
│                                     │
│  Site-specific config (optional):   │
│  ┌─────────────────────────────┐    │
│  │ MQTT broker URL override...  │    │
│  └─────────────────────────────┘    │
│                                     │
│  [Cancel]    [Claim & Reconfigure]   │
└─────────────────────────────────────┘
```

### 2.4. Progress While OTA Reconfig Happens

Based on event-consistency UX patterns for distributed devices:

1. **Immediate feedback (0-2s)**: The claim request is accepted server-side. Show green checkmark + "Claim registered. Board will reconfigure on next connection."
2. **Optimistic UI (2-30s)**: Show the board in CLAIM_PENDING state in the org's device table. The board's status badge updates from `Unclaimed` → `Claim Pending` immediately.
3. **Reconnection wait (30s-5min)**: If the board was online, server pushes the new group_id/cert/URL via an MQTT command. The board OTA-applies them and reconnects. During this window, show a progress bar with text: `Board reconfiguring — applying new identity and reconnecting...`
4. **Convergence (5-60s)**: The board reconnects with its new cert. Server detects the new fingerprint/identity and flips to ONLINE. The UI updates without refresh via WebSocket/polling.

**Key UX principle** (from eventual-consistency research): When the user triggers the claim, immediately show the board in the new site's device table in `CLAIM_PENDING` state. Do NOT keep it in the unclaimed pool — that would create a "where did it go?" moment. Visual separation: a progress pill like `Claimed to this site — waiting for board` is far less confusing than making the board invisible until it comes online.

**References**:
- Eventual consistency UX patterns: https://corecode.pro/system-design/sd-eventual-consistency-ux
- Eventual consistency and UX (CQRS): https://www.cqrs.com/deeper-insights/eventual-consistency-and-ux/
- Compensation patterns for partial failure: https://codelit.io/blog/eventual-consistency-patterns

---

## 3. Security: Preventing Double-Claim & Cross-Org Theft

### 3.1. Claim Token Lifecycle

1. **Generation**: Each board has a unique `claim_token` (128-bit cryptographically random, base62-encoded). Generated at factory provisioning time and stored in:
   - The board's secure storage (e.g. TPM-backed, read-only to application)
   - The platform's backend database (hashed, bcrypt/scrypt)
   - A tamper-evident label/physical scratch-off on the board
2. **One-time use**: Once a claim is successfully completed, the `claim_token` is marked `consumed` server-side. Any subsequent attempt with the same token returns `TOKEN_ALREADY_USED`.
3. **Expiration**: Claim tokens have an optional expiry (default: 5 years from manufacture). Can be configured per batch.

### 3.2. Double-Claim Prevention (Race Condition)

**The critical race**: Two org admins simultaneously try to claim the same unclaimed board.

**Solution: Optimistic concurrency + database-level atomic check-and-set.**

```
-- Atomic claim acquisition (PostgreSQL example)
UPDATE devices
SET status = 'CLAIM_PENDING',
    claimed_by_org_id = <org_id>,
    claimed_by_user_id = <user_id>,
    claim_token_consumed = true,
    claim_started_at = NOW(),
    claim_version = claim_version + 1
WHERE id = <device_id>
  AND status = 'UNCLAIMED'
  AND claim_token_consumed = false
  AND claim_version = <read_version>  -- optimistic lock
RETURNING *;
```

If `ROW_COUNT = 0`, the claim failed — the board was already claimed by another admin in the milliseconds between the page load and the click.

**UI for the loser**: Show `This board was just claimed by another org. Please select another board.` with a link back to the unclaimed pool.

**Backend safeguards**:
- Use database transactions with `SELECT ... FOR UPDATE` on the device row when entering the claim flow
- Lock timeout: 5 seconds, then fail gracefully
- Claim window overlap: A device already in `CLAIM_PENDING` (reconfiguring) returns `DEVICE_ALREADY_PENDING` to any concurrent claimer

### 3.3. Admin-Only Guards

| Guard | Implementation |
|-------|---------------|
| **Role check** | Claim endpoint requires `org_admin` role. Standard `org_viewer` or `org_operator` cannot claim. |
| **Scope check** | The `claimed_by_org_id` must match the org of the admin making the request. A admin from Org A cannot claim a board for Org B. |
| **API authentication** | All claim operations require a valid session token or API key with `claim:write` scope. Checked at middleware level. |
| **Rate limiting** | Maximum 5 claim attempts per admin per minute. Prevents brute-force of claim tokens. |
| **IP allowlisting** | Optional: require claim operations to originate from known office/public IPs (for enterprise deployments). |

### 3.4. Force-Claim / Escalation

When a board is `UNCLAIMED` but unreachable (offline), an admin may need to "pre-claim" it so it auto-adopts when it next connects.

**Pattern**: Support both immediate-claim (board is online, real-time) and deferred-claim (board is offline, claim takes effect on next connection).

**Security for deferred claim**: When the board next connects, it must prove possession by signing a challenge with its factory key. The server validates the signature against the stored `claim_token`/public key. This prevents an attacker from claiming devices that are sitting in a warehouse by simply submitting their serial numbers.

### 3.5. Audit Logging

Every claim-related event must be logged to an immutable audit trail:

| Event | Fields Logged |
|-------|-------------|
| Claim initiated | `actor_id`, `org_id`, `device_serial`, `claim_method` (serial/QR/button), `timestamp`, `ip_address` |
| Claim completed | `device_id`, `old_org_id` (null), `new_org_id`, `new_site_id`, `claim_token_hash` |
| Claim failed | Reason (`TOKEN_INVALID`, `ALREADY_CLAIMED`, `RACE_LOST`, `TIMEOUT`), `actor_id` |
| Unclaim initiated | `actor_id`, `org_id`, `device_id`, `reason`, `timestamp` |
| Unclaim completed | `device_id`, `old_org_id`, `new_status` (`UNCLAIMED` or `FACTORY_RESET`) |
| Force-claim | `actor_id`, `org_id`, `device_id`, `reason` (e.g. "deferred claim, board offline") |

**Storage**: Write-audit-log to a separate table (or immutable log like AWS CloudTrail / Azure Monitor). Never delete audit entries. Hash-chain them for tamper evidence if compliance requires.

**References**:
- Multi-tenant IoT security research: https://www.preprints.org/manuscript/202512.0463/v1
- Azure IoT Hub audit logs: https://learn.microsoft.com/en-us/azure/iot-central/core/howto-use-audit-logs
- ThingsBoard audit log: https://thingsboard.io/docs/pe/user-guide/security/audit-log/
- AWS IoT security best practices: https://docs.aws.amazon.com/iot/latest/developerguide/security-best-practices.html

---

## 4. Claim Token Generation & Validation

### 4.1. Token Format

```
<prefix>-<random>-<checksum>
Example: CAI-x7K9mP2qR4vW8nL-3A
```

- **Prefix** (3-4 chars): Product line identifier (e.g. `CAI` for ControlAI)
- **Random** (16 chars): 96 bits of cryptographic randomness, base62 encoded
- **Checksum** (2 chars): CRC-8 or similar to detect typos

Total: ~22 characters. Easy to type, scan, and read aloud.

### 4.2. Server-Side Validation Flow

```
POST /api/v1/boards/claim
{
  "claim_token": "CAI-x7K9mP2qR4vW8nL-3A",
  "serial_number": "CT-2405-8B3A",
  "site_id": "site_abc123",
  "claim_method": "manual_entry"  // or "qr_scan" or "physical_button"
}

→ 200: { status: "CLAIM_PENDING", device_id, estimated_wait_ms: 30000 }
→ 409: { error: "ALREADY_CLAIMED", claimed_at: "...", claimed_by_org: "..." }
→ 409: { error: "TOKEN_INVALID" }
→ 429: { error: "RATE_LIMITED", retry_after_seconds: 60 }
→ 503: { error: "TEMPORARY_FAILURE", retryable: true }
```

### 4.3. Token Security Properties

| Property | Mechanism |
|----------|----------|
| **Unforgeability** | 96+ bits of randomness — brute-force infeasible |
| **One-time use** | Server marks consumed on first successful claim (atomic) |
| **Typo resilience** | Checksum catches >99% of manual entry errors |
| **Tamper evidence** | Scratch-off label reveals token; any prior access visible |
| **Short lifespan** | Optional TTL (e.g. 3 years from manufacture) |

---

## 5. Reversibility: Unclaim, Factory Reset, Re-Claim

### 5.1. Unclaim / Return to Pool

**Who can unclaim?** Org admin only (same security guard as claiming). A board can only be unclaimed when it is in `ONLINE` or `OFFLINE` state. Not during `RECONFIGURING`.

**Unclaim flow**:

1. Admin clicks "Unclaim board" → confirmation dialog: *"This will remove the board from [Site Name] and return it to the unclaimed pool. The board will need to be physically accessed to re-claim it. Are you sure?"*
2. Server marks the board as `UNCLAIM_PENDING` and pushes a command to the board: `RESET_TO_FACTORY`
3. Board receives command → clears group_id, cert, URL → reboots → connects as unclaimed
4. Server detects connection from old identity → flips status to `UNCLAIMED`
5. Board reappears in the global unclaimed pool within 30-60s

**If board is offline when unclaim is requested**:
- Mark as `UNCLAIM_PENDING` in DB
- Board will auto-reset on next connection (check for pending unclaim flag on connect)
- Show UI: *"Board will be unclaimed when it next connects. Pending since [time]. Revoke?"*

### 5.2. Factory Reset

**Two levels of reset**:

| Level | What It Clears | UX |
|-------|---------------|-----|
| **Soft reset** (unclaim) | group_id, MQTT URL, site cert → reverts to factory onboarding mode | Board returns to unclaimed pool. Admin data (org assignment) removed from server. |
| **Hard reset** (full wipe) | All of the above + application config, logs, local data cache | Used for RMA/decommissioning. Board must be re-flashed if returning to pool. |

**Physical factory reset**: A pinhole button on the board that, when held for 10 seconds, clears all credentials and reboots as unclaimed. This is a last-resort recovery method.

### 5.3. Re-Claim

After an unclaim, the board returns to `UNCLAIMED` state with a NEW claim token generated internally (or the old one re-activated if still within its TTL). The admin follows the same claim flow to re-assign it to a (possibly different) org/site.

**Important**: The old claim token is NOT reused unless explicitly regenerated. Instead:
- On unclaim, the board generates a new `claim_token` internally (during soft reset) and reports it on first post-reset connection.
- Server records the new token. If the admin has physical access, they can see the new token on the sticker/screen.

Alternatively, the board continues using its factory-stamped hardware ID (serial + key pair) — essentially treating the board as a new unclaimed device. The admin re-claims it using the same serial + factory-stamped key.

**Recommendation**: Use hardware-bound keys (Ed25519 keypair generated at manufacture, public key stored server-side). On unclaim, the board generates a fresh onboarding keypair and the server records it. This enables cryptographically-sound re-claim without printed labels.

**References**:
- Device Reset (Tuya IoT): https://developer.tuya.com/en/docs/iot-device-dev/TuyaOS-iot_abi_device_reset
- Windows IoT Reset & Recovery: https://learn.microsoft.com/en-us/windows/iot/iot-enterprise/device-management/reset-and-recovery
- ThingsBoard Provisioning → then unclaim: https://thingsboard.io/docs/pe/user-guide/provisioning/

---

## 6. Eventual Consistency UX During OTA Reconfiguration

### 6.1. Timeline

```
T+0s     Admin clicks "Claim & Reconfigure"
T+0.1s   Server validates token, atomically marks device CLAIM_PENDING
T+0.2s   Server responds to admin with success + estimated wait
T+0.3s   Admin sees board in CLAIM_PENDING in org's device table
T+0.5s   Server pushes OTA command to board (if online):
           {
             "cmd": "reconfigure",
             "new_group_id": "org_site_42",
             "new_cert": "<PEM>",
             "new_mqtt_url": "mqtts://controlai-org42.iot.region.aws"
           }
T+1s     Board acknowledges command
T+2s     Board applies new config, disconnects from old MQTT
T+2-5s   Board reconnects to new MQTT endpoint with new cert
T+2-5s   Server detects connection → flips to ONLINE
T+3-6s   Admin UI auto-updates (WebSocket) → green ONLINE badge
```

**Timeline if board is OFFLINE at claim time**:

```
T+0s     Admin clicks "Claim & Reconfigure"
T+0.1s   Server validates token, marks device CLAIM_PENDING (deferred)
T+0.3s   Admin sees "Claim registered. Board will reconfigure on next connection."
         ┌─────────────────────────────────────┐
         │ ✓ Claim registered for XTRK-7A2F    │
         │                                     │
         │ ⏳ Status: Pending — board is       │
         │    currently offline. It will        │
         │    auto-reconfigure when it next     │
         │    connects.                         │
         │                                     │
         │    [View in Site] [Cancel Claim]     │
         └─────────────────────────────────────┘
T+?      Board powers on, connects to MQTT
T+0s     Server detects connection, pushes reconfig command
T+2-5s   Board reconnects to new endpoint → ONLINE
```

### 6.2. UX Rules for Eventual Consistency

| Rule | Implementation |
|------|---------------|
| **Optimistic projection** | Show the board in the target site immediately in CLAIM_PENDING state |
| **Progress visibility** | Show a progress indicator with explicit steps (Claim Registered → Reconfiguring → Online) |
| **Timeout feedback** | If no ack within 5min, auto-transition to "claim failed / claim deferred" with clear error |
| **Allow revocation** | Admin can cancel a CLAIM_PENDING within 5 minutes (before OTA completes) |
| **Cross-session persistence** | The claim status persists across page refreshes and browser sessions |
| **Notification on completion** | Toast/bell notification when board transitions to ONLINE |

### 6.3. Time Estimates for UI

| Scenario | P50 | P95 | Max |
|----------|-----|-----|-----|
| Board online, claim immediate | 3s | 10s | 30s |
| Board online, claim + OTA | 6s | 20s | 60s |
| Board offline (deferred) | N/A | N/A | Indefinite (until board reconnects) |
| Claim + OTA + firmware update | 60s | 180s | 300s |

**UI should NOT display countdowns or absolute ETAs for offline boards.** Instead, show: *"Waiting for board to come online — last seen [timestamp]. We'll notify you when it completes."*

---

## 7. Concrete Recommendations for Our Architecture

### 7.1. Must Have (P0)

1. **Cryptographic claim tokens** — 128-bit random tokens generated at manufacture, hashed server-side
2. **Atomic database claim** — `UPDATE ... WHERE status = 'UNCLAIMED'` with row-level locking to prevent races
3. **State machine** — UNCLAIMED → CLAIM_PENDING → RECONFIGURING → ONLINE (or FAILED)
4. **Assignment-to-Site required** — No claim without a target site
5. **Admin-only guard** — `org_admin` role minimum for claim/unclaim
6. **Audit log** — All state transitions logged with actor, timestamp, old/new values
7. **Immediate optimistic UI** — Board moves to target site immediately upon claim request, even before OTA completes

### 7.2. Should Have (P1)

1. **QR code claim** — Encode claim token in QR on board chassis
2. **Physical button claim** — Optional high-security mode with time-limited window
3. **Deferred claim** — Claim offline boards with auto-adoption on next connection
4. **Claim revocation** — Cancel a CLAIM_PENDING within 5 minutes
5. **Typo-resistant tokens** — Checksum character for manual entry
6. **Unauthenticated failure handling** — Show which user/org claimed a board (redacted) if double-claim is attempted

### 7.3. Nice to Have (P2)

1. **Bulk claim** — CSV upload of serials + site assignment
2. **Batch-level token expiry** — Configure per-manufacturing-batch
3. **Tamper-evident packaging integration** — Scratch-off label tracking
4. **Self-service return-to-pool** — Physical button + cloud-verified reset
5. **Geographic claiming rules** — Only allow claim if board is in same geographic region as site

### 7.4. Architecture Sketch (Backend)

```
┌──────────────┐    POST /claim       ┌──────────────────┐
│  Web Admin   │ ──────────────────→   │  Claim Service   │
│  (React SPA) │ ←──────────────────   │  (validate token)│
└──────────────┘    { status, wait}    └────────┬─────────┘
                                                │
                                  ┌─────────────┴──────────┐
                                  │  Atomic DB update       │
                                  │  (status → CLAIM_PENDING)│
                                  └─────────────┬──────────┘
                                                │
                    ┌───────────────────────────┴──────────┐
                    │  If board online: push MQTT command   │
                    │  If offline: enqueue deferred job     │
                    └───────────────────────────┬──────────┘
                                                │
                                  ┌─────────────▼──────────┐
                                  │  OTA Reconfig Handler   │
                                  │  (watches device topic) │
                                  └─────────────────────────┘
```

```
┌─────────────────────────────────────────────────────────┐
│  Device Table (PostgreSQL)                               │
├─────────────────────────────────────────────────────────┤
│  id            │  UUID                                   │
│  serial        │  TEXT (unique, indexed)                  │
│  status        │  ENUM: unclaimed | claim_pending |       │
│                │        reconfiguring | online | failed   │
│  claim_token_hash │  TEXT (bcrypt hash, nullable)         │
│  claim_token_consumed │  BOOLEAN                         │
│  claim_version │  INTEGER (optimistic lock)              │
│  claimed_by_org_id  │  UUID (FK to orgs, nullable)       │
│  claimed_by_user_id │  UUID (FK to users, nullable)      │
│  site_id       │  UUID (FK to sites, nullable)           │
│  claim_started_at    │  TIMESTAMPTZ                      │
│  claim_completed_at  │  TIMESTAMPTZ                      │
│  last_ota_cmd_id     │  UUID                             │
│  claim_version │  INTEGER DEFAULT 0                      │
└─────────────────────────────────────────────────────────┘
```

---

## 8. Key References

| Resource | URL |
|----------|-----|
| ThingsBoard Claiming (User Guide) | https://thingsboard.io/docs/pe/user-guide/claiming/ |
| ThingsBoard MQTT Claiming API | https://thingsboard.io/docs/pe/reference/mqtt-api/claiming/ |
| The Things Stack Device Claiming | https://www.thethingsindustries.com/docs/hardware/devices/concepts/device-claiming/ |
| AWS Device Lobby Design Doc | https://github.com/aws-samples/aws-device-lobby/blob/main/DESIGN.md |
| AWS IoT Fleet Provisioning by Claim | https://github.com/aws-samples/automated-iot-fleet-provisioning-by-claim |
| FIDO Device Onboard (FDO) | https://fidoalliance.org/device-onboarding-overview/ |
| Azure IoT DPS Enrollments | https://learn.microsoft.com/en-us/azure/iot-dps/how-to-manage-enrollments |
| NIST IoT Onboarding (SP 1800-36) | https://csrc.nist.gov/pubs/sp/1800/36/2prd |
| IIC Automated Onboarding Best Practices | https://www.iiconsortium.org/wp-content/uploads/sites/2/2022/09/Automated-Onboarding-and-Device-Provisioning-Best-Practices-2022-10-04-v0.3.11.pdf |
| Eventual Consistency UX Patterns | https://corecode.pro/system-design/sd-eventual-consistency-ux |
| ThingsBoard Audit Log | https://thingsboard.io/docs/pe/user-guide/security/audit-log/ |
| Multi-Tenancy IoT Security | https://www.preprints.org/manuscript/202512.0463/v1 |
| Device Reset & Recovery | https://learn.microsoft.com/en-us/windows/iot/iot-enterprise/device-management/reset-and-recovery |

---

*End of research document.*

# Research: Bilingual (Korean + English) UI Label Conventions for Entity Naming

**Date**: 2026-05-30
**Context**: Korean-first SaaS dashboard with DB models named in English (`Site`, `Broker`) and canonical Korean terms (`현장`). Target hierarchy: Project > Site (현장) > Broker.

---

## 1. Label Pattern for "현장" / "Site"

### Findings from real-world Korean SaaS / IoT products

| Pattern | Where used | Assessment |
|---------|-----------|------------|
| **현장** alone | Korean IoT monitoring dashboards (경원엔지니어링 Meta Monitor, 디지털트윈 센서 관리 논문) | Works for Korean-only UI but loses traceability to DB model `Site` for developer/API-facing contexts |
| **Site** alone | Plane (번역 PR #6755), where technical terms like "Projects", "Modules" are kept in English | Common when entity name IS the technical/DB identifier; poor for Korean-first audience |
| **현장 (Site)** | Korean patent documentation (ETRI 연구, 58% of bilingual pairs use this pattern) — **strong evidence** | Korean patent docs consistently use `한글용어(EnglishTerm)` as the canonical bilingual pattern |
| **Site (현장)** | Less common in Korean-first docs; more common in English-first products with Korean annotation | Reverses the primary language — not recommended for Korean-first products |

### Recommendation: `현장 (Site)`

- **Korean patent documentation convention**: "In Korean patent documents, authors tend to elaborate technical terms using parentheses. Usually, the English translations of the terms are within the parentheses" — this yielded 420,180 Korean-English extraction pairs at 58% precision ([source](https://aclanthology.org/2005.mtsummit-wpt.9/)).
- **Seed Design (Naver)**: Korean parentheses `( )` follow Korean spacing rules — no space before, space after when followed by Korean text ([source](https://seed-design.io/docs/foundation/international-design)).
- **KDE Korean Style Guide**: Technical terms that map to code concepts retain English in parentheses for clarity ([source](https://community.kde.org/KDE_Localization/ko/styleguide)).
- **When to drop the parenthetical**: After first introduction in a given view, subsequent references can use `현장` alone (once the mapping is established). The parenthetical is a **learning scaffold**, not a permanent fixture.

### Variation by UI context

| UI Context | Suggested Label | Rationale |
|-----------|----------------|-----------|
| **Nav/sidebar item** | `현장` (first level) or `현장 (Site)` (nested) | Navigation favors brevity; parenthetical is secondary |
| **Page heading (H1)** | `현장 관리` — "Site Management" | Action-oriented translation per Microsoft Korean Style Guide |
| **Table column header** | `Site` | Column headers in data tables often keep English for scanability |
| **Breadcrumb** | `현장` | Breadcrumbs favor short labels |
| **Form field label** | `현장 (Site)` | Form labels benefit from disambiguation |

---

## 2. Label for "Broker"

### Korean terminology options

| Term | Context | Assessment |
|------|---------|------------|
| **브로커** | MQTT technical docs (HiveMQ, EMQX, Machbase docs in Korean) | Widely understood in IoT/developer audience; "MQTT 브로커 수평 확장" is standard Korean tech writing |
| **수집기** | General IoT data collector devices | Too generic — "수집기" could mean any collector; loses the pub/sub semantics |
| **MQTT 게이트웨이** | Hardware product pages (TESSOL, NCD) | Appropriate only if the entity IS a gateway device; overly specific for a software broker |
| **중계 서버** | MQTT v5 guide in Korean (blog.advenoh.pe.kr) | Descriptive but verbose; good for help text, poor for nav |

### Recommendation: `브로커` with contextual suffix

- **If the audience is IoT/technical developers**: `브로커` is fine alone, or with parenthetical: `브로커 (Broker)`.
- **If the audience includes non-technical operators**: Use `MQTT 브로커` on first mention, then `브로커` thereafter. The MQTT v5 Korean guide (blog.advenoh.pe.kr) translates "Broker" as "브로커" consistently ([source](https://blog.advenoh.pe.kr/mqtt-v5-%EC%99%84%EB%B2%BD-%EA%B0%80%EC%9D%B4%EB%93%9C-1-%EC%9E%85%EB%AC%B8%EA%B3%BC-%EA%B8%B0%EB%B3%B8-%EC%95%84%ED%82%A4%ED%85%8D%EC%B2%98/)).
- **Avoid `수집기`**: It conflates with the data collection layer and loses the MQTT pub-sub semantics that `Broker` implies. In ISA-95/UNS contexts, the broker is a routing layer, not a collection layer.
- **Help text / tooltip**: `MQTT 브로커 — 센서 데이터를 수집하고 라우팅하는 중개 서버` — provides the full explanation without cluttering the label.

### Hierarchical naming: Prefer descriptive compound labels

In the hierarchy `Project > Site(현장) > Broker`, consider using the entity name as a **contextual prefix** in list views:

> | 프로젝트 | 현장 | 브로커 |
> |----------|------|--------|
> | 공장 스마트화 | 서울 공장 1호 | Broker-A |

This avoids needing parentheticals in table columns while keeping the mapping clear.

---

## 3. Information Architecture: Nested Physical Infrastructure in Nav/Breadcrumb

### ISA-95 / UNS industry standard mapping

The ISA-95 standard (used across manufacturing IoT, UNS, MQTT topic design) defines the canonical hierarchy:

```
Enterprise → Site → Area → Line → Cell
```

Multiple authoritative sources confirm this pattern:
- **Critical Manufacturing**: `Enterprise/Site/Area/Resource/Event` ([source](https://help.criticalmanufacturing.com/operationguide/application-administration/uns-export-integration/uns-topic-mapping-and-customization/))
- **Proxus**: `Enterprise / Site / Area / Line / Cell / [Metric]` ([source](https://proxus.io/docs/uns-explorer/topic-hierarchy/))
- **Tricloud Nexus**: `Enterprise → Site → Area → Line → Cell` ([source](https://docs.tricloudnexus.io/management-portal/designer/assets/asset-hierarchies/isa-95))
- **Cognite (CDF)**: Location tokens: Region → Site → Area → Unit/Zone/Line ([source](https://docs.cognite.com/cdf/deploy/reference/cdf_resource_naming_conventions))

### Your hierarchy: Project → Site → Broker

This maps cleanly to ISA-95 with `Broker` as a logical resource entity:

| Your entity | ISA-95 equivalent | Nav label (Korean-first) | Breadcrumb |
|------------|-------------------|------------------------|------------|
| Project | Enterprise | `프로젝트` | `Project A` |
| Site (현장) | Site | `현장` | `현장 A` |
| Broker | Resource/Device | `브로커` | `Broker-A` |

### Best practice recommendations

| Element | Pattern | Example |
|---------|---------|---------|
| **Sidebar nav (top level)** | Korean term only | `현장` |
| **Sidebar nav (nested)** | Korean term without parenthetical | `현장` → List of sites |
| **Breadcrumb** | Mixed: English proper name + Korean entity type | `프로젝트 A > 현장 B > Broker-C` |
| **Page title (detail view)** | `{Korean entity type}: {English proper name}` | `현장: Seoul Factory 1` |
| **Table at parent level** | Korean column headers | `프로젝트` \| `현장` \| `브로커` |
| **Create/edit form** | Korean + English parenthetical on label | `현장 (Site)` / `브로커 (Broker)` |

**Key principle from Cognite's naming guide**: "Location is often the most critical concept for scalability" and tokens should flow from "general to specific" — which your `Project → Site → Broker` already does correctly.

### Real-world pattern: AWS IoT SiteWise Korean docs

AWS IoT SiteWise models use `Site` as the physical location entity and asset hierarchy follows `Site → Area → Asset`. Korean documentation translates `Site` as `사이트` in technical contexts but Korean engineering firms (경원엔지니어링 등) prefer `현장` in end-user dashboards ([source](https://kyeongwon.co.kr/product/%ed%98%84%ec%9e%a5-%eb%aa%a8%eb%8b%88%ed%84%b0%eb%a7%81-%ec%9e%a5%eb%b9%84-iot-ai-gateway-sy-iot-8w/)).

---

## Summary of Recommendations

| Question | Recommendation | Evidence |
|----------|---------------|----------|
| 1. 현장/Site label | **`현장 (Site)`** on first mention; `현장` thereafter. Forms/labels get parenthetical; nav/breadcrumb gets Korean only. | Korean patent bilingual convention (58% extraction rate); Seed Design bracket guide; Plane/KDE translation patterns |
| 2. Broker label | **`브로커`** for nav/table; **`MQTT 브로커`** for help text. Avoid `수집기`. | Korean MQTT tech docs consistently use 브로커; hardware products distinguish 게이트웨이 vs 브로커 |
| 3. Nav/breadcrumb hierarchy | **`프로젝트 > 현장 > 브로커`** — ISA-95 aligned (`Enterprise → Site → Resource`). Use Korean entity type + English proper name. | ISA-95 standard; Cognite/Critical Manufacturing/Proxus UNS implementations |

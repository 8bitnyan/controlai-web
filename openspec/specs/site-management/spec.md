# site-management Specification

## Purpose
TBD - created by archiving change add-recursive-hierarchy-default-broker. Update Purpose after archive.
## Requirements
### Requirement: Bounded Recursive Site Hierarchy

The `Site` model SHALL support self-referencing parent relationships via `parentSiteId`. The tree SHALL be bounded to a maximum depth of 3 (root site → sub-site → sub-sub-site). Insert and update operations exceeding this depth or creating cycles SHALL be rejected.

#### Scenario: Root site insertion
- **WHEN** a Site is inserted with `parentSiteId = null`
- **THEN** the insertion SHALL succeed and the row SHALL be a root site for its project

#### Scenario: Sub-site insertion succeeds within depth limit
- **GIVEN** root Site `A동`, sub-site `3층` with parent A동
- **WHEN** sub-sub-site `제어실` is inserted with parent `3층`
- **THEN** the insertion SHALL succeed

#### Scenario: Depth-4 sub-site rejected
- **GIVEN** the chain `A동 → 3층 → 제어실`
- **WHEN** another site is inserted with `parentSiteId = 제어실.id`
- **THEN** the trigger SHALL raise `계층 깊이 제한을 초과했습니다 (Site max 3)`

#### Scenario: Cycle creation rejected
- **GIVEN** chain `A → B`
- **WHEN** an update sets `A.parentSiteId = B.id`
- **THEN** the trigger SHALL raise `순환 참조는 허용되지 않습니다`

### Requirement: Sub-Site Inherits Parent's Broker Chain by Default

When a Site with a non-null `parentSiteId` has zero Broker rows attached, `resolveSiteBrokers(siteId)` SHALL walk up via `parentSiteId` until it finds a Site with at least one broker or reaches the root. The walked-up brokers SHALL be returned as the effective brokers for the sub-site. Devices and gateways under the sub-site SHALL connect through these inherited brokers.

#### Scenario: Sub-site inherits parent's brokers
- **GIVEN** root site `A동` with one Broker B1, and sub-site `3층` with parent `A동` and zero brokers
- **WHEN** `resolveSiteBrokers(3층.id)` is invoked
- **THEN** the result SHALL contain B1 (resolved with full identity)

#### Scenario: Sub-site with own broker overrides inheritance
- **GIVEN** sub-site `3층` has its own forked Broker B2
- **WHEN** `resolveSiteBrokers(3층.id)` is invoked
- **THEN** the result SHALL contain B2 only, NOT B1 from the parent

### Requirement: Sub-Site Creation Skips Auto-Broker

When `trpc.site.create` is invoked with `parentSiteId` set (non-null), the procedure SHALL NOT auto-create a default Broker for the sub-site. The sub-site SHALL rely on inheritance through `resolveSiteBrokers`.

#### Scenario: Sub-site creation produces zero brokers
- **GIVEN** root site `A동` exists
- **WHEN** `trpc.site.create({ projectId, name: '3층', parentSiteId: A동.id })` is invoked
- **THEN** a new Site row SHALL exist for `3층` AND no new Broker row SHALL be inserted

### Requirement: Sub-Site Broker Independence Action

The Brokers tab of a sub-site whose `resolveSiteBrokers` walked up to a parent SHALL render an informational banner: `"이 현장은 부모 현장의 브로커를 사용 중입니다."` and an action `"브로커 분리 (이 현장에서 독립 사용)"` that creates a new leaf Broker on the sub-site (with `parentBrokerId = <system root broker id>`, not the parent site's broker).

#### Scenario: Banner shown when broker is inherited
- **GIVEN** sub-site rendering its Brokers tab AND its brokers came from `resolveSiteBrokers` walk-up
- **THEN** the UI SHALL render the inheritance banner

#### Scenario: Independence action creates leaf broker
- **GIVEN** sub-site inheriting parent's broker
- **WHEN** user clicks `"브로커 분리 (이 현장에서 독립 사용)"`
- **THEN** a new leaf Broker SHALL be created on the sub-site, the banner SHALL disappear on next render, AND devices/gateways under the sub-site SHALL connect through the new leaf (resolved to system root identity)

### Requirement: Site Parent Deletion Cascades to SET NULL

When a parent Site is deleted, child sites' `parentSiteId` SHALL be set to NULL (they become roots) rather than cascade-deleted.

#### Scenario: Parent deletion promotes child to root
- **GIVEN** root site `A동` with sub-site `3층`
- **WHEN** `A동` is deleted
- **THEN** `3층` SHALL exist with `parentSiteId = null` AND its broker resolution SHALL fall back to its own (now-empty) broker list

### Requirement: Site Tree Rendering in Contextual Sidebar

The contextual project sidebar SHALL render the project's site list as a tree. Sub-sites SHALL be indented under their parents. The `+ 새 현장` button SHALL accept an optional `parentSiteId` so the user can create sub-sites from inside an existing site's context.

#### Scenario: Sub-site appears nested under parent
- **GIVEN** sites `A동`, `B동`, and `A동 → 3층`
- **WHEN** the contextual project sidebar renders
- **THEN** `A동` and `B동` SHALL appear at the root indent AND `3층` SHALL appear indented under `A동`

#### Scenario: New sub-site creation via parentSiteId
- **GIVEN** the user is viewing site `A동`
- **WHEN** the user clicks `+ 새 현장` and specifies the new site should be a sub-site of `A동`
- **THEN** the created Site SHALL have `parentSiteId = A동.id`


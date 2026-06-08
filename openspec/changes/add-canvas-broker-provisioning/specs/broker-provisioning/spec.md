## ADDED Requirements

### Requirement: Canvas node linkage for provisioned brokers

The system SHALL allow a provisioned broker to be associated with a canvas node. The
`ProvisionedBroker` model MUST include a nullable `canvasNodeId`. `provisioning.broker.provision`
MUST accept an optional `canvasNodeId` and persist it on the created record.
`provisioning.broker.list` MUST support filtering by `canvasNodeId`. Records provisioned via the API
without a canvas node MUST remain valid (null `canvasNodeId`).

#### Scenario: Provision with a canvas node persists the link
- **WHEN** `provisioning.broker.provision` is called with a `canvasNodeId`
- **THEN** the created `ProvisionedBroker` record stores that `canvasNodeId`

#### Scenario: List by canvas node returns the bound broker
- **WHEN** `provisioning.broker.list` is called with a `canvasNodeId` that has a provisioned broker
- **THEN** only the broker bound to that canvas node is returned

#### Scenario: API-only provision without a canvas node remains valid
- **WHEN** a broker is provisioned without a `canvasNodeId`
- **THEN** the record is created with a null `canvasNodeId` and behaves normally

### Requirement: Canvas broker node provisioning panel

The canvas broker node SHALL resolve its bound broker through the new provisioning layer
(`provisioning.broker.list`) and display the real `ProvisionStatus`. The node MUST provide a manual
**Provision** action and **Start**, **Stop**, and **Deprovision** lifecycle controls that call the
corresponding `provisioning.broker.*` procedures. Destructive actions MUST require confirmation. The
node MUST NOT trigger provisioning through the legacy `apply`/daemon flow.

#### Scenario: Node shows real provisioning status
- **WHEN** a canvas broker node is bound to a `ProvisionedBroker`
- **THEN** the node displays the broker's current `ProvisionStatus`
  (PROVISIONING/RUNNING/STOPPED/FAILED/DELETED)

#### Scenario: Manual provision from the node
- **WHEN** the user triggers the node's Provision action and submits the config form
- **THEN** `provisioning.broker.provision` is called with the node's `canvasNodeId` and resolved
  `projectId`
- **AND** the resulting broker becomes bound to the node

#### Scenario: Lifecycle controls operate the broker
- **WHEN** the user clicks Start, Stop, or Deprovision on a provisioned node
- **THEN** the matching `provisioning.broker.start`/`stop`/`deprovision` procedure is invoked
- **AND** Deprovision requires explicit confirmation before running

#### Scenario: Legacy apply flow is not invoked
- **WHEN** the user provisions or manages a broker from the node
- **THEN** no `apply`/`synthesizePlan`/daemon call is made

### Requirement: Module-driven provisioning form and catalog

The node's provisioning form SHALL be driven by the provisioning module registry. The available
modules MUST come from `provisioning.modules.list` (filtered to MQTT modules), and the config form
fields MUST be derived from the selected module's `configSchema`. The EMQX module form MUST be fully
supported; modules without a tailored form MUST fall back to a schema-driven renderer.

#### Scenario: Module list populates the node's choices
- **WHEN** the provisioning panel opens
- **THEN** the selectable modules are sourced from `provisioning.modules.list`

#### Scenario: EMQX config form validates against the module schema
- **WHEN** the user fills the EMQX provisioning form and submits
- **THEN** the input is validated against the `mqtt/emqx` module `configSchema` before provision is
  called

## ADDED Requirements

### Requirement: Broker provisioning library built on the kernel

The system SHALL provide a `@controlai-web/broker-provisioning` package that registers broker
provisioning modules with the provisioning kernel. It MUST register `mqtt/emqx` (fully
implemented), `mqtt/mosquitto` (stub), and `kafka` (stub). The package MUST depend on
`@controlai-web/provisioning-kernel` and MUST NOT duplicate the kernel's registry or interface
definitions.

#### Scenario: Broker modules are discoverable via the kernel registry
- **WHEN** the broker-provisioning package is imported and `list({ category: "mqtt" })` is queried
  on the kernel registry
- **THEN** `mqtt/emqx` and `mqtt/mosquitto` are returned

#### Scenario: Stub modules reject provisioning
- **WHEN** `provision` is invoked on the `mqtt/mosquitto` or `kafka` module
- **THEN** it throws a `NotImplemented` error and creates no AWS resources
- **AND** the module's `configSchema` still validates input

### Requirement: EMQX broker provisioning on existing ECS

The `mqtt/emqx` module SHALL provision a single-node EMQX 5.x container on the existing controlai
ECS cluster, reusing the existing ECS orchestration, KMS, and AWS Secrets Manager infrastructure.
Provisioning MUST configure MQTT listeners on 1883 and 8883 (TLS), disable clustering
(`singleton`), and expose a health endpoint. The module MUST NOT alter the existing controlai
daemon provisioning path.

#### Scenario: Provision a running EMQX instance
- **WHEN** `provision(ctx, config)` is called for `mqtt/emqx` with valid config
- **THEN** an ECS task/service running `emqx/emqx` is created in the existing cluster
- **AND** MQTT (1883) and MQTT-over-TLS (8883) listeners are configured
- **AND** the returned result includes the endpoint host, ports, ECS handles, and secret reference

#### Scenario: TLS material is stored encrypted
- **WHEN** an EMQX instance is provisioned with TLS enabled
- **THEN** the server cert, key, and CA are stored in AWS Secrets Manager encrypted with the
  existing KMS key
- **AND** they are injected into the container without being written to logs or the database in
  plaintext

#### Scenario: Existing daemon path is unaffected
- **WHEN** the broker-provisioning module provisions a broker
- **THEN** the existing `Ec2ContainerProvisioner` daemon-path function signatures are unchanged and
  continue to work

### Requirement: Full broker lifecycle

The `mqtt/emqx` module SHALL implement `provision`, `start`, `stop`, `status`, `healthCheck`,
`update`, and `deprovision`. `stop` MUST scale the service to zero without deleting persistent
state; `start` MUST restore it; `deprovision` MUST remove the ECS service, NLB target group,
secret, and associated AWS resources.

#### Scenario: Stop then start preserves the provisioning record
- **WHEN** `stop` is called on a running broker and then `start` is called
- **THEN** the broker stops accepting connections after `stop` and resumes after `start`
- **AND** the `ProvisionedBroker` record persists across both operations

#### Scenario: Deprovision removes all AWS resources
- **WHEN** `deprovision` is called
- **THEN** the ECS service, NLB target group, and Secrets Manager secret are deleted
- **AND** the `ProvisionedBroker` status becomes a terminal deleted state

#### Scenario: Health check reports broker status
- **WHEN** `healthCheck` is called on a running broker
- **THEN** it returns an ok status derived from the EMQX `/status` endpoint

### Requirement: Dynamic EMQX auth and ACL management

The `mqtt/emqx` module SHALL manage per-project MQTT credentials and ACLs through the EMQX REST API
(`/api/v5`). Authorization MUST default to deny on no match. Credentials created via the REST API
MUST be derived from or stored using the existing secrets infrastructure.

#### Scenario: Create a project MQTT user via REST
- **WHEN** a broker is provisioned for a project
- **THEN** the module creates an MQTT user and ACL entries for that project via the EMQX REST API
- **AND** unmatched topics are denied by default

### Requirement: ProvisionedBroker state model

The system SHALL persist provisioned broker state in a new `ProvisionedBroker` Prisma model
(with a `ProvisionStatus` enum) that is separate from the existing `Broker`/`Site` model. The model
MUST store the owning `orgId`/`projectId`, `moduleId`, `env`, `status`, the module `config`, and
runtime handles (ECS service name, task ARN, endpoint host, MQTT ports, NLB target group ARN,
secret ARN), plus provisioning progress and `lastSeenAt`.

#### Scenario: Provisioning persists a ProvisionedBroker row
- **WHEN** a broker is provisioned
- **THEN** a `ProvisionedBroker` row is created with `moduleId`, `status`, `config`, and runtime
  handles
- **AND** no existing `Broker`/`Site` row is modified

#### Scenario: Status transitions are tracked
- **WHEN** a broker moves through provisioning, running, stopped, and deleting
- **THEN** the `ProvisionedBroker.status` reflects each transition via the `ProvisionStatus` enum

### Requirement: MQTT network exposure via NLB

The infrastructure SHALL expose provisioned brokers' MQTT TCP ports (1883/8883) through a
NetworkLoadBalancer (L4). Each provisioned broker MUST be reachable through a target group on the
NLB. The existing L7 ALB/Caddy ingress MUST remain unchanged.

#### Scenario: Provisioned broker is reachable over TCP
- **WHEN** a broker is provisioned and registered with the NLB
- **THEN** an MQTT client can establish a TCP connection to the broker via the NLB endpoint on
  1883/8883

#### Scenario: L7 ingress is untouched
- **WHEN** the NLB is added
- **THEN** the existing ALB/Caddy routes and daemon HTTP traffic continue to function

### Requirement: Provisioning API surface

The system SHALL expose a `provisioning` tRPC router providing a module catalog and broker
lifecycle operations (`modules.list`, `broker.provision`, `broker.start`, `broker.stop`,
`broker.status`, `broker.healthCheck`, `broker.update`, `broker.deprovision`, `broker.list`). The
underlying library functions MUST be transport-agnostic so a future node layer can call the same
core API without tRPC.

#### Scenario: List available modules
- **WHEN** `provisioning.modules.list` is called
- **THEN** it returns the registered module catalog including `mqtt/emqx`

#### Scenario: Provision a broker through the API
- **WHEN** `provisioning.broker.provision` is called with `projectId`, `moduleId`, and `config`
- **THEN** the corresponding kernel module is resolved and provisioning is initiated
- **AND** a `ProvisionedBroker` record is returned or referenced

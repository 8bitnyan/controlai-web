## ADDED Requirements

### Requirement: Capability-neutral provisioning module contract

The system SHALL provide a `@controlai-web/provisioning-kernel` package that defines a
capability-neutral `ProvisioningModule` interface usable by any future capability (brokers,
devices, storage, ingest). The interface MUST expose a full lifecycle: `provision`, `start`,
`stop`, `status`, `healthCheck`, `update`, and `deprovision`. Each module MUST declare a unique
`id`, a `category`, an `implementation`, a `displayName`, and a Zod `configSchema`. The kernel
MUST NOT import or reference any broker-, device-, or storage-specific types.

#### Scenario: Module declares the full lifecycle and config schema
- **WHEN** a module is defined for the kernel
- **THEN** it exposes `provision`, `start`, `stop`, `status`, `healthCheck`, `update`, and
  `deprovision` methods and a Zod `configSchema`
- **AND** the kernel package contains no imports from broker/device/storage packages

#### Scenario: provision returns persistable runtime handles
- **WHEN** `provision(ctx, config)` succeeds
- **THEN** it returns a `ProvisionResult` containing runtime handles (e.g. service identifier,
  endpoint host, ports, secret reference) that the caller can persist and later pass back as a
  `ProvisionRef`

### Requirement: Namespaced module id convention

Module ids SHALL follow the format `"<category>/<implementation>"` (for example `mqtt/emqx`). The
kernel MUST provide a parser that splits an id into `{ category, implementation }` and MUST reject
ids that do not match the pattern `^[a-z][a-z0-9-]*\/[a-z][a-z0-9-]*$`.

#### Scenario: Valid id parses into category and implementation
- **WHEN** `parseModuleId("mqtt/emqx")` is called
- **THEN** it returns `{ category: "mqtt", implementation: "emqx" }`

#### Scenario: Invalid id is rejected
- **WHEN** an id such as `"emqx"` or `"MQTT/EMQX"` is registered
- **THEN** the kernel throws a validation error and does not register the module

### Requirement: Typed module registry

The kernel SHALL provide an in-memory registry with `register(module)`, `get(id)`, and
`list({ category? })`. Registering a duplicate id MUST throw an error that identifies the conflict.
`get` for an unknown id MUST throw an error carrying a stable error code. `list` MUST optionally
filter by `category`.

#### Scenario: Register and retrieve a module
- **WHEN** a module with id `mqtt/emqx` is registered and `get("mqtt/emqx")` is called
- **THEN** the registered module definition is returned

#### Scenario: Duplicate registration is rejected
- **WHEN** a second module with an already-registered id is registered
- **THEN** the registry throws a duplicate-id error

#### Scenario: List filters by category
- **WHEN** modules `mqtt/emqx` and `kafka/redpanda` are registered and `list({ category: "mqtt" })`
  is called
- **THEN** only the `mqtt/emqx` module is returned

### Requirement: Capability-neutral project context

The kernel SHALL define a `ProjectContext` passed to every module lifecycle method, containing at
least `orgId`, `projectId`, `env` (`prod`|`staging`|`dev`), `subdomain`, an optional
`resourceHints` free-form record, and a `secrets` resolver for credential injection. `ProjectContext`
MUST NOT contain capability-specific fields; module-specific configuration MUST be carried in the
module's validated `config` instead.

#### Scenario: Context is shared across capability types
- **WHEN** any module's lifecycle method is invoked
- **THEN** it receives a `ProjectContext` whose shape is identical regardless of the module's
  category
- **AND** module-specific options are read from `config`, not from `ProjectContext`

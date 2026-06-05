## ADDED Requirements

### Requirement: Merged Claimable Board Candidate Pool

The system SHALL present a unified list of claimable board candidates for a site, combining org broker-pool discovered devices (`IncomingDevice` rows with status `NEW`) and boards in the `factory-qa-unclaimed` tenant, de-duplicated by hardware id (hwid/UUID). Each candidate SHALL be tagged with its source so callers can tell whether the board is already arriving on the org broker.

#### Scenario: Org-discovered and factory boards combined

- **WHEN** a user opens the Assign/Claim view for a site
- **THEN** the candidate list SHALL include every org `IncomingDevice` with status `NEW`
- **AND** SHALL include boards reported by `factory-qa-unclaimed`
- **AND** SHALL de-duplicate by hwid, preferring the org-discovered entry
- **AND** each candidate SHALL carry a `source` of `org-discovered` or `factory-unclaimed`

#### Scenario: Empty pool

- **WHEN** no `NEW` IncomingDevice rows exist and the factory list is empty (or the daemon is unavailable)
- **THEN** the view SHALL show an empty state and SHALL NOT error

### Requirement: Bind Claimable Board to Canvas Node

A user who is a member of the organization SHALL be able to bind a claimable board candidate to an `UNREGISTERED` canvas device node, with no claim code or elevated role required. Binding SHALL set the node's `Device.realUuid` to the board hwid, transition `registrationState` from `UNREGISTERED` to `REGISTERED`, and mark the corresponding `IncomingDevice` as `LINKED`.

#### Scenario: Bind an org-discovered board (DB-only)

- **WHEN** an org member selects a candidate whose `source` is `org-discovered` for an `UNREGISTERED` gateway node
- **THEN** the node's `Device.realUuid` SHALL be set to the candidate hwid
- **AND** the `Device.registrationState` SHALL become `REGISTERED`
- **AND** the matching `IncomingDevice` SHALL become `LINKED`
- **AND** no USB step SHALL be required

#### Scenario: Any org member may bind

- **WHEN** a non-admin org member performs a bind
- **THEN** the system SHALL allow it (no admin role gate)

#### Scenario: Node already registered

- **WHEN** the target node's `registrationState` is not `UNREGISTERED`
- **THEN** the bind SHALL be rejected with a clear error

### Requirement: Create Canvas Nodes From Board Payload

The system SHALL be able to generate canvas device nodes from an incoming main-board NBIRTH payload, creating a gateway node and a child node per RS-485 device enumerated in the payload's `info.devices[]`, so a user can bind a board without first hand-drawing the topology.

#### Scenario: Gateway plus children generated

- **WHEN** a user chooses "Create node(s) from payload" for a candidate whose main-board payload lists RS-485 children
- **THEN** a gateway canvas node SHALL be created for the main board
- **AND** one child sensor node SHALL be created per entry in `info.devices[]`, linked under the gateway
- **AND** the generated gateway node SHALL be ready to bind to the candidate board

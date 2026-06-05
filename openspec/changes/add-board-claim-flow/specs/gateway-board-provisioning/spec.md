## ADDED Requirements

### Requirement: USB Reprovision of Factory-Unclaimed Boards

When a claimable board is still on the `factory-qa-unclaimed` tenant (not yet arriving on the org broker), the system SHALL reprovision it to the org tenant over Web Serial (USB), reusing the existing board provisioning command sequence to push the org `group_id`, broker URL, and the system-default certificate, followed by a reboot. After reboot the board SHALL connect to the org broker and appear as a discovered device for binding.

#### Scenario: Reprovision a factory board to the org tenant

- **WHEN** an org member runs USB reprovision for a `factory-unclaimed` candidate with the board physically connected
- **THEN** the system SHALL push, in order, the org `group_id`, the org broker URL, and the system-default cert material, then issue a reboot
- **AND** after reconnect the board SHALL publish under the org tenant and surface as an org `IncomingDevice`

#### Scenario: Board already on org broker needs no USB

- **WHEN** the selected candidate's `source` is `org-discovered`
- **THEN** the system SHALL NOT require any USB reprovision step to bind it

### Requirement: USB Default-Certificate Injection

The system SHALL provide a Web Serial action to (re)inject the system-default certificate, `group_id`, and broker URL onto a physically connected board, independent of any specific claim, so a board can be restored to a known-good default configuration.

#### Scenario: Inject default cert over USB

- **WHEN** a user runs the default-cert USB action on a connected board
- **THEN** the system-default cert/key/CA, `group_id`, and broker URL SHALL be written to the board
- **AND** the board SHALL reboot and reconnect with the default configuration

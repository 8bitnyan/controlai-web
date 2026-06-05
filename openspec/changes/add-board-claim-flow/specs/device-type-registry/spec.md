## ADDED Requirements

### Requirement: MODULES_VM Firmware Type Mapping

The `daejak-vm` device-type manifest SHALL declare both `MODULES_VM` and `DAEJAK_VM` in its `firmwareTypeIds`, so that boards reporting firmware type `MODULES_VM` resolve to the DAEJAK VM manifest for matching, labeling, and discovery.

#### Scenario: MODULES_VM resolves to the VM manifest

- **WHEN** an incoming board or child reports firmware `type = 'MODULES_VM'`
- **THEN** firmware-type resolution SHALL return the `daejak-vm` manifest
- **AND** the device SHALL be labeled with the DAEJAK VM display name in device views

#### Scenario: DAEJAK_VM still resolves

- **WHEN** a board reports firmware `type = 'DAEJAK_VM'`
- **THEN** firmware-type resolution SHALL still return the `daejak-vm` manifest

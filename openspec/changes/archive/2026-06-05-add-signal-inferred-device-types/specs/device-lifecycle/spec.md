## ADDED Requirements

### Requirement: Create a device-type from an unrecognized signal in the claim flow

The canvas claim/node-detail surface SHALL let a system admin turn an incoming candidate whose firmware code resolves to no registered device-type into a reusable device-type, by inferring a draft and handing it to the device-type editor pre-filled. The action SHALL be hidden for users without the system-admin role and for candidates whose firmware already resolves to a registered type.

#### Scenario: Action offered for unknown firmware

- **WHEN** a system admin views a claim candidate whose stored payload carries a firmware code that resolves to no registered device-type
- **THEN** a "Create device-type from signal" action SHALL be available on that candidate

#### Scenario: Action hidden for known firmware or non-admins

- **WHEN** the candidate's firmware already resolves to a registered device-type, OR the current user is not a system admin
- **THEN** the "Create device-type from signal" action SHALL NOT be shown

#### Scenario: New firmware redirects to the pre-filled editor

- **WHEN** a system admin triggers the action and inference reports the firmware is not yet registered
- **THEN** the user SHALL be navigated to the new-device-type editor pre-filled with the inferred manifest, leaving the canvas open

#### Scenario: Already-registered firmware surfaces the existing type

- **WHEN** a system admin triggers the action and inference reports the firmware already maps to an existing device-type
- **THEN** the UI SHALL inform the user that the type already exists and SHALL offer to use/migrate to that existing type instead of opening the editor

#### Scenario: Saved type makes future signals resolve

- **WHEN** the admin saves the pre-filled draft and the same firmware code later arrives in a signal
- **THEN** the canvas SHALL resolve that signal to the newly created device-type rather than producing an orphan or dropping the child

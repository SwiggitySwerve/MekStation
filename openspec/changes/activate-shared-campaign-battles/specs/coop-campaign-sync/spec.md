## ADDED Requirements

### Requirement: Participant review of saved rules

The campaign SHALL publish the saved public rule values and their revision. Every active participant, including the GM, SHALL review the delivered selection before a new shared mission can start. A review SHALL bind the participant to the same campaign, session and saved settings.

#### Scenario: A participant edits a private draft

- **WHEN** another participant reads the campaign
- **THEN** the reader sees only the committed public choices and changes
- **AND** personal preset names, credentials, private notes and hidden combat state remain private

#### Scenario: The selection changes during preparation

- **WHEN** the server finishes resolving designs for either shared creation path
- **THEN** it rechecks the current settings, participants and their reviews before accepting the launch
- **AND** a changed selection needs fresh review while an unrelated save can preserve it

#### Scenario: An accepted mission is retried

- **WHEN** an authenticated caller repeats the original mission request after a lost reply, a local link failure or a later rule edit
- **THEN** the original accepted match and opening are recovered
- **AND** conflicting request inputs cannot reuse that acceptance

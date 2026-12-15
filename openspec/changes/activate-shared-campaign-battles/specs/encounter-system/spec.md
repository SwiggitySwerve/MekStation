## ADDED Requirements

### Requirement: Encounter preparation and return

Quick Sim and Pre-Battle SHALL use the same encounter preparation and retain the campaign and mission carried by the route. A preview SHALL NOT start or save a battle. The source SHALL check campaign launch settings against its own saved selection.

#### Scenario: A linked preview returns to setup

- **WHEN** the player follows a back link or breadcrumb from preview or setup
- **THEN** the entire encounter ID occupies one path segment and the campaign and mission survive
- **AND** a standalone route acquires no campaign merely by returning

#### Scenario: A map edit is saved but cannot be refreshed

- **WHEN** the edit succeeds and loading the latest encounters fails
- **THEN** the player sees the refresh error and cannot launch or edit stale settings
- **AND** reloading reads the saved encounter without submitting the edit again

#### Scenario: Launch was accepted before a local failure

- **WHEN** setup offers a retry for an unfinished launch
- **THEN** the retry uses the original battle and settings and prevents a replacement launch

## MODIFIED Requirements

### Requirement: Encounter Status Lifecycle

The system SHALL define `EncounterStatus` with exactly `draft`, `ready`, `launched`, `completed`. When the repository recalculates status, `Completed` SHALL remain terminal. An encounter in `Draft` or `Ready` SHALL be `Ready` when it has a player force, an opponent force or `opForConfig`, and at least one victory condition. Otherwise it SHALL be `Draft`.

After force deletion, a `Launched` encounter SHALL return to `Draft` only if both force slots are empty and it has no stored match. A stored match is a solo battle, a hosted match link or a stored ordinary campaign opening for that encounter. A stored match owns its deployment. Its encounter SHALL stay `Launched` and keep its `gameSessionId` after the original forces are deleted.

#### Scenario: Status enum values are exactly four

- **THEN** `Object.values(EncounterStatus)` is `draft`, `ready`, `launched`, `completed` in any order

#### Scenario: Completed never demotes

- **THEN** a `Completed` encounter with both slots `null` stays `Completed`

#### Scenario: Both forces disappear from a launch without a stored match

- **THEN** a `Launched` encounter with both slots `null` and no stored match becomes `Draft`

#### Scenario: Launched with one force still present remains Launched

- **THEN** a `Launched` encounter with only `playerForce` `null` stays `Launched`

#### Scenario: Launched with a stored match remains Launched

- **THEN** a `Launched` encounter with both slots `null` and a stored ordinary campaign opening stays `Launched` with the same `gameSessionId`

### Requirement: Guarded Encounter Lifecycle Writes

The encounter repository SHALL allow transitions between Draft and Ready, from either to Launched, and from Launched to Completed. Completed has no outgoing transitions. The force-deletion exception SHALL allow Launched to Draft only when both force slots have been cleared and the encounter has no stored match. This transition SHALL clear session linkage. Deleting a Launched encounter SHALL be refused. Missing rows and invalid transitions SHALL fail without mutations. Repeated linking or completion for the same session SHALL be idempotent. An explicit pre-battle restart SHALL be allowed to replace a Launched encounter's session linkage atomically. Default link operations SHALL continue refusing reassignment.

#### Scenario: Terminal state cannot reopen

- **GIVEN** a Completed encounter linked to game A
- **WHEN** a caller tries to launch game B or edit its configuration
- **THEN** the operation SHALL fail and preserve the stored row

#### Scenario: Cascade removes both force slots

- **GIVEN** a Launched encounter with no stored match whose last force is deleted
- **WHEN** the cascade recalculates its lifecycle
- **THEN** it SHALL become Draft and gameSessionId SHALL be cleared

#### Scenario: Cascade spares a stored campaign battle

- **GIVEN** a Launched encounter whose ordinary campaign launch stored its opening
- **WHEN** both of its forces are deleted
- **THEN** it SHALL stay Launched with the same gameSessionId and the same stored opening
- **AND** deleting it SHALL be refused while it remains Launched
- **AND** the linked session's matching terminal history SHALL still complete it, after which it can be deleted

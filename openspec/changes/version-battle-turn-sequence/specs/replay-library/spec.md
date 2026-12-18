## ADDED Requirements

### Requirement: Immutable alternating turn release

New alternating matches SHALL record producer 4 and the literal `alternating` sequence in the opening. Readers SHALL derive the rule set from the recorded opening and preserve historical readings for producers 1 through 3.

#### Scenario: Resume with a pending decision

- **WHEN** the log ends after a version 4 roll but before the order event
- **THEN** the recovered state has a winner and no first mover
- **AND** continuing the battle does not consume a second roll

#### Scenario: Reject incompatible playback

- **WHEN** an older reader encounters a producer beyond its maximum
- **THEN** it requests a reload
- **AND** a contradictory producer, sequence or runtime state cannot be adopted

#### Scenario: Continue an older battle

- **WHEN** a producer 1, 2 or 3 match is loaded after the release
- **THEN** its existing turn semantics, event boundaries and historical results remain unchanged

#### Scenario: Play or review the demonstration

- **WHEN** a player starts the demonstration battle or opens its example replay
- **THEN** both start from the same seeded producer 4 battle with stock units
- **AND** the playable example uses the same edge controls as a live skirmish
- **AND** the replay records the engine’s orders and results through the end of the battle
- **AND** neither writes to the player's match history or publishes a campaign result

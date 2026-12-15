## ADDED Requirements

### Requirement: Complete rewind ancestry on a copy

Offline history inspection and restart SHALL require each committed supersession to replace its direct parent, starting at a live first generation and advancing one generation at a time to the effective head. The copy inspector SHALL compare the superseded rows with the exact discarded tails.

#### Scenario: An earlier cut and its supersession both disappear

- **WHEN** the surviving records describe only the last rewind
- **THEN** inspection reports an unresolved rewind and the integrated rehearsal blocks it
- **AND** restart refuses the unsupported generation

#### Scenario: A cut falls inside a command

- **WHEN** a rewind has no verified command boundary for continuation
- **THEN** the rehearsal cannot certify the match as resumable from that cut

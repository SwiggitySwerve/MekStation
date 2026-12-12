## ADDED Requirements

### Requirement: Use the unit's effective turning rules throughout a ground move

Search, preview, command validation and commitment SHALL charge identical turning costs for a given unit, starting condition and path. A cached result SHALL be reused only for equivalent movement inputs.

#### Scenario: Stand and turn

- **WHEN** a BattleMech stands, turns twice, enters a hex and turns again
- **THEN** the two turns before entering the hex cost no additional MP
- **AND** the next turn uses the normal turning rule for that unit

#### Scenario: A tripod loses its consecutive turn benefit

- **WHEN** an intact tripod pays for the first of two consecutive turns
- **THEN** its second turn costs no additional MP
- **AND** a tripod with a bad leg pays for both turns on the same path

MegaMek `48fcb2f64`, TurnStep.java:76–96, GetUpStep.java:63, CarefulStandStep.java:67, MoveStep.java:575,1002 and Mek.java:1397–1404.

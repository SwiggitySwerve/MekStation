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


### Requirement: Preserve the board and authoritative movement decisions

Movement SHALL account for live occupancy on each activation. Recovered boards SHALL preserve initial terrain features and apply recorded changes in order. A multiplayer movement intent MAY request hull-down entry. The host SHALL decide the result.

#### Scenario: A friendly Mek occupies the destination

- **WHEN** a friendly Mek remains at the same level in a hex where transit is permitted but ending together is prohibited
- **THEN** automated and interactive movement may pass through that hex and must choose a legal endpoint

#### Scenario: The terrain update omits elevation

- **WHEN** a terrain event changes features without specifying elevation
- **THEN** the previous elevation survives in live and recovered boards
- **AND** an explicit zero resets it to zero

#### Scenario: A generated board is recorded

- **WHEN** an opt-in preset produces nondefault terrain
- **THEN** the initial event records its coordinates, elevations and structured features
- **AND** loading a complete snapshot reconstructs the recorded session from its events

MegaMek `48fcb2f64a1b`, Compute.java:567–761, MoveStep.java:901–916,1314–1329 and Hex.java:628–630. The event transport and recovery contract belongs to MekStation.

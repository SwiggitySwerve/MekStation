## ADDED Requirements

### Requirement: Occupancy in alternating battles

Each independent unit in an alternating battle SHALL finish on a ground position free of other live units on the same board in overlapping height bands. Terrain, departure, transit and landing rules SHALL be evaluated separately. Earlier openings SHALL keep their recorded stacking rules.

#### Scenario: Crossing a friendly position

- **WHEN** a ground route crosses an ordinary friendly unit and ends on an otherwise legal free hex
- **THEN** the occupied intermediate hex permits transit
- **AND** a walk, run or jump ending on that friendly position is refused even for different unit types

#### Scenario: Enemy transit and jumping

- **WHEN** a Mek tries to pass through an enemy vehicle in the same height band
- **THEN** the ground route is refused
- **AND** a legal jump may clear that hex but may not land there

#### Scenario: Clearing a position after standing

- **WHEN** a prone Mek needs to stand before leaving its hex
- **THEN** preview and declaration check the route against its standing height before attempting the stand roll
- **AND** other prone units retain their current height as occupants

#### Scenario: Existing shared start

- **WHEN** two units already occupy the origin and a unit takes a route away and back to that position
- **THEN** the route is checked as a new arrival
- **AND** remaining still and legal departures continue to work

#### Scenario: Large occupants and exceptions

- **WHEN** the engine projects a grounded DropShip
- **THEN** the center and all six adjacent hexes count for deployment and landing
- **AND** existing transit restrictions for large units still apply
- **AND** passengers, destroyed units and airborne units outside the occupied band do not reserve independent ground positions

#### Scenario: Forced movement during the same resolution

- **WHEN** a push, charge, Death From Above or domino chain changes positions
- **THEN** each subsequent displacement uses live occupants and complete grounded footprints
- **AND** removing one unit from a shared position does not make it vacant while another ground occupant remains

#### Scenario: Historical continuation

- **WHEN** an earlier opening is restored from its recorded events
- **THEN** movement and displacement retain that opening's rules without rewriting past events

### Requirement: Running turns on paved surfaces

The engine SHALL use the same ordered movement check plan for previews and declarations. In alternating battles a qualifying running unit SHALL receive one skid check per consecutive group of turns on a paved hex, including its final facing change.

#### Scenario: Turn on a street

- **WHEN** a running Mek turns two hexsides on pavement, a paved road or a bridge
- **THEN** one check is placed at the last turn step in that hex
- **AND** a separate qualifying turn after further movement produces a separate check

#### Scenario: Straight or nonqualifying movement

- **WHEN** the unit runs straight, walks on a street, turns only on a dirt or gravel road, or turns immediately after standing before entering a new hex
- **THEN** that action does not trigger a paved-surface skid

#### Scenario: Older producer

- **WHEN** the opening predates alternating turns or the standalone runner uses its existing rule set
- **THEN** the preexisting turn-step checks and road eligibility are preserved

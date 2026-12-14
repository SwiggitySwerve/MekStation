## MODIFIED Requirements

### Requirement: Hull-Down To-Hit Modifier

An eligible hull-down BattleMech with qualifying cover SHALL receive +2. The battle's cover choice determines whether this replaces the ordinary +1 (MekStation v1 default) or stacks with it. Both choices preserve actual cover for hit location. A QuadVee in vehicle mode follows the vehicle rule.

MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587` adds the two terms in `LosEffects.java:1142–1157` and `ComputeTerrainMods.java:155,283–291`.

#### Scenario: Covered hull-down target

- **GIVEN** an eligible hull-down BattleMech with partial cover from line of sight or target terrain
- **WHEN** an attacker previews or declares a ranged attack
- **THEN** the Hull-Down modifier SHALL be +2
- **AND** the Partial Cover modifier SHALL be absent by default and +1 under stacking

#### Scenario: Hull-down without cover

- **GIVEN** a hull-down BattleMech with no qualifying cover
- **THEN** neither choice SHALL add a cover or hull-down modifier

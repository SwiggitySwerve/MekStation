## ADDED Requirements

### Requirement: Post-Battle Replay Navigation

The victory screen and the stored match report SHALL offer Watch Replay for the displayed match. The destination SHALL be the durable game replay route with its match ID encoded as one path segment. Opening a link SHALL NOT declare an order, replay a settlement or rewrite the match.

#### Scenario: Follow a result into replay

- **GIVEN** a completed match with a saved report
- **WHEN** a player chooses Watch Replay on either the victory screen or the report opened after a reload
- **THEN** the existing replay reader SHALL receive that match ID
- **AND** the replay link SHALL remain available without a Quick Game in the browser

#### Scenario: Keep the original way out

- **WHEN** a player views a result with a campaign review action or a route back to the encounter hub
- **THEN** the replay link SHALL preserve the existing navigation actions

## MODIFIED Requirements

### Requirement: Damage Matrix Projection

The system SHALL project a complete damage matrix from game events, tracking damage dealt and received between all units. Each valid `DamageApplied` contributes its recorded amount once, including recorded amounts along a transfer. These totals describe event amounts and can exceed the final loss of armor and structure.

An explicit `sourceUnitId` SHALL take precedence. For an omitted source, the matrix and the unit summary SHALL use the same ordered event scan. A successful `AttackResolved` opens a chain for its attacker and target. Only consecutive `DamageApplied`, `LocationDestroyed` and `TransferDamage` events for that target in that turn and phase keep it open. Another attack replaces the chain if it hits. A miss, another target, a turn or phase change or any other event ends it. The scan SHALL leave the original events and stored report unchanged.

#### Scenario: Damage matrix with single attacker and target

- **GIVEN** events containing a DamageApplied event where unit "mech-1" deals 15 damage to "mech-2"
- **WHEN** `projectDamageMatrix` is called
- **THEN** the matrix SHALL contain an entry for "mech-1" → "mech-2" with value 15
- **AND** totalDealt for "mech-1" SHALL be 15
- **AND** totalReceived for "mech-2" SHALL be 15

#### Scenario: Damage matrix accumulates multiple attacks

- **GIVEN** events containing three DamageApplied events: "mech-1" → "mech-2" (10 damage), "mech-1" → "mech-2" (5 damage), "mech-1" → "mech-2" (8 damage)
- **WHEN** `projectDamageMatrix` is called
- **THEN** the matrix entry for "mech-1" → "mech-2" SHALL be 23
- **AND** totalDealt for "mech-1" SHALL be 23
- **AND** totalReceived for "mech-2" SHALL be 23

#### Scenario: Damage matrix handles multiple attackers and targets

- **GIVEN** events containing: "mech-1" → "mech-2" (10), "mech-1" → "mech-3" (8), "mech-2" → "mech-1" (12), "mech-3" → "mech-1" (5)
- **WHEN** `projectDamageMatrix` is called
- **THEN** totalDealt for "mech-1" SHALL be 18
- **AND** totalDealt for "mech-2" SHALL be 12
- **AND** totalDealt for "mech-3" SHALL be 5
- **AND** totalReceived for "mech-1" SHALL be 17
- **AND** totalReceived for "mech-2" SHALL be 10
- **AND** totalReceived for "mech-3" SHALL be 8

#### Scenario: Infer a source within a recorded hit

- **GIVEN** a hit by A on B followed immediately by 5 damage to B, a transfer on B and 2 damage to B, with both damage sources omitted
- **WHEN** the player reads the matrix
- **THEN** A receives 7 dealt, B receives 7 taken and the matrix identifies 7 points as inferred
- **AND** an explicit source C on the second damage event would instead credit those 2 points to C and leave 5 inferred

#### Scenario: An interruption ends inferred credit

- **GIVEN** a hit followed by a critical, fall or other intervening event
- **WHEN** damage with no source arrives later on that target
- **THEN** the matrix SHALL leave that damage unattributed even if the turn and phase match

#### Scenario: Preserve the compatibility key for unattributed damage

- **GIVEN** a DamageApplied event dealing 6 damage to "mech-1" with no source and no matching hit chain
- **WHEN** `projectDamageMatrix` is called
- **THEN** the matrix SHALL contain an entry for "Self/Environment" → "mech-1" with value 6
- **AND** totalDealt for "Self/Environment" SHALL be 6
- **AND** totalReceived for "mech-1" SHALL be 6
- **AND** the displayed row SHALL read Unattributed and the unattributed total SHALL include those 6 points

#### Scenario: Only damage events add amounts

- **GIVEN** events containing DamageApplied, UnitDestroyed, and other event types
- **WHEN** `projectDamageMatrix` is called
- **THEN** only DamageApplied events SHALL contribute points
- **AND** the matrix SHALL not contain entries for non-damage events

#### Scenario: Damage matrix returns immutable structures

- **GIVEN** a damage matrix returned from `projectDamageMatrix`
- **WHEN** attempting to modify the matrix, totalDealt, or totalReceived maps
- **THEN** the operation SHALL fail (ReadonlyMap prevents mutation)
- **AND** the original matrix data SHALL remain unchanged

### Requirement: Unit Performance Aggregation

The system SHALL aggregate combat statistics for a specific unit, combining damage dealt, damage received, kills, and survival status. The unit view SHALL use the same explicit and inferred credits as the damage matrix. Unattributed damage SHALL count toward the target's received total without increasing a unit's dealt total.

#### Scenario: Compare damage across result tabs

- **GIVEN** one successful hit followed immediately by 16 damage without a source, then a fall and 4 more damage without a source
- **WHEN** the player compares the attacker and target with the matrix
- **THEN** both views credit the attacker with 16 and count 20 against the target
- **AND** damage attribution alone SHALL NOT create a kill

#### Scenario: Unit performance with damage dealt only

- **GIVEN** events containing a DamageApplied event where "mech-1" deals 25 damage to "mech-2"
- **WHEN** `projectUnitPerformance` is called with unitId="mech-1"
- **THEN** the performance object SHALL have damageDealt=25, damageReceived=0, kills=0, survived=true

#### Scenario: Unit performance with damage received only

- **GIVEN** events containing a DamageApplied event where "mech-2" deals 18 damage to "mech-1"
- **WHEN** `projectUnitPerformance` is called with unitId="mech-1"
- **THEN** the performance object SHALL have damageDealt=0, damageReceived=18, kills=0, survived=true

#### Scenario: Unit performance with kills

- **GIVEN** events containing two UnitDestroyed events where "mech-1" kills "mech-2" and "mech-3"
- **WHEN** `projectUnitPerformance` is called with unitId="mech-1"
- **THEN** the performance object SHALL have kills=2, survived=true

#### Scenario: Unit performance with unit destroyed

- **GIVEN** events containing a UnitDestroyed event where "mech-1" is destroyed
- **WHEN** `projectUnitPerformance` is called with unitId="mech-1"
- **THEN** the performance object SHALL have survived=false

#### Scenario: Unit performance aggregates all metrics

- **GIVEN** events containing: "mech-1" deals 30 damage, receives 22 damage, kills 2 units, and is destroyed on turn 7
- **WHEN** `projectUnitPerformance` is called with unitId="mech-1"
- **THEN** the performance object SHALL have damageDealt=30, damageReceived=22, kills=2, survived=false, unitId="mech-1"

#### Scenario: Unit performance with no events

- **GIVEN** events containing no DamageApplied or UnitDestroyed events for "mech-1"
- **WHEN** `projectUnitPerformance` is called with unitId="mech-1"
- **THEN** the performance object SHALL have damageDealt=0, damageReceived=0, kills=0, survived=true, unitId="mech-1"

#### Scenario: Unit performance ignores other units' events

- **GIVEN** events containing damage between "mech-2" and "mech-3" (not involving "mech-1")
- **WHEN** `projectUnitPerformance` is called with unitId="mech-1"
- **THEN** the performance object SHALL have damageDealt=0, damageReceived=0, kills=0, survived=true

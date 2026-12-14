## MODIFIED Requirements

### Requirement: Firing Arc Determination from Hex Position

The firing arc SHALL be determined from the attacker's hex relative to the target's facing. Front is facing ±1 hex-side, Left is facing +2, Right is facing -2 and Rear is facing +3, directly behind. Each arc selects its hit-location table, and Rear hits rear armor.

#### Scenario: The edge of a grounded DropShip is in the shooter's arc

- **WHEN** the target's center is outside the firing mount's arc but another occupied hex is inside
- **THEN** the mount SHALL pass the arc check from the shooter's center
- **AND** the [incoming side](../../../../../src/utils/gameplay/aerospace/groundedDropshipHit.RULES.md) SHALL still use the target's center

See MegaMek `48fcb2f64a1b`, `ComputeArc.java:162–163`, `UnitPosition.java:92–103`, `FacingArc.java:153–166`, `ComputeSideTable.java:138` and `Entity.java:13419–13520`.

#### Scenario: Attack from front arc

- **WHEN** the attacker is in the target's front arc
- **THEN** the arc SHALL be `FiringArc.Front`, using the front table

#### Scenario: Attack from left arc

- **WHEN** the attacker is in the left arc
- **THEN** the arc SHALL be `FiringArc.Left`, using the left table

#### Scenario: Attack from right arc

- **WHEN** the attacker is in the right arc
- **THEN** the arc SHALL be `FiringArc.Right`, using the right table

#### Scenario: Attack from rear arc

- **WHEN** the attacker is directly behind
- **THEN** the arc SHALL be `FiringArc.Rear`, using the rear table and rear armor

### Requirement: Vehicle Chin Turret Pivot Penalty

Under the MekStation chin-turret rule, the mount SHALL take +1 to-hit after a pivot during that turn's weapon attack phase. The breakdown labels the modifier `Chin Turret Pivot`. A body or sponson mount SHALL NOT receive it. The active vehicle can pivot its available, unlocked turret before firing. Only its secondary facing changes.

#### Scenario: Chin-turret weapon fires after pivoting in same turn

- **WHEN** the chin turret pivoted from N to N+1 this turn and its weapon fires at an in-arc target
- **THEN** the breakdown SHALL show one +1 pivot modifier

#### Scenario: A vehicle turns its turret back and the session is recovered

- **WHEN** the turret returns to its starting facing before the vehicle fires and the session reloads from its events
- **THEN** the turret mount SHALL still take +1 once and a hull mount in the same volley SHALL retain its own number
- **AND** the modifier SHALL expire on the next turn

#### Scenario: Chin-turret weapon fires without pivoting

- **WHEN** the chin turret did not pivot
- **THEN** there SHALL be no chin-turret-pivot modifier

#### Scenario: Non-chin-turret weapon unaffected by chin-turret pivot

- **WHEN** the chin turret pivoted and a body or sponson weapon fires
- **THEN** that weapon SHALL have no chin-turret-pivot modifier

## ADDED Requirements

### Requirement: Transfer to the same facing

Damage transferred from the rear of a BattleMech side torso SHALL reach the rear armor of the center torso before affecting its internal structure. The front and rear share internal structure.

#### Scenario: Rear overflow

- **WHEN** nine points hit a side torso with two points of rear armor and three points of structure
- **THEN** the remaining four points hit the center torso rear armor
- **AND** the front armor is unchanged

MegaMek 48fcb2f64, Mek.java:3153–3175 and Entity.java:4507–4509.

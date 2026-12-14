# firing-arc-calculation Specification

## Purpose

Defines how the firing arc (Front, Left, Right, Rear) is determined from hex positions and facing, and how arcs drive hit-location tables, weapon validation, vehicle and turret arcs, attack events and the arc overlay. Implementation: `src/utils/gameplay/firingArcs.ts`.

## Requirements

### Requirement: Firing Arc Determination from Hex Position

The firing arc SHALL be determined from the attacker's hex relative to the target's facing. Front is facing ±1 hex-side, Left is facing +2, Right is facing -2 and Rear is facing +3, directly behind. Each arc selects its hit-location table, and Rear hits rear armor.

#### Scenario: The edge of a grounded DropShip is in the shooter's arc

- **WHEN** the target's center is outside the firing mount's arc but another occupied hex is inside
- **THEN** the mount SHALL pass the arc check from the shooter's center
- **AND** the [incoming side](../../../src/utils/gameplay/aerospace/groundedDropshipHit.RULES.md) SHALL still use the target's center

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

### Requirement: Hex Coordinate Arc Calculation

The relative angle from target to attacker SHALL be computed with hex-coordinate math and mapped to an arc. Front boundaries SHALL resolve to Front.

#### Scenario: Arc calculation using hex coordinates

- **WHEN** the target is at (5, 5) facing 0 and the attacker is at (5, 3)
- **THEN** `FiringArc.Front` SHALL be returned

#### Scenario: Arc boundary handling

- **WHEN** the attacker sits exactly on an arc boundary
- **THEN** it SHALL resolve consistently, with Front winning front boundaries

### Requirement: FiringArc Enum

Arc calculation SHALL return a `FiringArc`: Front, Left, Right or Rear.

#### Scenario: FiringArc enum values

- **THEN** the result SHALL be one of Front, Left, Right or Rear

### Requirement: Firing Arc Used by Hit Location Tables

The computed arc SHALL select the 2d6 hit-location table column. The Rear column hits rear armor, and side columns favor that side's locations.

#### Scenario: Front arc uses front table

- **WHEN** a Front-arc hit is scored
- **THEN** the front column SHALL be used

#### Scenario: Rear arc uses rear table

- **WHEN** a Rear-arc hit is scored
- **THEN** the rear column SHALL be used against rear armor

#### Scenario: Side arc uses side table

- **WHEN** a Left-arc hit is scored
- **THEN** the left column SHALL be used, making left-side locations more likely

### Requirement: Torso Twist Arc Extension

A torso twist SHALL extend the front arc one hex-side in the twist direction and shift the rear arc to match. Arm- and torso-mounted weapons SHALL use the twisted front arc, and rear-mounted weapons the twisted rear arc.

#### Scenario: Torso twisted left extends front arc

- **WHEN** a unit twists left
- **THEN** its front arc SHALL extend one hex-side left and its rear arc SHALL shift

#### Scenario: Torso twist affects attacker's weapon arcs

- **WHEN** a twisted unit fires
- **THEN** arm and torso weapons SHALL use the twisted front arc and rear-mounted weapons the twisted rear arc

### Requirement: Arc Direction Utilities

The system SHALL provide arc direction utilities that return, at facing 0:

| Function | Result |
| --- | --- |
| `getFrontArcDirections(facing)` | [5, 0, 1] |
| `getRearArcDirections(facing)` | [2, 3, 4] |
| `getLeftArcDirection(facing)` | 2 |
| `getRightArcDirection(facing)` | 4 |

#### Scenario: Get front arc directions

- **THEN** `getFrontArcDirections(0)` SHALL be [5, 0, 1]

#### Scenario: Get rear arc directions

- **THEN** `getRearArcDirections(0)` SHALL be [2, 3, 4]

#### Scenario: Get left side direction

- **THEN** `getLeftArcDirection(0)` SHALL be 2

#### Scenario: Get right side direction

- **THEN** `getRightArcDirection(0)` SHALL be 4

### Requirement: Arc Hexes Enumeration

`getArcHexes(center, facing, arc, maxRange)` SHALL return the `IHexCoordinate`s within `maxRange` that fall in the given arc, excluding the center.

#### Scenario: Get all hexes in front arc

- **WHEN** called for Front with center (0, 0), facing 0, maxRange 2
- **THEN** every hex SHALL be within range 2 and in the front arc, and the center SHALL be excluded

#### Scenario: Get all hexes in rear arc

- **WHEN** called for Rear with the same inputs
- **THEN** every hex SHALL be in the rear arc

#### Scenario: Get all hexes in left side arc

- **WHEN** called for Left with the same inputs
- **THEN** every hex SHALL be in the left arc

#### Scenario: Get all hexes in right side arc

- **WHEN** called for Right with the same inputs
- **THEN** every hex SHALL be in the right arc

### Requirement: Replace Hardcoded FiringArc.Front

Every weapon attack SHALL compute its arc from the attacker's position and the target's facing, never defaulting to `FiringArc.Front`.

#### Scenario: All attacks use computed arc

- **WHEN** any weapon attack resolves
- **THEN** its arc SHALL be computed, not assumed `FiringArc.Front`

### Requirement: Vehicle Firing Arcs

Vehicle arcs SHALL come from the chassis facing and turret state:

- Front: a 60° wedge.
- Each side: 120°.
- Rear: 60°. Together the four cover 360°.
- Unlocked single turret: 360°, independent of facing.
- Turret Locked turret: chassis Front only.
- Sponson: the 180° forward hemisphere on its side.

#### Scenario: Ground vehicle Front arc

- **GIVEN** a tracked vehicle facing north
- **THEN** its Front arc SHALL be a 60° wedge centered on north

#### Scenario: Ground vehicle Side arcs

- **THEN** each side arc SHALL span 120°, and with Front and Rear (60° each) the arcs SHALL cover 360°

#### Scenario: Turret arc overrides chassis facing

- **GIVEN** an unlocked single turret
- **THEN** its arc SHALL be 360°, independent of chassis facing

#### Scenario: Locked turret reverts to Front arc

- **GIVEN** a Turret Locked critical
- **THEN** turret weapons SHALL use only the chassis Front arc

#### Scenario: Sponson forward-side arc

- **GIVEN** a left sponson turret
- **THEN** its arc SHALL be the 180° left-front hemisphere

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

### Requirement: Per-Hex Arc Classification For UI

A per-hex classifier SHALL return `front | left-side | right-side | rear | out-of-arc` so the UI can shade arcs without its own arc math. Off-map hexes SHALL return `out-of-arc`.

#### Scenario: Arc classifier returns front for forward wedge

- **GIVEN** a unit at (0,0) facing 0
- **THEN** the hex directly ahead SHALL be `front`

#### Scenario: Arc classifier returns rear for opposite wedge

- **THEN** a hex in the rear 180-degree wedge SHALL be `rear`

#### Scenario: Side arcs distinguish left from right

- **THEN** a hex to the left SHALL be `left-side` and one to the right `right-side`

#### Scenario: Out-of-map hex returns out-of-arc

- **THEN** an off-map hex SHALL be `out-of-arc`

### Requirement: Firing Arc Stamped on Every Attack Event

Every `AttackDeclared` and `AttackResolved` event from the weapon attack phase SHALL carry `firingArc: 'front' | 'left' | 'right' | 'rear'`. That phase is `src/simulation/runner/phases/weaponAttack.ts`, through `weaponAttackShotContext.ts`, `weaponAttackShots.ts` and `weaponAttackHitResolution.ts`. The arc SHALL be computed at declaration from the attacker's facing and the bearing to the target, using `determineArc` (`src/utils/gameplay/firingArcs.ts`) or `calculateFiringArc` (`src/utils/gameplay/firingArc.ts`). Hit-location resolution depends on this field.

#### Scenario: Atlas attacks target directly in front

- **GIVEN** an Atlas at (0,0) facing 0 and a target at (0,-3)
- **THEN** `AttackDeclared.firingArc` MUST be `'front'`, and `AttackResolved.hitLocation` MUST come from the front table in `src/utils/gameplay/hitLocation.ts`

#### Scenario: Locust attacks target directly behind attacker

- **GIVEN** a Locust facing 0 and a target at (0,3)
- **THEN** `firingArc` MUST be `'rear'`, resolved on the rear table

### Requirement: Side Arc Tie-Breaking on Hex Boundaries

A target exactly on an arc boundary SHALL go to the more restrictive arc, deterministically: front beats side, and side beats rear.

#### Scenario: Target on front-side boundary resolves to front

- **GIVEN** an attacker facing 0 and a target exactly on the 60° front/side boundary
- **THEN** the arc MUST be `'front'`

### Requirement: Determinism of Firing Arc Computation

Arc computation MUST be a pure function of (attacker hex, attacker facing, target hex). It MUST NOT use `Math.random`, `Date.now`, mutable global state or any other input.

#### Scenario: Same inputs produce same arc

- **GIVEN** attacker `(0,0)`, facing `2`, target `(3,-1)`
- **THEN** two calls MUST return the same arc

### Requirement: Firing Arc Overlay Label Density Bound

The arc overlay SHALL draw text labels only on a small bounded representative or boundary subset per arc, or as one legend entry, never on every in-arc hex. Below a configured zoom threshold it SHALL suppress per-hex labels in favor of the legend. Classification, legality, hit-location selection and per-hex fill and shape SHALL be unchanged for every in-arc hex.

#### Scenario: Long-range wide arc stamps a bounded label count

- **GIVEN** a weapon whose range puts several hundred hexes in one arc (e.g. 120° at range 18-23)
- **THEN** label count SHALL be bounded by a small per-arc constant, while fill and shape cover every in-arc hex

#### Scenario: Labels suppressed when zoomed out

- **WHEN** zoom is below the label threshold
- **THEN** per-hex labels SHALL be hidden, the legend SHALL remain, and fill and shape SHALL still show each arc

#### Scenario: Label thinning does not change arc classification

- **WHEN** labels are thinned
- **THEN** the hexes classified as Front, Left, Right, Rear and out-of-arc, and the hit-location arc, SHALL be unchanged

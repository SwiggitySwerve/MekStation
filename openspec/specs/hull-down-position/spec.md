# Hull-Down Position Specification

## Purpose

Hull-down defensive posture: entry, the source-backed +2 to-hit modifier, front-arc leg-hit redirection to center torso, firing and physical restrictions, and exit. `hullDown` is optional unit/target state defaulting to `false`, and is mutually exclusive with prone. Vehicle hull-down hit locations live in `combat-resolution`; other partial cover lives in `to-hit-resolution`.

Sources: Total Warfare pp.55-56. Code: `calculateHullDownModifier()` in `src/utils/gameplay/toHit/environmentModifiers.ts`; `determineHitLocationFromRoll()` in `src/utils/gameplay/hitLocation.ts`; hull-down deployment flag in `src/constants/scenario/templates.ts`.

## Requirements

### Requirement: Hull-Down Entry Conditions

The system SHALL allow a BattleMech to enter hull-down as a deliberate movement-phase action (the mech does not move) only in a hex with lower-body cover: a hill crest, a ridge or an elevation change. A prone mech SHALL NOT enter hull-down.

#### Scenario: Mech enters hull-down on hill crest

- **GIVEN** a BattleMech at the edge of an elevation change
- **WHEN** it enters hull-down during the movement phase
- **THEN** it SHALL be marked hull-down and stay stationary this turn

#### Scenario: Mech cannot enter hull-down on flat terrain

- **GIVEN** a BattleMech in a flat hex
- **WHEN** it attempts hull-down
- **THEN** the action SHALL be rejected and the unit SHALL NOT be hull-down

#### Scenario: Hull-down via deployment option

- **GIVEN** a scenario with hull-down deployment enabled
- **THEN** a defending unit MAY start the game hull-down in a valid terrain hex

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

### Requirement: Hull-Down Hit Location Modification

When the target is hull-down and the attack comes from the front arc, a rolled `left_leg`/`right_leg` SHALL become `center_torso`, and the result SHALL record that hull-down modified it. Each cluster hit is checked separately. Side and rear arcs are unaffected.

#### Scenario: Front-arc leg hit redirected to center torso

- **GIVEN** a hull-down target hit from the front arc with a leg result
- **THEN** the location SHALL be `center_torso` and marked as modified by hull-down

#### Scenario: Front-arc non-leg hits unaffected

- **GIVEN** a hull-down target hit from the front arc with a CT, LT, RT, LA, RA or head result
- **THEN** the rolled location SHALL be used

#### Scenario: Side and rear arc leg hits not affected

- **GIVEN** a hull-down target hit from the left, right or rear arc with a leg result
- **THEN** the leg hit SHALL apply normally

#### Scenario: Snake-eyes (roll of 2) front-arc still goes to CT

- **GIVEN** a hull-down target with a front-arc 2d6 roll of 2
- **THEN** the location SHALL be `center_torso` and the hit SHALL be marked critical

### Requirement: Firing Restrictions While Hull-Down

A hull-down mech SHALL be able to fire arm- and torso-mounted weapons, but SHALL NOT fire leg-mounted weapons or make physical attacks.

#### Scenario: Hull-down mech can fire torso and arm weapons

- **GIVEN** a hull-down mech with arm and torso weapons
- **THEN** those weapons SHALL be allowed to fire

#### Scenario: Hull-down mech cannot fire leg-mounted weapons

- **GIVEN** a hull-down mech with a leg-mounted weapon
- **WHEN** it attempts to fire that weapon
- **THEN** the attack SHALL be prevented with an error message

### Requirement: Exiting Hull-Down Position

A hull-down mech SHALL leave the position by moving: it stands at the start of its movement phase and may walk, run or jump. If it does not move, it stays hull-down and the modifiers continue.

#### Scenario: Mech exits hull-down by moving

- **GIVEN** a hull-down mech that moves during the movement phase
- **THEN** hull-down SHALL be cleared and the mech SHALL move normally

#### Scenario: Mech remains hull-down if no movement declared

- **GIVEN** a hull-down mech that does not move
- **THEN** it SHALL remain hull-down with modifiers applied

### Requirement: Hull-Down Firing Restrictions

The system SHALL prevent represented hull-down vehicle attackers from firing direct front-mounted weapons while preserving MegaMek's indirect-fire exception.

#### Scenario: Hull-down vehicle cannot directly fire front-mounted weapon

- **GIVEN** a hull-down vehicle attacker with a front-mounted weapon not declared indirect
- **WHEN** the player previews or declares an attack with it
- **THEN** the weapon SHALL be unavailable with a reason saying hull-down front-mounted weapons are blocked by terrain
- **AND** a commit containing only blocked front-mounted direct weapons SHALL emit an invalid attack before declaration

#### Scenario: Hull-down vehicle can still fire front-mounted weapon indirectly

- **GIVEN** a hull-down vehicle with an indirect-capable front-mounted weapon declared in indirect mode
- **THEN** the front-mount restriction SHALL NOT block it

### Requirement: Hull-Down Physical Attack Restrictions

The system SHALL prevent a represented hull-down attacker from kicking and SHALL show that restriction in physical attack projections before commit.

#### Scenario: Hull-down attacker cannot kick

- **GIVEN** a hull-down attacker with an adjacent target selected
- **WHEN** the map projects physical attack options
- **THEN** kick options SHALL be ineligible with a reason saying the attacker is hull-down

### Requirement: Standing Mek Hull-Down Entry Legality

The system SHALL treat standing Mek-style hull-down entry as a movement posture action that requires Mek-style movement, enough walk MP for the entry cost and a non-destroyed gyro before hull-down is applied.

#### Scenario: Standing Mek entry sets hull-down state

- **GIVEN** a standing Mek-style unit, not hull-down, with enough walk MP and no destroyed gyro
- **WHEN** it commits the Hull Down movement action
- **THEN** it SHALL become hull-down and remain not prone

#### Scenario: Blocked entry leaves posture unchanged

- **GIVEN** a unit that is prone, already hull-down, not Mek-style, short of walk MP or has a destroyed gyro
- **WHEN** it attempts Hull Down
- **THEN** the action SHALL be rejected with a player-facing reason and the prone and hull-down flags SHALL be unchanged

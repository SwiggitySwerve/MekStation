# aerospace-deployment Specification

## Purpose

Defines tactical aerospace flight: scenario environment, altitude bands, thrust-point velocity, safe/max thrust, forced forward motion, turn and altitude costs, takeoff/landing, stall and crash, air-to-air, air-to-ground, ground-to-air, dogfights, bomb drops, off-map exit/re-entry and grounded aero.

## Requirements

### Requirement: Scenario Environment Toggle

Each scenario SHALL carry `mapEnvironment: 'atmospheric' | 'space'`. Atmospheric SHALL apply terrain effects, velocity halving at landing, gravity assist on descent and stall at velocity 0; space SHALL omit all of these.

#### Scenario: Atmospheric stall at velocity 0

- **GIVEN** `mapEnvironment: 'atmospheric'`
- **WHEN** an airborne aero's `currentVelocity` reaches 0
- **THEN** a control roll SHALL trigger with reason `'Atmospheric stall at velocity 0'` and SHALL auto-fail

#### Scenario: Space environment — no stall at velocity 0

- **GIVEN** `mapEnvironment: 'space'`
- **WHEN** an aero's velocity reaches 0
- **THEN** no control roll SHALL trigger

#### Scenario: Atmospheric gravity assist on descent

- **WHEN** an atmospheric airborne aero descends one band
- **THEN** `nextVelocity` SHALL increase by 1

#### Scenario: Space environment — no gravity assist on descent

- **WHEN** a space aero descends one band
- **THEN** `nextVelocity` SHALL be unchanged

### Requirement: Altitude Bands

Tactical airborne aero SHALL use altitudes 0-10: 0 grounded, 1-3 low, 4-6 medium, 7-10 high. 11+ is orbit transition and out of scope; the resolver SHALL reject ascent above 10 and emit an `AerospaceOrbitTransitionAttempted` warning.

#### Scenario: Altitude tier classification

- **WHEN** the tier of an aero at altitude 5 is computed
- **THEN** it SHALL be `'medium'`

#### Scenario: Orbit transition rejected

- **GIVEN** an aero at altitude 10
- **WHEN** it attempts to ascend one band
- **THEN** the ascent SHALL be rejected, `AerospaceOrbitTransitionAttempted` emitted, and altitude SHALL stay 10

#### Scenario: Grounded aero is altitude 0

- **WHEN** an aero with `airborneState: 'grounded'` is read
- **THEN** `altitude` SHALL be 0

### Requirement: Velocity in Thrust Points

Airborne aero SHALL carry `currentVelocity` (entering the turn; drives forced-forward motion) and `nextVelocity` (after thrust spending). Velocity SHALL be in thrust points, each acceleration point changing it by ±1. At end of turn `currentVelocity ← nextVelocity`.

#### Scenario: Velocity carries across turns

- **WHEN** turn 4 begins after turn 3 ended with `nextVelocity = 8`
- **THEN** `currentVelocity` SHALL be 8

#### Scenario: Thrust accelerates velocity

- **WHEN** an aero at `currentVelocity = 6` spends 3 thrust accelerating
- **THEN** `nextVelocity` SHALL be 9

#### Scenario: Thrust decelerates velocity

- **WHEN** an aero at `currentVelocity = 9` spends 5 thrust decelerating
- **THEN** `nextVelocity` SHALL be 4

### Requirement: Safe vs Max Thrust

`safeThrust` SHALL be the construction thrust rating and `maxThrust = ceil(safeThrust × 1.5)`. Spending more than safeThrust in a turn SHALL trigger an end-of-turn control roll with +1 per excess point; spending more than maxThrust SHALL reject the movement declaration.

#### Scenario: Thrust within safeThrust — no control roll

- **GIVEN** `safeThrust = 6, maxThrust = 9`
- **WHEN** 6 thrust is spent
- **THEN** no control roll SHALL trigger

#### Scenario: Thrust > safeThrust triggers control roll

- **WHEN** the same aero spends 8 thrust
- **THEN** an end-of-turn control roll SHALL trigger with a +2 modifier

#### Scenario: Thrust > maxThrust rejected

- **WHEN** the same aero attempts 10 thrust
- **THEN** the declaration SHALL be rejected with `'Thrust exceeds max'`

### Requirement: Forced Forward Motion

An aero with `currentVelocity > 0` MUST move at least `currentVelocity` hexes in its facing direction, measured as the projection onto the facing vector (±60° drift allowed). Falling short SHALL trigger a control roll with reason `'Insufficient forward motion at velocity'`.

#### Scenario: Sufficient forward motion

- **WHEN** an aero at `currentVelocity = 6`, facing N, moves 6 hexes due N
- **THEN** the check SHALL pass with no control roll

#### Scenario: Insufficient forward motion

- **WHEN** the same aero moves only 4 hexes due N
- **THEN** a control roll SHALL trigger with `'Insufficient forward motion at velocity'`

#### Scenario: Projected distance via drift

- **WHEN** the same aero moves 7 hexes NE (60° drift)
- **THEN** projected distance SHALL be `7 × cos(60°) = 3.5 → 3` and the check SHALL fail (3 < 6)

### Requirement: Turn Cost

Each facing change of ≤60° SHALL cost 1 thrust; sharper turns SHALL consume multiple points sequentially (180° = 3). Turns MAY interleave with hex movement at hex boundaries.

#### Scenario: 60° turn costs 1 thrust

- **WHEN** the aero turns N → NE
- **THEN** 1 thrust SHALL be deducted

#### Scenario: 180° turn costs 3 thrust

- **WHEN** the aero turns N → S
- **THEN** 3 thrust SHALL be deducted

### Requirement: Altitude Change Cost

Ascending one band SHALL cost 2 thrust. Descending SHALL be free and, in atmosphere, SHALL add +1 `nextVelocity` per band. Ascending from altitude 0 SHALL be a separate `Takeoff` action.

#### Scenario: Ascend 0→2 costs 4 thrust

- **GIVEN** an aero at altitude 0 that already took off this turn
- **WHEN** it ascends 2 bands
- **THEN** 4 thrust SHALL be deducted

#### Scenario: Descend 5→3 gains 2 velocity (atmospheric)

- **WHEN** an atmospheric aero at altitude 5 with `nextVelocity = 6` descends 2 bands
- **THEN** no thrust SHALL be deducted and `nextVelocity` SHALL be 8

#### Scenario: Descend in space — no velocity change

- **WHEN** a space aero at altitude 5 with `nextVelocity = 6` descends 2 bands
- **THEN** `nextVelocity` SHALL remain 6

### Requirement: Takeoff and Landing

Takeoff from grounded (altitude 0) SHALL spend 2 thrust, set altitude 1 and `currentVelocity = safeThrust`, and require a control roll. Landing SHALL require altitude 1 and `currentVelocity ≤ safeThrust`; the aero SHALL roll forward hexes equal to landing velocity, then settle at altitude 0, velocity 0.

#### Scenario: Takeoff transition

- **GIVEN** a grounded aero at altitude 0 with safeThrust 6
- **WHEN** it declares Takeoff
- **THEN** 2 thrust SHALL be deducted, altitude SHALL be 1, `currentVelocity` 6
- **AND** `airborneState` SHALL be `'taking-off'` this turn and `'airborne'` next turn
- **AND** `AerospaceTakeoff` SHALL be emitted and a mandatory control roll performed

#### Scenario: Landing transition

- **GIVEN** an airborne aero at altitude 1, currentVelocity 4, safeThrust 6
- **WHEN** it declares Landing
- **THEN** `airborneState` SHALL become `'landing'`, it SHALL move 4 hexes forward, then altitude and `currentVelocity` SHALL be 0
- **AND** `AerospaceLanding` SHALL be emitted

#### Scenario: Landing rejected at high velocity

- **WHEN** an aero at altitude 1 with currentVelocity 9 and safeThrust 6 attempts Landing
- **THEN** it SHALL be rejected with `'Landing velocity exceeds safeThrust'` and must decelerate first

### Requirement: Stall and Crash

A failed control roll SHALL drop altitude by 1 band when altitude > 1. At altitude 1 it SHALL crash to altitude 0 with `currentVelocity × 5` damage split equally across all armor arcs and set `airborneState: 'grounded'`. In atmosphere, velocity 0 SHALL auto-fail any control roll.

#### Scenario: Control roll fail at altitude 5 — drop 1

- **WHEN** an aero at altitude 5 fails a control roll
- **THEN** altitude SHALL be 4 and `AerospaceControlRollFailed { newAltitude: 4 }` emitted

#### Scenario: Control roll fail at altitude 1 — crash

- **WHEN** an aero at altitude 1 with currentVelocity 4 fails a control roll
- **THEN** altitude SHALL be 0, crash damage 20 (5 per arc), `airborneState` `'grounded'`
- **AND** `AerospaceCrashed { damagePerArc: 5 }` SHALL be emitted

### Requirement: Air-to-Air Combat

Two airborne aero in the same hex with altitude difference ≤ 2 SHALL be eligible for air-to-air combat. Arc modifiers: forward +0, wing +1, aft +3; velocity differential SHALL add +1 per 2 points of difference. Hit location and damage SHALL delegate to `aerospaceResolveDamage` (combat-resolution).

#### Scenario: Forward-arc air-to-air shot

- **GIVEN** A and T at altitude 5 in the same hex, T in A's forward arc
- **WHEN** A attacks
- **THEN** the base SHALL be A's gunnery and the arc modifier +0

#### Scenario: Aft-arc shot — +3

- **WHEN** the same shot is made with T in A's aft arc
- **THEN** the arc modifier SHALL be +3

#### Scenario: Velocity differential modifier

- **WHEN** A (velocity 9) attacks T (velocity 3)
- **THEN** the modifier SHALL be `floor(6/2) = +3`

#### Scenario: Altitude diff > 2 — ineligible

- **WHEN** A at altitude 7 attacks T at altitude 3
- **THEN** it SHALL be rejected with `'Altitude difference exceeds engagement window (±2)'`

### Requirement: Air-to-Ground Combat

An airborne aero SHALL be able to attack ground units in hexes its movement path crosses this turn, using Nose-arc and Wing-arc forward-firing weapons only. To-hit: +2 base (extends Fly-Over Strafe Movement) plus altitude tier (low +0, medium +1, high +2).

#### Scenario: Air-to-ground at low altitude

- **WHEN** an ASF at altitude 2 strafes an enemy mech hex
- **THEN** the modifier SHALL be +2

#### Scenario: Air-to-ground at high altitude

- **WHEN** an ASF at altitude 8 strafes a ground hex
- **THEN** the modifier SHALL be +4

#### Scenario: Aft-arc weapon ineligible for air-to-ground

- **WHEN** an Aft-arc weapon is fired air-to-ground
- **THEN** it SHALL be rejected with `'Aft-arc weapon cannot fire air-to-ground'`

### Requirement: Ground-to-Air Combat

Ground units SHALL be able to fire any in-range direct-fire weapon at airborne aero with an altitude penalty: low +1, medium +2, high +3. Indirect-fire weapons (LRM Indirect mode, Arrow IV indirect, etc.) SHALL be rejected with `'Indirect-fire weapons cannot engage airborne targets'`.

#### Scenario: AC/20 fires at airborne aero at high altitude

- **WHEN** a mech fires an AC/20 at an ASF at altitude 8
- **THEN** the to-hit SHALL include +3

#### Scenario: LRM in Indirect mode rejected

- **WHEN** an LRM-15 with `weapon.mode: 'Indirect'` targets an airborne aero
- **THEN** the attack SHALL be rejected and a warning `'Indirect-fire weapons cannot engage airborne targets'` emitted

### Requirement: Dogfight Resolution

Opposing airborne aero in the same hex at the same altitude SHALL be able to dogfight. Only mutual declaration in the movement phase SHALL lock both to the hex for the turn; at end of movement, before air-to-air resolution, each SHALL get one forward-arc shot at the other. Either side MAY disengage next turn by not re-declaring.

#### Scenario: Mutual dogfight initiation

- **WHEN** A and B in the same hex and altitude each declare Dogfight against the other
- **THEN** both SHALL set `dogfightWith` to the other's ID, be locked to the hex, and `AerospaceDogfightInitiated` SHALL be emitted

#### Scenario: Dogfight shots resolve at end of movement phase

- **WHEN** the movement phase ends with A and B dogfighting
- **THEN** each SHALL get one forward-arc shot at the other, resolved through `aerospaceResolveDamage`

#### Scenario: Unilateral dogfight declaration — not committed

- **WHEN** A declares Dogfight against B and B does not reciprocate
- **THEN** no dogfight SHALL start and both MAY move normally

#### Scenario: Disengagement next turn

- **WHEN** a new turn begins after a dogfight and either side does not re-declare
- **THEN** both SHALL be free to move and `AerospaceDogfightDisengaged` SHALL be emitted

### Requirement: Bomb Drop Resolution

An airborne aero with loaded bombs SHALL be able to declare a bomb drop on a ground hex during movement. Bombs SHALL scatter per a 2d6 table with distance by tier (low 0-1, medium 1-2, high 2-3 hexes), and damage SHALL apply at the deviated hex per bomb explosives rules.

#### Scenario: Bomb at low altitude — minimal deviation

- **WHEN** an aero at altitude 2 drops an HE bomb on hex G
- **THEN** deviation SHALL be 0-1 hex

#### Scenario: Bomb at high altitude — large deviation

- **WHEN** an aero at altitude 9 drops an HE bomb on hex G
- **THEN** deviation SHALL be 2-3 hexes

#### Scenario: Bomb-drop event records both hexes

- **WHEN** a bomb declared at G deviates to G-SE on scatter roll 8
- **THEN** `AerospaceBombDropped { declaredHex: G, deviatedHex: G-SE, scatterRoll: 8, damage, bombType }` SHALL be emitted

### Requirement: Off-Map Exit and Re-Entry Tied to Altitude

`AerospaceExited` SHALL include `exitAltitude` and `exitVelocity`; re-entry SHALL restore both. The 2-turn re-entry delay SHALL be unchanged.

#### Scenario: Exit records altitude + velocity

- **WHEN** an aero exits at altitude 5, velocity 8
- **THEN** `AerospaceExited` SHALL include `exitAltitude: 5, exitVelocity: 8`

#### Scenario: Re-entry preserves altitude + velocity

- **WHEN** that aero re-enters at a board edge after the timer
- **THEN** it SHALL be at altitude 5 with currentVelocity 8

### Requirement: Grounded Aero Behaves as Ground Unit

A grounded aero (altitude 0) SHALL be targetable by ground fire with no altitude-tier modifier and SHALL use the standard aerospace arc hit table (Nose, Wings, Aft).

#### Scenario: Grounded aero hit by ground attacker

- **WHEN** a mech fires a Large Laser at a grounded ASF
- **THEN** no altitude penalty SHALL apply and hit location SHALL use the aerospace arc table

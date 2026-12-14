# heat-overflow-effects Specification

## Purpose

Defines heat-scale effects from one canonical constants module: to-hit thresholds, movement penalty, shutdown and ammo-explosion risk, TSM activation, shutdown/startup integration, pilot heat damage, per-phase application and heat-threshold UI events.

## Requirements

### Requirement: Heat Scale Thresholds

Heat effects SHALL use MegaMek canonical thresholds from the single module `src/constants/heat.ts`; duplicate tables in `src/utils/gameplay/toHit.ts` and `src/types/validation/HeatManagement.ts` SHALL be removed. To-hit: heat ≥ 8 → +1, ≥ 13 → +2, ≥ 17 → +3, ≥ 24 → +4. Movement penalty `floor(heat / 5)` MP. Shutdown TN `4 + floor((heat - 14) / 4) * 2` at heat ≥ 14. Use the ammunition targets under Ammunition Explosion Risk.

#### Scenario: Canonical heat scale table

- **WHEN** a mech's heat effects are calculated
- **THEN** to-hit SHALL come from the single module (+1 at 8, +2 at 13, +3 at 17, +4 at 24), movement penalty SHALL be `floor(heat / 5)`, shutdown TN `4 + floor((heat - 14) / 4) * 2` for heat ≥ 14, and ammo TN 4/6/8 at 19/23/28

#### Scenario: Single source of truth enforced

- **WHEN** to-hit, heat-phase shutdown or movement-penalty code looks up a threshold
- **THEN** it SHALL come from `src/constants/heat.ts` and no other module SHALL define conflicting constants

#### Scenario: Threshold boundary at heat 7 and 8

- **WHEN** to-hit is computed at heat 7 and heat 8
- **THEN** heat 7 SHALL get +0 and heat 8 +1

### Requirement: Movement Penalty Application

Heat SHALL reduce walk and run MP by `floor(heat / 5)`. With TSM active (heat ≥ 9), TSM's +2 walk SHALL combine with the penalty.

#### Scenario: Heat reduces movement using floor(heat/5) formula

- **WHEN** a Walk 5 / Run 8 mech is at heat 9
- **THEN** the penalty SHALL be 1, giving Walk 4 and Run 7

#### Scenario: Heat level 15 movement penalty

- **WHEN** a Walk 5 mech is at heat 15
- **THEN** the penalty SHALL be 3, giving Walk 2

#### Scenario: TSM interaction with heat

- **WHEN** a Walk 5 TSM mech is at heat 9
- **THEN** Walk SHALL be `5 + 2 − 1 = 6`

### Requirement: Shutdown Risk Calculation

The end-phase shutdown check SHALL use TN `4 + floor((heat - 14) / 4) * 2` on 2d6 (≥ TN avoids); at 30+ the mech SHALL shut down automatically with no roll.

#### Scenario: Shutdown avoidance roll with formula

- **WHEN** a mech at heat 20 makes its end-phase check
- **THEN** TN SHALL be `4 + 2 = 6` and a 2d6 roll ≥ 6 SHALL avoid shutdown

#### Scenario: Automatic shutdown at 30+

- **WHEN** a mech is at heat 30+ in the end phase
- **THEN** it SHALL shut down with no roll permitted

### Requirement: Ammunition Explosion Risk

The standard heat phase SHALL use [Heat-Induced Ammo Explosion](../ammo-explosion-system/spec.md#requirement-heat-induced-ammo-explosion) once per BattleMech. The examples assume no modifiers.

#### Scenario: Ammo explosion check at heat 19

- **WHEN** a mech with ammo at heat 19 is checked
- **THEN** TN SHALL be 4 and 2d6 ≥ 4 SHALL avoid explosion

#### Scenario: Ammo explosion check at heat 23

- **WHEN** the mech is at heat 23
- **THEN** TN SHALL be 6

#### Scenario: Ammo explosion check at heat 28

- **WHEN** the mech is at heat 28
- **THEN** TN SHALL be 8

#### Scenario: Ammunition check during automatic shutdown

- **WHEN** the mech is at heat 30+ in the end phase
- **THEN** a roll of 8 SHALL prevent an explosion despite shutdown

### Requirement: TSM Activation Threshold

TSM SHALL be active at heat ≥ 9 (+2 Walk MP, double physical damage) and deactivate below 9.

#### Scenario: TSM heat activation

- **WHEN** a TSM mech reaches heat 9+
- **THEN** TSM SHALL activate, Walk SHALL rise by 2 and physical damage SHALL double

#### Scenario: TSM deactivation

- **WHEN** heat drops below 9
- **THEN** TSM SHALL deactivate and movement and damage return to normal

### Requirement: Shutdown/Startup Mechanics

Heat overflow SHALL integrate the shutdown-startup-system rules: a check at heat ≥ 14 at end of heat phase with TN `4 + floor((heat - 14) / 4) * 2`, automatic shutdown at 30+, and a startup roll at turn start using the same formula.

#### Scenario: Shutdown check at heat 14+

- **WHEN** heat is 14+ at end of the heat phase
- **THEN** a shutdown check SHALL use TN `4 + floor((heat - 14) / 4) * 2`

#### Scenario: Automatic shutdown at heat 30+

- **WHEN** heat is 30+
- **THEN** the unit SHALL shut down without a roll

#### Scenario: Startup attempt at beginning of turn

- **WHEN** a shutdown unit starts its turn
- **THEN** it SHALL attempt startup with the same TN formula

### Requirement: Pilot Heat Damage

With damaged life support, the pilot SHALL take heat damage in the heat phase: 1 at heat 15-24, 2 at 25+. With functional life support (0 hits) there SHALL be no heat damage below heat 30.

#### Scenario: Pilot heat damage at heat 15-24

- **WHEN** heat is 15-24 with damaged life support
- **THEN** the pilot SHALL take 1

#### Scenario: Pilot heat damage at heat 25+

- **WHEN** heat is 25+ with damaged life support
- **THEN** the pilot SHALL take 2

#### Scenario: No pilot heat damage with functional life support

- **WHEN** life support has 0 hits
- **THEN** the pilot SHALL take no heat damage below heat 30

### Requirement: Consolidated Single Source of Truth

All heat thresholds SHALL be defined only in `constants/heat.ts`: `toHit.ts` local thresholds removed and `HeatManagement.ts` validation thresholds referencing it.

#### Scenario: Single heat effect table authority

- **WHEN** any system needs heat thresholds
- **THEN** it SHALL use `constants/heat.ts`, with `toHit.ts` local thresholds removed and `HeatManagement.ts` referencing the canonical source

### Requirement: Heat Effects Applied Each Heat Phase

Heat effects SHALL be evaluated every heat phase and at each trigger point.

#### Scenario: Movement penalty applied before next movement

- **WHEN** the heat phase completes for a unit at heat 15
- **THEN** effective walk MP SHALL drop by 3

#### Scenario: To-hit penalty applied on next attack

- **WHEN** a unit at heat 13 computes to-hit in the weapon phase
- **THEN** the heat modifier SHALL be +2

#### Scenario: Ammo explosion risk rolled at heat 19

- **WHEN** the heat phase checks a unit at heat 19 with explosive bins
- **THEN** one 2d6 roll SHALL test against TN 4 and failure SHALL trigger slot selection

#### Scenario: Pilot heat damage at heat 15

- **WHEN** the heat phase checks a BattleMech with damaged life support at heat 15
- **THEN** the pilot SHALL take 1

#### Scenario: Pilot heat damage at heat 25+

- **WHEN** the heat phase checks a BattleMech with damaged life support at heat 25
- **THEN** the pilot SHALL take 2

### Requirement: Heat Threshold Events For UI

Heat overflow SHALL emit structured threshold events so the UI subscribes to transitions without polling.

#### Scenario: HeatChanged event carries old and new thresholds

- **WHEN** `HeatChanged` emits
- **THEN** it SHALL carry `previousHeat`, `currentHeat`, `previousThreshold`, `currentThreshold`, thresholds being `normal | warm | hot | overheat | critical`

#### Scenario: AmmoExplosionRiskEntered fires on threshold cross

- **WHEN** heat enters the ammo-explosion-risk range
- **THEN** `AmmoExplosionRiskEntered` SHALL emit, and `AmmoExplosionRiskExited` SHALL emit when it leaves

#### Scenario: Startup event carries pass/fail outcome

- **WHEN** a shutdown unit's restart emits `Startup`
- **THEN** it SHALL carry `success: boolean` so the UI can pick the pulse variant

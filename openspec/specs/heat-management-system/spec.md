# heat-management-system Specification

## Purpose

Defines BattleMech heat management: terrain and water cooling, per-turn heat generation from movement, firing and engine damage, dissipation from real heat sinks, non-negative heat, and TSM walk MP combined with the heat penalty.

Terrain utilities live in `src/utils/gameplay/heat.ts`; related behavior is in `gameSession.ts`, `movement.ts` and `constants/heat.ts`.

## Requirements

### Requirement: Water Cooling Bonus

Standing in water SHALL add dissipation: depth 1 +2, depth 2+ +4, depth ≤ 0 none.

#### Scenario: Standing in water depth 1

- **WHEN** a unit stands in depth-1 water
- **THEN** dissipation SHALL rise by 2

#### Scenario: Standing in water depth 2+

- **WHEN** a unit stands in depth-2+ water
- **THEN** dissipation SHALL rise by 4

#### Scenario: No water

- **WHEN** water depth is 0 or negative
- **THEN** the bonus SHALL be 0

### Requirement: Terrain Heat Effects

Net terrain heat SHALL be the sum of each feature's effect from `TERRAIN_PROPERTIES`; water contributes `−(water cooling bonus)`; no features gives 0.

#### Scenario: Water terrain cooling

- **WHEN** terrain includes water
- **THEN** its heat effect SHALL be the water cooling bonus × −1

#### Scenario: Multiple terrain features

- **WHEN** a hex has several features
- **THEN** their `TERRAIN_PROPERTIES` heat effects SHALL be summed

#### Scenario: No terrain features

- **WHEN** the features array is empty
- **THEN** net heat SHALL be 0

### Requirement: Total Heat Dissipation Calculation

Total dissipation SHALL be base heat sinks plus the water bonus taken from the water feature's level.

#### Scenario: Heat dissipation with water

- **WHEN** a water feature is present
- **THEN** total SHALL be base sinks plus the bonus from its level

#### Scenario: Heat dissipation without water

- **WHEN** no water feature is present
- **THEN** total SHALL be base sinks only

### Requirement: Per-Turn Heat Generation

The heat phase SHALL accumulate movement, firing, engine damage (+5 per hit) and environmental heat, emitting `HeatGenerated` per source. Standard BattleMech movement adds 0 when stationary, 1 walking, 2 running and `max(3, hexes jumped)` for a jump.

For jump jets, subtract the Partial Wing bonus before applying the engine minimum. Improved jets halve the adjusted distance rounded up. Prototype improved jets double it and require at least 6 heat. An XXL engine doubles its input with a minimum of 6. Add 1 for damaged coolant. Disposable jets generate only that extra heat. Mechanical jump boosters skip this jump calculation.

MegaMek `48fcb2f64`, `HeatResolver.java:101–104`, `Mek.java:2036–2057` and `Engine.java:747–752`.

#### Scenario: Movement heat applied

- **WHEN** the heat phase runs for a unit that walked
- **THEN** it SHALL gain +1 and `HeatGenerated` SHALL have source `Movement`, amount 1

#### Scenario: Running heat

- **WHEN** the unit ran
- **THEN** it SHALL gain +2

#### Scenario: Standard jump heat uses distance traveled

- **WHEN** a standard unit with 7 jump MP jumps 5 hexes
- **THEN** it SHALL gain +5

#### Scenario: Short jump still costs 3

- **WHEN** a 2-jump-MP unit jumped 2 hexes
- **THEN** it SHALL gain +3

#### Scenario: Engine-hit contribution

- **WHEN** a unit has 2 engine hits
- **THEN** it SHALL gain +10

### Requirement: Dissipation From Real Heat Sinks

Dissipation SHALL come from the actual sink count (engine-integrated + external − destroyed), not a constant.

#### Scenario: Standard mech with 10 single sinks

- **WHEN** a mech has 10 intact single sinks
- **THEN** dissipation SHALL be 10

#### Scenario: Double heat sinks

- **WHEN** a mech has 10 intact IS double sinks
- **THEN** dissipation SHALL be 20

#### Scenario: Destroyed sinks excluded

- **WHEN** 3 of 10 single sinks are destroyed
- **THEN** dissipation SHALL be 7

### Requirement: Water Cooling Bonus Applied

Standing in water SHALL add the water bonus to dissipation: depth 1 +2, depth 2+ +4.

#### Scenario: Water depth 1

- **WHEN** a mech in depth-1 water dissipates
- **THEN** +2 SHALL be added

#### Scenario: Water depth 2+

- **WHEN** a mech in depth-2+ water dissipates
- **THEN** +4 SHALL be added

### Requirement: Heat Level Non-Negative

Heat SHALL never go below 0; excess dissipation clamps to 0.

#### Scenario: Overdissipation clamps

- **WHEN** a unit at heat 3 dissipates 10
- **THEN** heat SHALL be 0, not −7

### Requirement: Real Weapon Heat Accumulation

Firing heat SHALL sum each fired weapon's catalog `heat`. The `weapons.length * 10` approximation SHALL NOT remain in production code.

#### Scenario: Firing multiple weapons sums real heats

- **WHEN** a unit fires a PPC (10) and two Medium Lasers (3 each)
- **THEN** firing heat SHALL be 16

#### Scenario: No firing produces no heat

- **WHEN** a unit fires nothing
- **THEN** firing heat SHALL be 0

#### Scenario: Legacy approximation removed

- **WHEN** production heat code is searched for `weapons.length * 10`
- **THEN** no occurrence SHALL remain

### Requirement: TSM Walk-MP Combined With Heat Penalty

With TSM active (heat ≥ 9), walk MP SHALL follow Total Warfare: base + 2 (TSM) − `floor(heat / 5)` (heat penalty, from heat 5+), floored at 0. `getEffectiveWalkMP(baseWalkMP, currentHeat, hasTSM)` in `src/utils/gameplay/movement/calculations.ts` SHALL be the single integration point for `isTSMActive` and `getHeatMovementPenalty`.

#### Scenario: TSM-active mech at heat 9 walks base + 2 − heat penalty

- **WHEN** a TSM mech with base walk 4 is at heat 9
- **THEN** `getEffectiveWalkMP(4, 9, true)` SHALL return `4 + 2 − 1 = 5`

#### Scenario: TSM is dormant at heat 0

- **WHEN** the same mech is at heat 0
- **THEN** `getEffectiveWalkMP(4, 0, true)` SHALL return 4 (TSM dormant below heat 9)

#### Scenario: Non-TSM mech at heat 9 receives only heat penalty

- **WHEN** a non-TSM mech with base walk 4 is at heat 9
- **THEN** `getEffectiveWalkMP(4, 9, false)` SHALL return 3

#### Scenario: Effective walk MP floors at 0 for severe overheat

- **WHEN** a non-TSM mech with base walk 4 is at heat 30
- **THEN** `getEffectiveWalkMP(4, 30, false)` SHALL return 0 (penalty 6 clamps)

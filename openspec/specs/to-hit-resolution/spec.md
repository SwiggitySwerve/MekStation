# to-hit-resolution Specification

## Purpose

To-hit calculation for weapon attacks and hit-location determination. Modifiers from gunnery, range, movement, heat, unit state, terrain, damage, equipment, quirks, SPAs and environment are summed into a target number for 2d6, and arc-specific tables turn hits into locations. Modifier calculation is pure: each optional modifier returns `IToHitModifierDetail | null`. Quirk, SPA, environment and terrain modifiers come from `quirk-combat-integration`, `spa-combat-integration`, `environmental-combat-modifiers` and `terrain-system`.

Sources: Total Warfare pp.43-46; TechManual p.113 (prone), p.115 (TMM). Code: `src/utils/gameplay/toHit/`, `src/utils/gameplay/hitLocation.ts`.

## Requirements

### Requirement: Base Gunnery Skill Modifier

The system SHALL use the pilot's gunnery skill as the base to-hit target number.

#### Scenario: Gunnery 4 pilot base to-hit

- **THEN** gunnery 4 SHALL give a base of 4

#### Scenario: Gunnery 2 elite pilot base to-hit

- **THEN** gunnery 2 SHALL give a base of 2

### Requirement: Range Bracket Modifiers

The system SHALL calculate each mount's bracket separately. Short adds 0, Medium adds 2, Long adds 4 and Extreme adds 6. Beyond the last represented bracket the range modifier is infinite and the attack is impossible. A shared volley summary SHALL NOT replace an individual mount's recorded number. Historical events without per-mount results retain their shared number.

On a ground map, use the shortest distance between occupied hexes. A grounded DropShip occupies its center and six neighbors. The [line of sight](../../../src/utils/gameplay/lineOfSight.RULES.md) may use a different pair of hexes. See MegaMek `48fcb2f64a1b`, `Compute.java:1311–1319,1562–1587,1600–1657,2003–2017,2114–2124` and `Dropship.java:581–589`. Extreme range remains a MekStation option choice.

#### Scenario: Two mounts in one category have different brackets

- **GIVEN** gunnery 4, range 7, profiles 3/6/9 and 5/10/15 and no other modifiers
- **THEN** the first mount requires 8 and the second requires 6 in either declaration order
- **AND** an eligible C3 spotter four hexes from the target changes those numbers to 6 and 4

#### Scenario: Zero range against a different unit

- **WHEN** the closest distance is zero
- **THEN** a conventional platoon's personal weapon and a Battle Armor mount can fire
- **AND** a conventional field piece, a TAG designator or an ordinary BattleMech laser cannot use the personal-weapon exception
- **AND** the personal weapon uses the infantry range table, including any applicable point-blank and support penalties from the recorded secondary
- **AND** a regular suit mount keeps its own minimum range

See MegaMek `48fcb2f64a1b`, `Compute.java:1317,1538–1548,1676–1686,1724–1875`. The [represented cases and limits](../../../src/utils/gameplay/weaponAttackBuilder.RULES.md#declared-trajectory-and-family-inputs) exclude disposable-weapon encumbrance and other zero-range exceptions.

#### Scenario: Short range no modifier

- **THEN** short range SHALL add +0

#### Scenario: Medium range modifier

- **THEN** medium range (> short, ≤ medium) SHALL add +2

#### Scenario: Long range modifier

- **THEN** long range (> medium, ≤ long) SHALL add +4

#### Scenario: Extreme range modifier

- **THEN** extreme range (> long, ≤ extreme) SHALL add +6

#### Scenario: Out of range impossible

- **THEN** beyond extreme range the range term SHALL be infinite and the mount unavailable

### Requirement: Minimum Range Penalty

For a ground-to-ground attack using standard weapon ranges, the system SHALL add `minimumRange - distance + 1` when the mount has a positive minimum and the actual distance is at or below it. A better C3 bracket does not change that distance. See MegaMek `48fcb2f64a1b`, `Compute.java:1653–1657,1669–1686`.

#### Scenario: Inside minimum range penalty

- **THEN** minimum range 3 at range 1 SHALL add +3

#### Scenario: At minimum range

- **THEN** minimum range 3 at range 3 SHALL add +1

#### Scenario: Beyond minimum range no penalty

- **THEN** minimum range 3 at range 5 SHALL add nothing

### Requirement: Attacker Movement Modifiers

The system SHALL apply attacker movement modifiers: stationary +0, walked +1, ran +2, jumped +3.

#### Scenario: Stationary attacker no penalty

- **THEN** a stationary attacker SHALL add +0

#### Scenario: Walking attacker penalty

- **THEN** a walking attacker SHALL add +1

#### Scenario: Running attacker penalty

- **THEN** a running attacker SHALL add +2

#### Scenario: Jumping attacker penalty

- **THEN** a jumping attacker SHALL add +3

### Requirement: Target Movement Modifier (TMM)

The system SHALL apply a target-movement modifier based on the number of hexes the target moved this turn, using the TechManual p.115 bracket table.

The standard bracket table SHALL be 0–2 hexes → +0, 3–4 → +1, 5–6 → +2, 7–9 → +3, 10–17 → +4, 18–24 → +5, 25 or more → +6. A jumping or airborne non-aerospace target adds +1 once.

MegaMek `48fcb2f64`, `Compute.java:3123–3145`, citing Total Warfare p. 117.

The previous approximation `ceil(hexesMoved / 5)` SHALL NOT be used.

#### Scenario: Target moved 0 hexes

- **THEN** 0 hexes SHALL give +0

#### Scenario: Target moved 3 hexes

- **THEN** 3 hexes SHALL give +1

#### Scenario: Target moved 9 hexes

- **THEN** 9 hexes SHALL give +3

#### Scenario: Target moved 17 hexes

- **THEN** 17 hexes SHALL give +4

#### Scenario: Target moved 25 hexes

- **THEN** 25 hexes SHALL give +6

#### Scenario: Bracket boundary transitions

- **THEN** 2 hexes SHALL give +0 and 3 hexes SHALL give +1

### Requirement: Heat Modifiers

The system SHALL apply a cumulative heat-based to-hit penalty using the MegaMek canonical thresholds as the single source of truth.

Thresholds: heat ≥ 8 → +1, heat ≥ 13 → +2, heat ≥ 17 → +3, heat ≥ 24 → +4. Penalties are not additive across thresholds — the highest applicable threshold SHALL determine the modifier.

The duplicate threshold tables previously defined in `src/utils/gameplay/toHit.ts` and `src/types/validation/HeatManagement.ts` SHALL be removed. `src/constants/heat.ts` SHALL be the single source of truth.

#### Scenario: Heat 7 (below first threshold)

- **THEN** heat 7 SHALL give +0

#### Scenario: Heat 8 (first threshold)

- **THEN** heat 8 SHALL give +1

#### Scenario: Heat 13 (second threshold)

- **THEN** heat 13 SHALL give +2

#### Scenario: Heat 17 (third threshold)

- **THEN** heat 17 SHALL give +3

#### Scenario: Heat 24 (fourth threshold)

- **THEN** heat 24 SHALL give +4

#### Scenario: Heat 40 (above all thresholds)

- **THEN** heat 40 SHALL give +4

### Requirement: Target Prone Modifier

The system SHALL apply the target-prone modifier based on the attacker's range to the prone target, per TechManual p.113: -2 when the attacker is adjacent (range ≤ 1), +1 when farther away, and 0 for a standing target.

#### Scenario: Adjacent attacker against prone target

- **THEN** a prone target at distance 1 SHALL give -2

#### Scenario: Attacker 2 hexes away from prone target

- **THEN** a prone target at distance 2 SHALL give +1

#### Scenario: Attacker at long range against prone target

- **THEN** a prone target at distance 12 SHALL give +1

#### Scenario: Standing target receives no prone modifier

- **THEN** a non-prone target SHALL give 0

### Requirement: Target Immobile Modifier

The system SHALL apply -4 against an immobile target (shutdown, unconscious pilot).

#### Scenario: Immobile target easier to hit

- **THEN** an immobile target SHALL give -4

### Requirement: Partial Cover Modifier

Ordinary partial cover SHALL add +1 for an eligible standing BattleMech. Under the [MekStation defaults](../../planning/CAMPAIGN-HOUSE-RULES.md#first-two-settings), hull-down replaces that modifier with +2 when cover qualifies.

The engines SHALL derive cover from the effective board. Depth-one water or a level-one building in the target hex can supply it. On a direct line an adjacent obstruction must reach the target's height, and the attacker must be no higher. Prone and non-Mech targets cannot receive this standing cover. See MegaMek `48fcb2f64a1b`, `PartialCover.java:44–48,59–64,83–93`, `WeaponAttackAction.java:783–804`, `ComputeToHit.java:699–710` and `LosEffects.java:1142–1157,1770–1809`.

#### Scenario: Partial cover penalty

- **THEN** a target in partial cover SHALL give +1

#### Scenario: Runner derives partial cover from target-hex terrain

- **GIVEN** a simulated attack and a board where the target hex provides cover
- **THEN** the target SHALL be marked in partial cover and the +1 SHALL appear in the `AttackDeclared` modifier breakdown

#### Scenario: No board means no partial cover

- **GIVEN** no encounter board
- **THEN** the target SHALL NOT be in partial cover

### Requirement: Partial Cover Leg-Hit Conversion

After any hull-down redirection, a covered leg hit SHALL resolve as a miss against the intended target. The firing unit still spends its resources. Apply the resolved damage once to the identified [damageable cover](../../../src/utils/gameplay/damageableCover.RULES.md), if any. See Total Warfare p. 53 and MegaMek `48fcb2f64a1b`, `WeaponHandler.java:1607–1645,1668–1692,1716`.

#### Scenario: Leg hit on a covered target becomes a miss

- **GIVEN** a confirmed hit on a partial-cover target rolling `left_leg` or `right_leg`
- **THEN** `AttackResolved` SHALL report `hit: false` and the intended target SHALL take no damage

#### Scenario: An intervening grounded DropShip absorbs a leg hit

- **WHEN** the selected line identifies a grounded DropShip with known hull and armor as the cover
- **THEN** the resolver SHALL apply a native hit to the ship, retaining the original shooter for credit
- **AND** a second hit SHALL use the remaining armor and SHALL NOT credit another destruction of the same ship
- **AND** a legacy blocker missing its required damage data SHALL still protect the target, with no damage assigned to either unit

#### Scenario: Non-leg hit on a covered target still applies

- **THEN** a non-leg location SHALL resolve as a hit with normal damage

#### Scenario: Attack-event count invariant preserved

- **THEN** the conversion SHALL still emit one `AttackResolved`, keeping `AttackDeclared` and `AttackResolved` counts equal at match end

### Requirement: Terrain Modifiers

The system SHALL add terrain modifiers cumulatively: +1 per intervening light woods hex, +2 per intervening heavy woods hex, +1 for a target in light woods and +2 for a target in heavy woods.

#### Scenario: Intervening light woods

- **THEN** 1 intervening light woods hex SHALL add +1

#### Scenario: Intervening heavy woods

- **THEN** 1 intervening heavy woods hex SHALL add +2

#### Scenario: Target in light woods

- **THEN** a target in light woods SHALL add +1

#### Scenario: Target in heavy woods

- **THEN** a target in heavy woods SHALL add +2

#### Scenario: Multiple intervening hexes cumulative

- **THEN** 2 intervening light woods hexes SHALL add +2

### Requirement: Pilot Wound Modifier

The system SHALL use the battle's ranged penalty for each effective BattleMech pilot wound. [MekStation v1](../../planning/CAMPAIGN-HOUSE-RULES.md#first-two-settings) defaults to +1. Selecting zero leaves base gunnery and non-ranged rolls unchanged. [Pain Resistance](../spa-combat-integration/spec.md#requirement-misc-spa--pain-resistance) SHALL leave the wound count for this calculation unchanged.

#### Scenario: Default wound penalty

- **WHEN** the battle uses the default and the attacking BattleMech pilot has one or three wounds
- **THEN** the modifier SHALL be +1 or +3 respectively

#### Scenario: Pain Resistance leaves the ranged penalty unchanged

- **WHEN** a BattleMech pilot with two wounds and Pain Resistance fires
- **THEN** the modifier SHALL be +2 by default and absent at zero

### Requirement: Secondary Target Modifier

The system SHALL apply +1 for a secondary target in the front arc and +2 outside it.

#### Scenario: Secondary target front arc penalty

- **THEN** a front-arc secondary target SHALL add +1

#### Scenario: Secondary target other arc penalty

- **THEN** a secondary target outside the front arc SHALL add +2

### Requirement: Targeting Computer Modifier

The system SHALL apply -1 when the attacker has a targeting computer.

#### Scenario: Targeting computer bonus

- **THEN** a targeting computer SHALL give -1

### Requirement: Sensor Damage Modifier

The system SHALL apply +1 per sensor hit. For a ProtoMech, cap effective head hits at two and count a destroyed head as two. Use the [sensor restrictions](../../../src/utils/gameplay/protomech/sensorRestrictions.RULES.md) for each mount. See MegaMek `48fcb2f64a1b`, `ProtoMek.java:178–179,316–326`, `Entity.java:13871–13928` and `Compute.java:1562–1587,1600–1650,2519–2526`.

#### Scenario: 1 sensor hit penalty

- **THEN** 1 sensor hit SHALL add +1

#### Scenario: 2 sensor hits penalty

- **THEN** 2 sensor hits SHALL add +2

#### Scenario: A ProtoMech loses its head sensors

- **WHEN** the attacker has two effective head hits
- **THEN** Short and Medium remain available at +2
- **AND** Long and Extreme are unavailable unless C3 actually improves the bracket after any Extreme adjustment
- **AND** an indirect spotter cannot grant that C3 benefit

The optional LOS bracket and the separate arm and main-gun restrictions in `Compute.java:2528–2547` are not represented by this head-sensor rule.

### Requirement: Actuator Damage Modifier

The system SHALL apply cumulative arm actuator penalties: shoulder +4, upper arm +1, lower arm +1.

#### Scenario: Shoulder destroyed penalty

- **THEN** a destroyed shoulder SHALL add +4

#### Scenario: Upper arm destroyed penalty

- **THEN** a destroyed upper arm actuator SHALL add +1

#### Scenario: Lower arm destroyed penalty

- **THEN** a destroyed lower arm actuator SHALL add +1

#### Scenario: All arm actuators destroyed cumulative

- **THEN** all three destroyed SHALL add +6

### Requirement: Attacker Prone Modifier

The system SHALL apply +2 when the attacker is prone.

#### Scenario: Attacker prone penalty

- **THEN** a prone attacker SHALL add +2

### Requirement: Indirect Fire Modifier

The system SHALL apply +1 for indirect fire, plus +1 if the spotter walked.

#### Scenario: Indirect fire base penalty

- **THEN** indirect fire with a stationary spotter SHALL add +1

#### Scenario: Indirect fire with spotter walked

- **THEN** indirect fire with a walking spotter SHALL add +2

### Requirement: Called Shot Modifier

The system SHALL apply +3 for a called shot, or +2 with the Sharpshooter SPA.

#### Scenario: Called shot penalty

- **THEN** a called shot SHALL add +3

#### Scenario: Sharpshooter SPA reduces called shot penalty

- **THEN** a called shot with Sharpshooter SHALL add +2

### Requirement: Called Shot via Teammate Spotter (OPTIONAL)

When a friendly teammate with line of sight to the target designates a called shot location, the to-hit resolution system SHALL allow the shooter to fire a called shot at that location with NO called shot to-hit penalty. The standard called shot penalty of +3 SHALL be waived entirely when a valid teammate spotter designates the location. This mechanic is OPTIONAL — implementations MAY leave the `teammateCalledShot` flag disabled to fall back to the standard +3 penalty.

This is a house rule: no TotalWarfare, TechManual or TacOps source defines it (the only spotter rule is indirect fire, TW p. 111), and MegaMek does not implement it. Prerequisites: the spotter is a different, friendly unit on the shooter's team with LOS to the target; the shooter has a valid attack (LOS or indirect); and `teammateCalledShot` is set on `IAttackerState`.

#### Scenario: Teammate designates called shot location — no penalty

- **GIVEN** a teammate with LOS designates a location
- **THEN** the called-shot penalty SHALL be +0 and the hit SHALL land on the designated location per normal called-shot resolution

#### Scenario: No teammate spotter — standard called shot penalty

- **THEN** without a designation the called-shot penalty SHALL be +3

#### Scenario: Sharpshooter SPA with teammate spotter

- **THEN** with a designation and Sharpshooter the penalty SHALL be +0; it cannot go below +0

#### Scenario: Sharpshooter SPA without teammate spotter

- **THEN** Sharpshooter without a designation SHALL give +2

#### Scenario: Indirect fire spotter does not grant called shot benefit

- **THEN** an indirect-fire spotter designation SHALL NOT grant called-shot targeting without explicit `teammateCalledShot`

### Requirement: Quirk Modifiers Integration

The system SHALL integrate quirk-based to-hit modifiers from quirk-combat-integration.

#### Scenario: Improved Targeting Short quirk

- **THEN** Improved Targeting (Short) at short range SHALL give -1

#### Scenario: Poor Targeting Medium quirk

- **THEN** Poor Targeting (Medium) at medium range SHALL give +1

#### Scenario: Distracting target quirk

- **THEN** attacks against a Distracting target SHALL add +1

#### Scenario: Sensor Ghosts attacker quirk

- **THEN** an attacker with Sensor Ghosts SHALL add +1 to its own attacks

#### Scenario: Multi-Trac eliminates front arc secondary penalty

- **THEN** Multi-Trac SHALL reduce the front-arc secondary-target penalty to 0

### Requirement: SPA Modifiers Integration

The system SHALL integrate SPA-based to-hit modifiers from spa-combat-integration. Quirk and SPA reductions of the same penalty (e.g. Multi-Trac and Multi-Tasker on the secondary-target penalty) may both apply.

#### Scenario: Weapon Specialist SPA

- **THEN** Weapon Specialist (Medium Laser) firing a Medium Laser SHALL give -2

#### Scenario: Range Master SPA zeroes range modifier

- **THEN** Range Master (Medium) at medium range SHALL make the range modifier 0

#### Scenario: Sniper SPA halves range modifiers

- **THEN** Sniper at long range SHALL make the range modifier +2

#### Scenario: Multi-Tasker SPA reduces secondary penalty

- **THEN** Multi-Tasker SHALL reduce the front-arc secondary-target penalty to 0

### Requirement: Environmental Modifiers Integration

The system SHALL integrate environmental modifiers from environmental-combat-modifiers.

#### Scenario: Night combat modifier

- **THEN** night SHALL add +2

#### Scenario: Light rain modifier

- **THEN** light rain SHALL add +1

#### Scenario: Heavy fog modifier

- **THEN** heavy fog SHALL add +2

### Requirement: Modifier Aggregation

The system SHALL sum all applicable modifiers into the final target number, capping it at 13 (impossible).

#### Scenario: Simple attack aggregation

- **THEN** gunnery 4 + medium range 2 + walking 1 SHALL give 7

#### Scenario: Complex attack aggregation

- **GIVEN** gunnery 4, 1 wound, long range, running, heat 15, target moved 5 hexes into light woods
- **THEN** the to-hit SHALL be 4 + 4 + 2 + 2 + 1 + 2 + 1 = 16

#### Scenario: To-hit capped at 13 (impossible)

- **THEN** a total of 15 SHALL be capped at 13 and marked impossible

### Requirement: Probability Calculation

The system SHALL calculate hit probability using the 2d6 PROBABILITY_TABLE.

#### Scenario: To-hit 2 probability 100%

- **THEN** TN 2 SHALL give 1.0

#### Scenario: To-hit 7 probability 58.3%

- **THEN** TN 7 SHALL give 21/36

#### Scenario: To-hit 10 probability 16.7%

- **THEN** TN 10 SHALL give 6/36

#### Scenario: To-hit 12 probability 2.8%

- **THEN** TN 12 SHALL give 1/36

#### Scenario: To-hit 13+ probability 0%

- **THEN** TN 13 or higher SHALL give 0

### Requirement: Front Arc Hit Location Table

The system SHALL use the front table (2d6): 2 CT (critical), 3-4 RA, 5 RL, 6 RT, 7 CT, 8 LT, 9 LL, 10-11 LA, 12 head (critical).

#### Scenario: Front arc roll 2 center torso critical

- **THEN** roll 2 SHALL hit center_torso, marked critical

#### Scenario: Front arc roll 3-4 right arm

- **THEN** roll 3 or 4 SHALL hit right_arm

#### Scenario: Front arc roll 5 right leg

- **THEN** roll 5 SHALL hit right_leg

#### Scenario: Front arc roll 6 right torso

- **THEN** roll 6 SHALL hit right_torso

#### Scenario: Front arc roll 7 center torso

- **THEN** roll 7 SHALL hit center_torso

#### Scenario: Front arc roll 8 left torso

- **THEN** roll 8 SHALL hit left_torso

#### Scenario: Front arc roll 9 left leg

- **THEN** roll 9 SHALL hit left_leg

#### Scenario: Front arc roll 10-11 left arm

- **THEN** roll 10 or 11 SHALL hit left_arm

#### Scenario: Front arc roll 12 head

- **THEN** roll 12 SHALL hit head, marked critical

### Requirement: Left Side Arc Hit Location Table

The system SHALL use the left table (2d6): 2 LT (critical), 3 LL, 4-5 LA, 6 LL, 7 LT, 8 CT, 9 RT, 10 RA, 11 RL, 12 head (critical).

#### Scenario: Left arc roll 2 left torso critical

- **THEN** roll 2 SHALL hit left_torso, marked critical

#### Scenario: Left arc roll 3 left leg

- **THEN** roll 3 SHALL hit left_leg

#### Scenario: Left arc roll 4-5 left arm

- **THEN** roll 4 or 5 SHALL hit left_arm

#### Scenario: Left arc roll 6 left leg

- **THEN** roll 6 SHALL hit left_leg

#### Scenario: Left arc roll 7 left torso

- **THEN** roll 7 SHALL hit left_torso

#### Scenario: Left arc roll 8 center torso

- **THEN** roll 8 SHALL hit center_torso

#### Scenario: Left arc roll 9 right torso

- **THEN** roll 9 SHALL hit right_torso

#### Scenario: Left arc roll 10 right arm

- **THEN** roll 10 SHALL hit right_arm

#### Scenario: Left arc roll 11 right leg

- **THEN** roll 11 SHALL hit right_leg

#### Scenario: Left arc roll 12 head

- **THEN** roll 12 SHALL hit head, marked critical

### Requirement: Right Side Arc Hit Location Table

The system SHALL use the right table (2d6): 2 RT (critical), 3 RL, 4-5 RA, 6 RL, 7 RT, 8 CT, 9 LT, 10 LA, 11 LL, 12 head (critical).

#### Scenario: Right arc roll 2 right torso critical

- **THEN** roll 2 SHALL hit right_torso, marked critical

#### Scenario: Right arc roll 3 right leg

- **THEN** roll 3 SHALL hit right_leg

#### Scenario: Right arc roll 4-5 right arm

- **THEN** roll 4 or 5 SHALL hit right_arm

#### Scenario: Right arc roll 6 right leg

- **THEN** roll 6 SHALL hit right_leg

#### Scenario: Right arc roll 7 right torso

- **THEN** roll 7 SHALL hit right_torso

#### Scenario: Right arc roll 8 center torso

- **THEN** roll 8 SHALL hit center_torso

#### Scenario: Right arc roll 9 left torso

- **THEN** roll 9 SHALL hit left_torso

#### Scenario: Right arc roll 10 left arm

- **THEN** roll 10 SHALL hit left_arm

#### Scenario: Right arc roll 11 left leg

- **THEN** roll 11 SHALL hit left_leg

#### Scenario: Right arc roll 12 head

- **THEN** roll 12 SHALL hit head, marked critical

### Requirement: Rear Arc Hit Location Table

The system SHALL use the rear table (2d6) against rear armor: 2 CT rear (critical), 3-4 RA, 5 RL, 6 RT rear, 7 CT rear, 8 LT rear, 9 LL, 10-11 LA, 12 head (critical).

#### Scenario: Rear arc roll 2 center torso rear critical

- **THEN** roll 2 SHALL hit center_torso_rear, marked critical

#### Scenario: Rear arc roll 3-4 right arm

- **THEN** roll 3 or 4 SHALL hit right_arm

#### Scenario: Rear arc roll 5 right leg

- **THEN** roll 5 SHALL hit right_leg

#### Scenario: Rear arc roll 6 right torso rear

- **THEN** roll 6 SHALL hit right_torso_rear

#### Scenario: Rear arc roll 7 center torso rear

- **THEN** roll 7 SHALL hit center_torso_rear

#### Scenario: Rear arc roll 8 left torso rear

- **THEN** roll 8 SHALL hit left_torso_rear

#### Scenario: Rear arc roll 9 left leg

- **THEN** roll 9 SHALL hit left_leg

#### Scenario: Rear arc roll 10-11 left arm

- **THEN** roll 10 or 11 SHALL hit left_arm

#### Scenario: Rear arc roll 12 head

- **THEN** roll 12 SHALL hit head, marked critical

### Requirement: Punch Hit Location Table

The system SHALL use the punch table (1d6): 1 LA, 2 LT, 3 CT, 4 RT, 5 RA, 6 head.

#### Scenario: Punch roll 1 left arm

- **THEN** roll 1 SHALL hit left_arm

#### Scenario: Punch roll 2 left torso

- **THEN** roll 2 SHALL hit left_torso

#### Scenario: Punch roll 3 center torso

- **THEN** roll 3 SHALL hit center_torso

#### Scenario: Punch roll 4 right torso

- **THEN** roll 4 SHALL hit right_torso

#### Scenario: Punch roll 5 right arm

- **THEN** roll 5 SHALL hit right_arm

#### Scenario: Punch roll 6 head

- **THEN** roll 6 SHALL hit head

### Requirement: Kick Hit Location Table

The system SHALL use the kick table (1d6): 1-3 right leg, 4-6 left leg.

#### Scenario: Kick roll 1-3 right leg

- **THEN** roll 1, 2 or 3 SHALL hit right_leg

#### Scenario: Kick roll 4-6 left leg

- **THEN** roll 4, 5 or 6 SHALL hit left_leg

### Requirement: Cluster Damage Distribution

The system SHALL roll a separate hit location for each cluster hit and group damage by location.

#### Scenario: LRM-20 with 10 hits distributes damage

- **THEN** 10 LRM-20 hits SHALL make 10 location rolls of 1 damage each

#### Scenario: Cluster hits grouped by location

- **THEN** 3 RT, 2 CT and 5 LL hits SHALL group as right_torso = 3, center_torso = 2, left_leg = 5

### Requirement: Critical Hit Determination

The system SHALL mark a hit critical when the location roll is 2 or the location is head, center_torso or center_torso_rear.

#### Scenario: Roll of 2 always critical

- **THEN** any location roll of 2 SHALL be critical

#### Scenario: Head hit always critical

- **THEN** a head hit SHALL be critical

#### Scenario: Center torso hit always critical

- **THEN** a center_torso or center_torso_rear hit SHALL be critical

### Requirement: PROBABILITY_TABLE Documentation

The system SHALL document the complete 2d6 probability table for reference.

#### Scenario: PROBABILITY_TABLE completeness

- **THEN** PROBABILITY_TABLE SHALL cover TN 2-13: 2 = 36/36, 3 = 35/36, 4 = 33/36, 5 = 30/36, 6 = 26/36, 7 = 21/36, 8 = 15/36, 9 = 10/36, 10 = 6/36, 11 = 3/36, 12 = 1/36, 13 = 0/36

### Requirement: RANGE_MODIFIERS Table Documentation

The system SHALL document the complete range modifier table.

#### Scenario: RANGE_MODIFIERS table completeness

- **THEN** RANGE_MODIFIERS SHALL be Short = 0, Medium = 2, Long = 4, Extreme = 6, OutOfRange = Infinity

### Requirement: TMM Bracket Table Documentation

The system SHALL document the canonical TMM bracket table.

#### Scenario: TMM bracket table completeness

- **THEN** the TMM table SHALL be 0-2 = 0, 3-4 = 1, 5-6 = 2, 7-9 = 3, 10-17 = 4, 18-24 = 5, 25+ = 6

### Requirement: To-Hit Forecast Projection

The to-hit resolution system SHALL expose a `forecastToHit(attack)` projection that returns the complete modifier breakdown and final target number for a prospective weapon attack, without mutating state and without rolling dice. The projection SHALL be computed with the SAME semi-guided TAG context that the engine commit path (`declareAttack`) and the simulation weapon-attack phase pass into `calculateToHit` — including semi-guided-ammunition detection, the target's TAG-designated state, the target's ECM-protected state, and the indirect-fire determination — so that the projected target number equals the number those paths would compute for the same attack. The projection SHALL NOT call `calculateToHit` while omitting the semi-guided TAG context that the commit path supplies.

#### Scenario: Forecast returns per-modifier contribution

- **GIVEN** gunnery 4, medium range, attacker moved 2 hexes, prone target, no SPAs or terrain
- **THEN** the result SHALL list `{label, value}` entries for base gunnery, range, attacker movement, target movement, terrain, heat and active SPAs, with `finalTn` equal to their sum

#### Scenario: Zero-contribution modifiers omitted

- **THEN** entries whose value is 0 SHALL be omitted from `modifiers` while `finalTn` stays correct

#### Scenario: SPA modifiers labeled by SPA name

- **GIVEN** Sniper and Weapon Specialist on a matching weapon
- **THEN** the list SHALL include `{label: "Sniper", value}` and `{label: "Weapon Specialist", value: -2}`

#### Scenario: Semi-guided TAG context cancels TMM in the projection

- **GIVEN** a semi-guided LRM attack on a TAG-designated, non-ECM-protected target with positive TMM
- **THEN** the projection SHALL pass the semi-guided TAG context to `calculateToHit`, the equal negative TAG modifier SHALL cancel the TMM, and `finalTn` SHALL equal the commit path's number

#### Scenario: ECM-protected target does not get TMM cancellation in the projection

- **GIVEN** the same attack against an ECM-protected target
- **THEN** no TAG cancellation SHALL apply, the TMM SHALL remain, and `finalTn` SHALL still equal the commit path's number

### Requirement: Hit Probability Derivation

The to-hit resolution system SHALL expose a `hitProbability(finalTn)` helper that returns the probability of rolling at least `finalTn` on 2d6, so the UI can display expected hit counts without implementing dice probability locally.

#### Scenario: Probability for TN 7

- **THEN** `hitProbability(7)` SHALL be 21/36 (≈ 0.583)

#### Scenario: Probability for TN 12

- **THEN** `hitProbability(12)` SHALL be 1/36 (≈ 0.028)

#### Scenario: Probability clamped for TN below 2

- **THEN** `hitProbability(1)` SHALL be 1.0

#### Scenario: Probability for TN above 12 returns zero

- **THEN** `hitProbability(13)` SHALL be 0.0

### Requirement: Attack Preview Projection

The to-hit resolution system SHALL expose `previewAttackOutcome(attack): IAttackPreview` that composes the existing `forecastToHit` and `hitProbability` helpers with damage and crit probability derivations to produce a purely informational snapshot of what the attack would likely do if it were fired.

#### Scenario: Preview combines hit, damage, and crit statistics

- **GIVEN** gunnery 4, a Medium Laser at medium range against a stationary target with standard armor and structure
- **THEN** every field of `{hitProbability, expectedDamage, damageStddev, critProbability, clusterHitsMean, clusterHitsStddev}` SHALL be non-null
- **AND** `hitProbability` SHALL equal `hitProbability(forecastToHit(attack).finalTn)`

#### Scenario: Preview is purely informational (no state mutation)

- **WHEN** the preview is called 1000 times with the same input
- **THEN** `session.events.length` and ammo counters SHALL be unchanged and all results deeply equal

#### Scenario: Out-of-range preview

- **GIVEN** a weapon beyond its Long bracket
- **THEN** `hitProbability`, `expectedDamage`, `damageStddev` and `critProbability` SHALL all be 0

#### Scenario: Cluster weapon preview includes cluster statistics

- **GIVEN** an LRM-10 at medium range against a gunnery 4 target
- **THEN** `clusterHitsMean` SHALL be 6.14, `clusterHitsStddev` positive, and `expectedDamage` SHALL equal `hitProbability * clusterHitsMean * 1`

#### Scenario: Non-cluster weapon has zero cluster variance

- **THEN** a Medium Laser SHALL have `clusterHitsMean` 1 and `clusterHitsStddev` 0

### Requirement: Critical Hit Probability Derivation

The to-hit resolution system SHALL expose `critProbability(attack): number` returning the probability that the attack produces at least one critical hit, usable as a standalone helper or internally by `previewAttackOutcome`.

#### Scenario: Crit probability on full-armor target

- **GIVEN** a target with full armor everywhere
- **THEN** the result SHALL equal the TAC probability `P(hit) * P(hit location roll = 2) * P(crit on 2d6)`, which is less than `P(hit)`

#### Scenario: Crit probability with zero hit chance

- **THEN** `hitProbability === 0` SHALL give 0

#### Scenario: Crit probability aggregated across cluster hits

- **GIVEN** an LRM-10 whose missiles can each crit
- **THEN** the result SHALL sum per-missile crit probabilities over the expected cluster hit count (union-bound approximation)

### Requirement: Preview Determinism

`previewAttackOutcome` SHALL be deterministic for a given input — calling it with the same attack descriptor SHALL always return the same `IAttackPreview`.

#### Scenario: Repeated calls return identical results

- **THEN** two back-to-back calls with the same descriptor SHALL return deeply equal previews

#### Scenario: No DiceRoller consumption

- **GIVEN** a session whose `DiceRoller` is backed by `SeededRandom`
- **THEN** the preview SHALL NOT advance the roller, so the next real roll is unchanged

### Requirement: ECM Guidance Suppression

The to-hit and combat pipeline SHALL NOT apply a generic `+1 ECM` to-hit modifier. ECM SHALL suppress source-backed electronic guidance benefits where MegaMek does: C3 range sharing, Artemis missile cluster bonuses, NARC/iNARC missile cluster bonuses, iNARC Homing to-hit relief, and optional PLAYTEST_3 NARC to-hit relief. Targeting-computer direct-fire modifiers SHALL remain independent of ECM unless a future source-backed rule proves otherwise.

#### Scenario: C3 range sharing is denied by ECM

- **GIVEN** a C3 range-sharing attacker whose link is ECM-disrupted
- **THEN** the calculator SHALL use the attacker's own range bracket and add no `ECM` line item

#### Scenario: Artemis guidance is suppressed without a generic to-hit penalty

- **GIVEN** an Artemis-capable missile firing through ECM-disrupted guidance
- **THEN** the Artemis cluster bonus SHALL be suppressed and the breakdown SHALL NOT include `ECM (+1)` or any generic ECM modifier

#### Scenario: NARC and iNARC guidance is suppressed without a generic to-hit penalty

- **GIVEN** a NARC- or iNARC-guided missile attack against an ECM-protected target
- **THEN** NARC/iNARC cluster bonuses and iNARC Homing relief SHALL be suppressed and the breakdown SHALL NOT include `ECM (+1)` or any generic ECM modifier

#### Scenario: Targeting-computer modifier is not ECM-gated

- **GIVEN** a targeting-computer direct-fire weapon inside an ECM bubble
- **THEN** the targeting-computer modifier SHALL follow normal rules with no generic ECM penalty

### Requirement: Battle-specific ranged modifiers

For a BattleMech making a ranged attack the engine SHALL apply the match penalty of one or zero per effective pilot wound. A standing hull-down BattleMech target in actual partial cover SHALL receive +2 in place of ordinary cover or +3 under stacking. The settings SHALL leave other families, uncovered posture, base skills and other rolls unchanged. Forecast, C3, map, known AI shots, declarations, simulation and resolution SHALL use the same contributions.

#### Scenario: Two wounds and a covered hull-down target

- **WHEN** the base number is four with no other modifiers
- **THEN** the required number is eight by default, six with zero penalty, nine with stacking and seven with both alternatives
- **AND** a roll of seven misses the default and hits with both alternatives

#### Scenario: A crew modifier and weather apply together

- **WHEN** rain affects a shot by a vehicle with a commander hit or a fighter with pilot hits
- **THEN** the forecast and resolution count the crew modifier exactly once alongside the environmental modifiers
- **AND** the BattleMech wound setting has no effect on those contributions

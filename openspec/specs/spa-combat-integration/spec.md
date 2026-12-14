# spa-combat-integration Specification

## Purpose

Defines how Special Pilot Abilities (SPAs) change to-hit, cluster, damage, PSR, heat, initiative and consciousness resolution, and how designation-dependent SPAs read their designation.

## Requirements

### Requirement: Gunnery SPA — Weapon Specialist

Weapon Specialist SHALL give -2 to-hit, not -1, with the designated weapon type.

#### Scenario: Weapon Specialist with designated weapon

- **GIVEN** Weapon Specialist (Medium Laser)
- **WHEN** the pilot fires a Medium Laser
- **THEN** the attack SHALL get -2

#### Scenario: Weapon Specialist with non-designated weapon

- **WHEN** the same pilot fires an AC/10
- **THEN** no Weapon Specialist modifier SHALL apply

### Requirement: Gunnery SPA — Gunnery Specialist

Gunnery Specialist SHALL give -1 to-hit for the designated weapon category and +1 for every other category. The category SHALL be read via `getPilotDesignation(pilot, "gunnery_specialist")`.

#### Scenario: Gunnery Specialist with stored Energy designation

- **GIVEN** designation `{ type: "weapon_category", value: "energy" }`
- **WHEN** the pilot fires an energy weapon
- **THEN** the attack SHALL get -1

#### Scenario: Gunnery Specialist with stored Energy designation on ballistic weapon

- **WHEN** the same pilot fires a ballistic weapon
- **THEN** the attack SHALL get +1

### Requirement: Gunnery SPA — Blood Stalker

Blood Stalker SHALL give -1 to-hit against the designated target and +2 against every other target. The target id SHALL be read via `getPilotDesignation(pilot, "blood_stalker")`.

#### Scenario: Blood Stalker against stored target

- **GIVEN** designation `{ type: "target", value: "unit-abc-123" }`
- **WHEN** the pilot attacks unit-abc-123
- **THEN** the attack SHALL get -1

#### Scenario: Blood Stalker against a different target

- **WHEN** the same pilot attacks any other unit
- **THEN** the attack SHALL get +2

### Requirement: Gunnery SPA — Range Master

Range Master SHALL zero the range modifier for the designated bracket, read via `getPilotDesignation(pilot, "range_master")`. Other brackets keep their normal modifier.

#### Scenario: Range Master with stored medium designation

- **GIVEN** designation `{ type: "range_bracket", value: "medium" }`
- **WHEN** the pilot fires at medium range
- **THEN** the range modifier SHALL be 0 instead of +2

#### Scenario: Range Master with stored medium designation at long range

- **WHEN** the same pilot fires at long range
- **THEN** the normal long-range modifier SHALL apply

### Requirement: Gunnery SPA — Sniper

Sniper SHALL halve every range modifier, rounding down: short +0 → +0, medium +2 → +1, long +4 → +2, extreme +6 → +3.

#### Scenario: Sniper at short range

- **THEN** short range SHALL stay +0

#### Scenario: Sniper at medium range

- **THEN** medium range SHALL be +1

#### Scenario: Sniper at long range

- **THEN** long range SHALL be +2

#### Scenario: Sniper at extreme range

- **THEN** extreme range SHALL be +3

### Requirement: Gunnery SPA — Multi-Tasker

Multi-Tasker SHALL reduce secondary-target penalties by 1: front arc +1 → 0, outside the front arc +2 → +1.

#### Scenario: Multi-Tasker reduces secondary penalty

- **WHEN** the pilot fires at a secondary target in the front arc
- **THEN** the penalty SHALL be 0

#### Scenario: Multi-Tasker with rear arc secondary

- **WHEN** the secondary target is outside the front arc
- **THEN** the penalty SHALL be +1

### Requirement: Gunnery SPA — Cluster Hitter

Cluster Hitter SHALL follow the [pilot bonus priority](../weapon-resolution-system/spec.md#requirement-combined-cluster-modifiers).

#### Scenario: Cluster Hitter bonus

- **WHEN** a Cluster Hitter pilot fires a cluster weapon without a higher-priority bonus
- **THEN** the cluster roll SHALL get +1

### Requirement: Gunnery SPA — Marksman

Marksman SHALL give -1 to-hit on aimed or called shots.

#### Scenario: Marksman aimed shot bonus

- **WHEN** a Marksman pilot makes an aimed shot
- **THEN** the attack SHALL get -1

### Requirement: Gunnery SPA — Sandblaster

With the designated weapon type, Sandblaster SHALL apply the [range bonus](../weapon-resolution-system/spec.md#requirement-combined-cluster-modifiers) before other pilot bonuses are considered. See [rate-of-fire cases](../combat-resolution/spec.md#requirement-source-backed-sandblaster-cluster-table-modifier).

#### Scenario: Sandblaster designated cluster-table bonus

- **WHEN** a Sandblaster pilot fires the designated LB-X or missile weapon
- **THEN** the cluster roll SHALL get the range bonus once, with no additional Cluster Hitter bonus

### Requirement: Gunnery SPA — Oblique Attacker

Oblique Attacker SHALL reduce the indirect-fire penalty by 1.

#### Scenario: Oblique Attacker indirect fire bonus

- **WHEN** an Oblique Attacker pilot fires indirectly
- **THEN** the indirect-fire penalty SHALL drop by 1

### Requirement: Gunnery SPA — Sharpshooter

Sharpshooter SHALL reduce the called-shot modifier from +3 to +2.

#### Scenario: Sharpshooter called shot bonus

- **WHEN** a Sharpshooter pilot makes a called shot
- **THEN** the modifier SHALL be +2

### Requirement: Piloting SPA — Jumping Jack

Jumping Jack SHALL cut the attacker's jump to-hit penalty from +3 to +1 when it jumped. It SHALL NOT affect walking (+1) or any PSR.

#### Scenario: Attacker with Jumping Jack jumps and fires

- **GIVEN** a Jumping Jack attacker that jumped
- **THEN** its jump penalty SHALL be +1

#### Scenario: Attacker with Jumping Jack did not jump

- **GIVEN** a Jumping Jack attacker that walked
- **THEN** no Jumping Jack modifier SHALL apply, and the walking penalty SHALL be +1

#### Scenario: Jumping Jack no longer affects PSRs

- **WHEN** PSR modifiers are summed for a Jumping Jack pilot
- **THEN** Jumping Jack SHALL add nothing

### Requirement: Piloting SPA - Hopping Jack

Hopping Jack SHALL cut the attacker's jump to-hit penalty from +3 to +2 when it jumped, and SHALL NOT affect PSRs. If a pilot has both, Jumping Jack SHALL take precedence.

#### Scenario: Attacker with Hopping Jack jumps and fires

- **GIVEN** a Hopping Jack attacker that jumped
- **THEN** its jump penalty SHALL be +2

#### Scenario: Attacker with Hopping Jack did not jump

- **GIVEN** a Hopping Jack attacker that walked
- **THEN** no Hopping Jack modifier SHALL apply, and the walking penalty SHALL be +1

### Requirement: Piloting SPA — Dodge Maneuver

When a Dodge Maneuver pilot declares a dodge, every attack against it SHALL get +2 and the pilot SHALL forfeit its attack that turn.

#### Scenario: Dodge action grants defensive bonus

- **WHEN** the pilot dodges
- **THEN** attacks against it SHALL get +2 and it SHALL forfeit its attack

### Requirement: Piloting SPA — Melee Specialist

Melee Specialist SHALL give -1 to-hit on physical attacks.

#### Scenario: Melee Specialist punch bonus

- **THEN** a Melee Specialist punch SHALL get -1

#### Scenario: Melee Specialist kick bonus

- **THEN** a Melee Specialist kick SHALL get -1

### Requirement: Piloting SPA — Melee Master

Melee Master SHALL add 1 damage to physical attacks.

#### Scenario: Melee Master damage bonus

- **WHEN** a Melee Master physical attack hits
- **THEN** its damage SHALL be 1 higher

### Requirement: Piloting SPA — Maneuvering Ace

Maneuvering Ace SHALL give -1 to terrain and skid PSRs.

#### Scenario: Maneuvering Ace terrain bonus

- **THEN** a terrain PSR SHALL get -1

#### Scenario: Maneuvering Ace skidding bonus

- **THEN** a skid PSR SHALL get -1

### Requirement: Piloting SPA — Terrain Master

Terrain Master SHALL ignore the +1 piloting modifier for difficult terrain.

#### Scenario: Terrain Master difficult terrain bonus

- **WHEN** a Terrain Master pilot crosses difficult terrain
- **THEN** the +1 difficult-terrain modifier SHALL NOT apply

### Requirement: Piloting SPA - Terrain Master: Frogman

Frogman SHALL give -1 to physical-attack to-hit only when a Mek or ProtoMech attacker is in water of depth 2 or more. It SHALL give -1 to entering-water PSRs only when a Mek or ProtoMech enters water of depth 2 or more. Shallower water, a target-only water position and explicit non-Mek/non-ProtoMek units SHALL get nothing.

#### Scenario: Frogman physical attack bonus

- **WHEN** a Frogman Mek or ProtoMech attacks physically from depth 2+ water
- **THEN** the attack SHALL get -1

#### Scenario: Frogman shallow-water and target-only boundary

- **WHEN** the attacker is in depth 1 or shallower water
- **THEN** no Frogman modifier SHALL apply
- **WHEN** only the target is in water
- **THEN** no Frogman modifier SHALL apply

#### Scenario: Frogman water-entry PSR bonus

- **WHEN** a Frogman Mek or ProtoMech enters depth 2+ water
- **THEN** its entering-water PSR SHALL get -1

#### Scenario: Frogman water-entry PSR boundaries

- **WHEN** a Frogman unit enters depth 1 or shallower water
- **THEN** no Frogman PSR modifier SHALL apply
- **WHEN** an explicit non-Mek/non-ProtoMek Frogman unit enters depth 2+ water
- **THEN** no Frogman PSR modifier SHALL apply

### Requirement: Piloting SPA - Terrain Master: Mountaineer

Mountaineer (`tm_mountaineer` or `terrain-master-mountaineer`) SHALL give -1 to entering-rubble PSRs only.

#### Scenario: Mountaineer rubble-entry PSR bonus

- **WHEN** a Mountaineer's entering-rubble PSR resolves
- **THEN** it SHALL get -1

#### Scenario: Mountaineer non-rubble PSR boundary

- **WHEN** a Mountaineer resolves any other PSR
- **THEN** no Mountaineer modifier SHALL apply

### Requirement: Piloting SPA - Terrain Master: Forest Ranger

Attacks SHALL get +1 to-hit against a `tm_forest_ranger` target only when it walked and occupies wooded terrain.

#### Scenario: Forest Ranger walking woods defense

- **WHEN** a Forest Ranger that walked in woods is targeted
- **THEN** attacks SHALL get +1

#### Scenario: Forest Ranger requires walking and woods

- **WHEN** the Forest Ranger ran in woods
- **THEN** no modifier SHALL apply
- **WHEN** it walked outside woods
- **THEN** no modifier SHALL apply

### Requirement: Piloting SPA - Terrain Master: Swamp Beast

Attacks SHALL get +1 to-hit against a `tm_swamp_beast` target only when it ran and occupies mud or swamp. Swamp bog-down PSRs SHALL get MegaMek's `-1` Swamp Beast relief. A failed bog-down SHALL mark the unit stuck (`UnitStuck`/`isStuck`) instead of a fall.

#### Scenario: Swamp Beast running mud or swamp defense

- **WHEN** a Swamp Beast that ran in mud or swamp is targeted
- **THEN** attacks SHALL get +1

#### Scenario: Swamp Beast requires running and mud or swamp

- **WHEN** it walked in swamp
- **THEN** no modifier SHALL apply
- **WHEN** it ran outside mud or swamp
- **THEN** no modifier SHALL apply

#### Scenario: Swamp Beast bog-down relief applies to stuck-state PSRs

- **WHEN** a Swamp Beast BattleMech enters swamp
- **THEN** its bog-down PSR SHALL get `-1`, and failure SHALL make it stuck instead of falling

### Requirement: Piloting SPA — Acrobat

Acrobat SHALL give -1 to DFA piloting rolls.

#### Scenario: Acrobat DFA bonus

- **WHEN** an Acrobat pilot makes a DFA
- **THEN** its DFA piloting roll SHALL get -1

### Requirement: Piloting SPA — Cross-Country

Cross-Country SHALL remain an explicit non-BattleMech combat-vehicle movement and passability split until a vehicle combat matrix owns it. The BattleMech PSR resolver SHALL NOT treat it as a terrain PSR modifier.

#### Scenario: Cross-Country remains outside BattleMech PSRs

- **WHEN** the BattleMech combat validation catalog is generated
- **THEN** Cross-Country SHALL be unsupported for BattleMechs, with MegaMek combat-vehicle movement references, and SHALL NOT be a PSR terrain modifier

### Requirement: Defensive SPA — Evasive

Evasive SHALL add +1 TMM when the unit runs or jumps.

#### Scenario: Evasive running bonus

- **WHEN** an Evasive pilot runs
- **THEN** its TMM SHALL rise by 1

#### Scenario: Evasive jumping bonus

- **WHEN** an Evasive pilot jumps
- **THEN** its TMM SHALL rise by 1

### Requirement: Defensive SPA — Natural Grace

Natural Grace SHALL give -1 to fall PSRs.

#### Scenario: Natural Grace fall bonus

- **THEN** a Natural Grace fall PSR SHALL get -1

### Requirement: Misc SPA — Tactical Genius

Tactical Genius SHALL be an initiative reroll gate, never a flat initiative bonus.

#### Scenario: Tactical Genius is not a flat initiative bonus

- **WHEN** a force includes a Tactical Genius pilot
- **THEN** it SHALL get no flat initiative modifier, and reroll requests and replacement rolls SHALL be tracked separately

### Requirement: Misc SPA — Pain Resistance

Pain Resistance SHALL apply only to the source-backed consciousness-roll and ammo-explosion pilot-damage behavior. It SHALL NOT reduce ranged or generic to-hit wound penalties.

#### Scenario: Pain Resistance does not reduce ranged wound penalties

- **WHEN** a wounded Pain Resistance pilot fires
- **THEN** the raw wound penalty SHALL apply

#### Scenario: Pain Resistance applies to source-backed consciousness and explosion paths

- **WHEN** it rolls consciousness or takes ammo-explosion pilot damage
- **THEN** only the source-backed effect SHALL apply

### Requirement: Misc SPA — Iron Man

Iron Man SHALL reduce BattleMech ammo-explosion pilot hits where that path is wired. It SHALL NOT reduce consciousness targets.

#### Scenario: Iron Man is not generic consciousness relief

- **WHEN** an Iron Man pilot makes a consciousness check
- **THEN** the target SHALL NOT be reduced

### Requirement: Misc SPA — Hot Dog

Hot Dog SHALL lower heat startup and shutdown targets by 1, keeping the heat-14 shutdown-check threshold.

#### Scenario: Hot Dog modifies shutdown

- **WHEN** a Hot Dog pilot is at heat 14
- **THEN** a shutdown check SHALL be required with target 3 instead of 4

### Requirement: Misc SPA — Edge

Edge SHALL provide MegaMek-style trigger options. Each use SHALL cost 1 point, points SHALL NOT regenerate during a game, and no use is allowed at 0.

- **BattleMech triggers**: head-hit location reroll, TAC location reroll, pilot-KO reroll, critical-explosion reroll, MASC/Supercharger failure reroll.
- **Aerospace triggers**: altitude loss, critical explosion, pilot KO, lucky critical, nuke critical, transported-cargo loss.

#### Scenario: Edge triggers for mek combat

- **WHEN** an Edge pilot fights
- **THEN** the BattleMech and aerospace triggers above SHALL be available, each use SHALL cost 1 point, and points SHALL NOT regenerate

#### Scenario: Edge point tracking

- **WHEN** Edge is used
- **THEN** remaining points SHALL drop by 1, and at 0 no further use SHALL be allowed

#### Scenario: Edge state initialization

- **WHEN** an Edge pilot enters combat
- **THEN** an `IEdgeState` SHALL hold maxPoints and remainingPoints, with an empty usageHistory

#### Scenario: Edge trigger validation

- **WHEN** Edge use is checked
- **THEN** remainingPoints SHALL be > 0 and the trigger SHALL be a MegaMek-derived Edge option id

### Requirement: Misc SPA — Toughness

RPG Toughness SHALL be explicit nonnegative integer `pilotToughness` state that lowers consciousness targets by that amount. A legacy `toughness` ability string SHALL grant nothing.

#### Scenario: Explicit RPG Toughness state lowers consciousness targets

- **WHEN** a pilot with `pilotToughness=1` makes a consciousness check
- **THEN** the target SHALL drop by 1

#### Scenario: Legacy Toughness ability string is inert

- **WHEN** a pilot has only a `toughness` ability string
- **THEN** the target SHALL NOT change

### Requirement: Misc SPA — Cool Under Fire

Cool Under Fire SHALL reduce heat generated by 1 per turn.

#### Scenario: Cool Under Fire heat reduction

- **THEN** per-turn heat generated SHALL be 1 lower

### Requirement: Misc SPA — Some Like it Hot

Some Like it Hot SHALL reduce the heat to-hit penalty by 1 at every threshold.

#### Scenario: Some Like it Hot heat penalty reduction

- **THEN** any heat to-hit penalty SHALL be 1 lower

### Requirement: Tactical SPA — Speed Demon

Speed Demon SHALL add 1 hex when running, at +1 heat.

#### Scenario: Speed Demon movement bonus

- **WHEN** a Speed Demon pilot runs
- **THEN** it SHALL gain 1 hex and 1 extra heat

### Requirement: Tactical SPA — Combat Intuition

Combat Intuition SHALL let the pilot move before the initiative winner in the first round.

#### Scenario: Combat Intuition first round bonus

- **WHEN** the first round begins
- **THEN** a Combat Intuition pilot SHALL move before the initiative winner

### Requirement: Misc SPA — Multi-Target

Multi-Target SHALL reduce the multi-target penalty.

#### Scenario: Multi-Target penalty reduction

- **WHEN** a Multi-Target pilot fires at several targets
- **THEN** the multi-target penalty SHALL be reduced

### Requirement: Misc SPA — Iron Will

Iron Will SHALL remain a local legacy alias boundary until source-backed behavior exists. It SHALL NOT reduce consciousness targets.

#### Scenario: Iron Will is not generic consciousness relief

- **WHEN** an Iron Will pilot makes a consciousness check
- **THEN** the target SHALL NOT be reduced

### Requirement: Piloting SPA — Heavy Lifter

Heavy Lifter SHALL be represented as carry behavior, never as a physical damage or to-hit modifier: a carry-object capacity-check helper, a `1.5x` ground-object lift capacity for BattleMechs with arms, the pickup/drop carried-object lifecycle, and a lockout of physical attacks for the occupied arm. Throw-object resolution SHALL remain a separate helper-only gap.

#### Scenario: Heavy Lifter lift capacity remains action-gated

- **WHEN** the BattleMech combat catalog is generated
- **THEN** lift capacity SHALL be integrated with MegaMek `1.5x` references, and the capacity check SHALL be integrated only as the represented helper
- **AND** pickup/drop events SHALL author object payload, carried-by state and arm occupancy, and SHALL reject overweight objects with no side effects
- **AND** the occupied arm SHALL be locked out of physical attacks, and throw-object actions SHALL stay a helper-only gap

### Requirement: Piloting SPA - Shaky Stick

Shaky Stick SHALL be a source-backed `+1` defender to-hit modifier only when a non-airborne attacker attacks an airborne target. It is not a movement, terrain or PSR modifier. VTOL/WIGE airborne subtype parity SHALL stay outside the BattleMech matrix.

#### Scenario: Shaky Stick applies only to ground-to-air attacks

- **WHEN** the BattleMech combat catalog is generated
- **THEN** Shaky Stick SHALL be integrated with MegaMek references, gated on an airborne target and a non-airborne attacker

### Requirement: Piloting SPA — Animal Mimicry

Animal Mimicry SHALL give -1 to PSRs for explicit quad BattleMechs only.

#### Scenario: Animal Mimicry quad-Mek bonus

- **WHEN** a quad BattleMech pilot with Animal Mimicry makes a PSR
- **THEN** it SHALL get -1, and non-quad units SHALL NOT

### Requirement: Tactical SPA — Antagonizer

Antagonizer SHALL force opponents to attack this unit first.

#### Scenario: Antagonizer target priority

- **WHEN** an Antagonizer pilot is in combat
- **THEN** opponents SHALL attack it first

### Requirement: Abilities Field in State Interfaces

`IAttackerState` and `ITargetState` SHALL carry an optional readonly `abilities` array of SPA identifiers for the pilot.

#### Scenario: Abilities field on IAttackerState

- **THEN** the attacker state's optional `abilities` SHALL list the pilot's SPA ids

#### Scenario: Abilities field on ITargetState

- **THEN** the target state's optional `abilities` SHALL list the target pilot's SPA ids

### Requirement: SPA Pipeline Integration

SPAs SHALL be wired into the to-hit, damage, PSR, heat and initiative pipelines.

#### Scenario: SPAs checked during to-hit calculation

- **WHEN** to-hit modifiers are computed
- **THEN** the attacker's gunnery SPAs SHALL be checked and their modifiers listed

#### Scenario: SPAs checked during PSR resolution

- **WHEN** a PSR resolves
- **THEN** the pilot's piloting SPAs SHALL be checked and applied

### Requirement: Designation Lookup Contract

Designation-dependent values SHALL be read only via `getPilotDesignation(pilot, spaId)`. Direct traversal of `pilot.abilities[].designation` SHALL be rejected in review. A missing designation (`undefined`) SHALL give a zero modifier with a debug log, never an error.

#### Scenario: Modifier layer uses the helper

- **WHEN** a designated value is needed
- **THEN** it SHALL be read only through `getPilotDesignation`

#### Scenario: Missing designation produces neutral result

- **GIVEN** `getPilotDesignation` returns `undefined`
- **THEN** the modifier SHALL be zero, not an error, and a debug log SHALL note it

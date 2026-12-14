# hardened-armor-combat Specification

## Purpose

Combat rules for hardened armor: double critical-determination roll, through-armor critical (TAC) immunity, -1 walking MP, and half-point damage absorption. Construction (8 pts/ton, 0 slots, Inner Sphere only), availability and BV belong to `armor-system` and `battle-value-system`. The base crit table and every other armor type are unchanged. The rules apply to any unit carrying hardened armor, including mixed-tech units.

Sources: TechManual pp.205-206; Total Warfare p.136 (base crit table); Tactical Operations pp.283-284.

## Requirements

### Requirement: Double Critical Hit Determination for Hardened Armor

When a location protected by hardened armor takes internal structure damage, the system SHALL roll the critical hit determination table TWICE. If either roll yields 0 crits (2-7), no crits occur; otherwise the crit count SHALL be the MINIMUM of the two. A 12 result (limb blown off, head destroyed, or 3 torso crits) applies only if both rolls produce it. The base table (2-7: 0, 8-9: 1, 10-11: 2, 12: location-dependent) SHALL NOT change. An explicit `forceCrits` bypasses the double roll.

<!-- source: src/utils/gameplay/criticalHitResolution.ts:1041-1054 — hardened armor double-roll branch -->
<!-- source: src/utils/gameplay/criticalHitResolution.ts:199-201 — isHardenedArmor function -->
<!-- source: src/types/construction/ArmorType.ts:24 — ArmorTypeEnum.HARDENED -->

#### Scenario: Normal hit on standard armor unchanged

- **GIVEN** a location with standard armor takes internal structure damage
- **THEN** only ONE crit determination roll SHALL be made against the standard table

#### Scenario: Single positive roll on hardened armor negated

- **GIVEN** hardened armor, first roll 8-9 (1 crit), second roll 2-7 (0 crits)
- **THEN** 0 critical hits SHALL be applied

#### Scenario: Both rolls positive on hardened armor uses minimum

- **GIVEN** hardened armor, first roll 10-11 (2 crits), second roll 8-9 (1 crit)
- **THEN** 1 critical hit SHALL be applied

#### Scenario: Both rolls indicate maximum crits on hardened armor torso

- **GIVEN** a hardened-armor torso with both rolls 12 (3 crits each)
- **THEN** 3 critical hits SHALL be applied

#### Scenario: Roll of 12 limb blowoff requires both rolls on hardened armor

- **GIVEN** a hardened-armor arm or leg
- **THEN** the limb SHALL be blown off only when both rolls are 12

#### Scenario: First negative roll negates second positive on hardened armor

- **GIVEN** hardened armor, first roll 2-7, second roll 10-11
- **THEN** 0 critical hits SHALL be applied

#### Scenario: forceCrits override bypasses hardened armor double-roll

- **GIVEN** a caller forces a crit count via `forceCrits` on a hardened-armor location
- **THEN** the forced count SHALL be applied and the double roll SHALL NOT run

### Requirement: Through-Armor Critical Prevention for Hardened Armor

Hardened armor SHALL completely prevent through-armor critical hits. When a hit location roll of 2 hits a hardened-armor TAC location, `processTAC` SHALL return an empty result (no hits, no events, no destruction) and make no determination roll.

<!-- source: src/utils/gameplay/criticalHitResolution.ts:1264-1276 — processTAC hardened armor early return -->
<!-- source: src/utils/gameplay/criticalHitResolution.ts:1236-1255 — checkTACTrigger function -->

#### Scenario: TAC prevented by hardened armor

- **GIVEN** hardened armor on the center torso and a front-arc hit location roll of 2
- **THEN** no TAC determination roll SHALL be made and the result SHALL contain 0 hits and 0 events

#### Scenario: TAC still occurs on standard armor

- **GIVEN** standard armor on the center torso and a front-arc hit location roll of 2
- **THEN** the TAC check SHALL roll normally

#### Scenario: TAC processing without armor type defaults to standard

- **GIVEN** no armor type is supplied
- **THEN** the TAC SHALL be processed as standard armor

### Requirement: Walking MP Reduction for Hardened Armor

A mech with hardened armor SHALL lose 1 walking MP, applied exactly once after base walk MP is derived from engine rating and tonnage; run MP SHALL be recomputed as `floor(walk × 1.5)` from the reduced value.

<!-- source: TechManual p.205 — Hardened Armor movement penalty -->

#### Scenario: Walking MP reduced by 1

- **GIVEN** base walking MP 4
- **THEN** walking MP SHALL be 3

#### Scenario: Running MP recalculated from reduced walking MP

- **GIVEN** base walking MP 4 reduced to 3
- **THEN** running MP SHALL be floor(3 × 1.5) = 4

#### Scenario: Minimum walking MP with hardened armor

- **GIVEN** base walking MP 1
- **THEN** walking MP SHALL be 0 and the mech MAY still jump if it has jump jets

### Requirement: Half-Point Damage Tracking for Hardened Armor

Each point of damage to a hardened-armor location SHALL remove 0.5 armor points. Fractional armor SHALL be tracked exactly, never rounded; armor is breached only at exactly 0, and leftover damage transfers to internal structure.

<!-- source: TechManual p.205 — Hardened Armor damage absorption -->
<!-- source: src/types/construction/ArmorType.ts:144 — pointsPerTon: 8 (already accounts for half efficiency) -->

#### Scenario: Single point of damage to hardened armor

- **GIVEN** 10 points of hardened armor
- **WHEN** 1 damage is applied
- **THEN** remaining armor SHALL be 9.5

#### Scenario: Two points of damage to hardened armor

- **GIVEN** 10 points of hardened armor
- **WHEN** 2 damage is applied
- **THEN** remaining armor SHALL be 9.0

#### Scenario: Armor breach with hardened armor

- **GIVEN** 0.5 points of hardened armor
- **WHEN** 1 damage is applied
- **THEN** armor SHALL be 0 and 0.5 damage SHALL transfer to internal structure

### Requirement: Armor Type Context for Critical Resolution

`resolveCriticalHits` and `processTAC` SHALL accept an optional `armorType`; hardened rules apply only when it is `ArmorTypeEnum.HARDENED`. When omitted, behavior SHALL match standard armor exactly, and `isHardenedArmor(undefined)` SHALL be false.

<!-- source: src/utils/gameplay/criticalHitResolution.ts:1026-1034 — resolveCriticalHits signature with armorType -->
<!-- source: src/utils/gameplay/criticalHitResolution.ts:1257-1263 — processTAC signature with armorType -->

#### Scenario: Armor type passed to crit resolution

- **GIVEN** structure damage at a hardened-armor location
- **THEN** `resolveCriticalHits` SHALL receive `armorType = ArmorTypeEnum.HARDENED` and apply the double roll

#### Scenario: Armor type defaults to non-hardened

- **GIVEN** `resolveCriticalHits` is called without an armor type
- **THEN** only ONE crit determination roll SHALL be made

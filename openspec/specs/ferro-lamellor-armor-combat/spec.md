# ferro-lamellor-armor-combat Specification

## Purpose

Combat rule for Clan Ferro-Lamellor armor: after the unchanged crit determination roll, the number of critical hits applied is halved (floor, minimum 1). It applies to any unit carrying the armor, including mixed-tech units. Construction, availability and BV belong to `armor-system` and `battle-value-system`. Ferro-Lamellor does not prevent TACs, track half-point damage or reduce MP; a location has only one armor type, so it never combines with hardened armor.

Sources: Tactical Operations pp.286-287; Total Warfare p.136 (base crit table).

## Requirements

### Requirement: Critical Hit Count Reduction for Ferro-Lamellor Armor

When a location protected by Ferro-Lamellor armor receives critical hits, the system SHALL apply `critCount === 0 ? 0 : max(floor(critCount / 2), 1)` hits before slot selection. The determination roll (2d6 crit table) SHALL NOT change. Halving SHALL NOT apply to an explicit `forceCrits`, and SHALL NOT affect the roll-12 `limbBlownOff`/`headDestroyed` results. TACs proceed normally, but crits a TAC produces are halved because `resolveCriticalHits` receives the armor type. `isFerroLamellorArmor(undefined)` SHALL be false and `halveCritCount(0)` SHALL be 0.

<!-- source: src/utils/gameplay/criticalHitResolution.ts:1026-1034 — resolveCriticalHits signature with armorType -->
<!-- source: src/types/construction/ArmorType.ts:15-25 — ArmorTypeEnum -->

#### Scenario: Standard armor location — critical hits unchanged

- **GIVEN** a standard-armor location whose determination roll indicates N crits
- **THEN** N critical hits SHALL be applied without halving

#### Scenario: Ferro-Lamellor location hit with 2 crits — halved to 1

- **GIVEN** a Ferro-Lamellor location with a 10-11 roll (2 crits)
- **THEN** floor(2 / 2) = 1 critical hit SHALL be applied

#### Scenario: Ferro-Lamellor location hit with 1 crit — minimum 1 applies

- **GIVEN** a Ferro-Lamellor location with an 8-9 roll (1 crit)
- **THEN** max(floor(1 / 2), 1) = 1 critical hit SHALL be applied

#### Scenario: Ferro-Lamellor location hit with 3 crits on torso — halved to 1

- **GIVEN** a Ferro-Lamellor torso with a roll of 12 (3 crits)
- **THEN** floor(3 / 2) = 1 critical hit SHALL be applied

#### Scenario: Ferro-Lamellor location — 0 crits remains 0

- **GIVEN** a Ferro-Lamellor location with a 2-7 roll
- **THEN** 0 critical hits SHALL be applied

#### Scenario: Non-Ferro-Lamellor location — damage unchanged

- **GIVEN** any other armor type with N crits indicated
- **THEN** N critical hits SHALL be applied through the standard pipeline

#### Scenario: forceCrits override bypasses Ferro-Lamellor halving

- **GIVEN** a caller forces a crit count via `forceCrits` on a Ferro-Lamellor location
- **THEN** the forced count SHALL be applied without halving

#### Scenario: Limb blowoff on roll of 12 is NOT affected by Ferro-Lamellor

- **GIVEN** a Ferro-Lamellor arm or leg with a roll of 12
- **THEN** the limb SHALL be blown off normally

#### Scenario: Head destruction on roll of 12 is NOT affected by Ferro-Lamellor

- **GIVEN** a Ferro-Lamellor head with a roll of 12
- **THEN** the head SHALL be destroyed normally

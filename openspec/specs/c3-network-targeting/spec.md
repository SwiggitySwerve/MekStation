# c3-network-targeting Specification

## Purpose

Defines C3 (Command, Control, Communications) and C3i (Improved) network targeting systems. C3 networks allow units to share targeting data, enabling all networked units to use the best range bracket among the network for to-hit calculations. ECM disrupts C3 networks.

## Non-Goals

Out of scope for future specs: Naval C3 (capital-ship scale), Nova CEWS (Clan EW/C3 hybrid), Boosted C3 (extended-range Master/Slave), and Playtest-3 stealth-vs-C3 interactions.

## Requirements

### Requirement: C3 Master/Slave Network Formation

The system SHALL support C3 Master/Slave networks of at most 4 units: exactly one with a C3 Master Computer and the rest with C3 Slave Units. Without a master no network SHALL form; units beyond the limit SHALL get no C3 benefit.

**Source**: `src/types/enums/EquipmentFlag.ts:117-118` (C3s flag), `src/services/equipment/EquipmentNameMapper.ts:184-186` (C3 equipment IDs)

#### Scenario: Form a valid C3 Master/Slave network

- **WHEN** a network forms from Master A and Slaves B/C/D on one team
- **THEN** all 4 SHALL be in one network of type "master-slave"

#### Scenario: Reject C3 network without master

- **WHEN** 3 Slave-only units try to form a network
- **THEN** none SHALL form and no C3 benefit SHALL apply

#### Scenario: Reject C3 network exceeding 4-unit limit

- **WHEN** Master A and Slaves B/C/D/E try to form a network
- **THEN** only 1 master + 3 slaves SHALL join and the 5th SHALL get no benefit

### Requirement: C3i Peer-to-Peer Network Formation

The system SHALL support peer-to-peer C3i networks of at most 6 units, each with a C3i Computer and no master; losing one unit SHALL NOT break the rest.

**Source**: `src/types/enums/EquipmentFlag.ts:119-120` (C3i flag), `src/services/equipment/EquipmentNameMapper.ts:186-187` (C3i equipment ID)

#### Scenario: Form a valid C3i network

- **WHEN** 6 C3i units on one team form a network
- **THEN** all 6 SHALL be in one network of type "improved"

#### Scenario: C3i network is peer-to-peer (no single point of failure)

- **WHEN** one of 4 C3i units is destroyed
- **THEN** the other 3 SHALL stay networked with C3i benefits

### Requirement: C3 Network Targeting Benefit

When a networked unit attacks, the system SHALL use the best (shortest) range bracket from any networked unit to the target in place of the attacker's own. Units outside the network SHALL get no benefit.

**Source**: `src/utils/gameplay/toHit/c3.ts:selectC3RangeBracket` (range bracket calculation), `src/utils/gameplay/toHit/constants.ts:RANGE_MODIFIERS` (range modifiers)

#### Scenario: Networked unit uses best range bracket

- **GIVEN** A, B, C networked; A 15 hexes (long) and B 4 hexes (short) from T
- **WHEN** A fires a Medium Laser at T
- **THEN** A SHALL use short (+0) instead of long (+4), described as "C3 Network: using best range bracket"

#### Scenario: All units at same range — no benefit

- **WHEN** A fires a Medium Laser at T with all networked units 8 hexes away
- **THEN** A SHALL use medium (+2) and no C3 benefit SHALL apply

#### Scenario: Out-of-network unit gets no benefit

- **GIVEN** A, B networked with A 3 hexes from T; C unnetworked 14 hexes from T
- **WHEN** C fires at T
- **THEN** C SHALL use long (+4)

### Requirement: C3 Master Destruction

Destroying the C3 Master SHALL dissolve its Master/Slave network immediately; slaves SHALL revert to their own range brackets.

**Source**: `src/utils/gameplay/c3Network/state.ts:destroyC3Unit` (C3 network destruction behavior)

#### Scenario: Master destruction dissolves network

- **WHEN** Master A of network A/B/C/D is destroyed
- **THEN** the network SHALL dissolve and B, C, D SHALL use their own range brackets from then on

### Requirement: ECM Disrupts C3 Network

If attacker or target is inside an active enemy ECM bubble, that attack SHALL get no C3 benefit; the network stays formed.

**Source**: `src/utils/gameplay/electronicWarfare/status.ts:resolveC3ECMDisruption` (ECM nullifies C3), `openspec/specs/ecm-electronic-warfare/spec.md` Requirement: Guardian ECM Suite, Scenario: Guardian ECM nullifies enemy C3

#### Scenario: ECM blocks C3 targeting benefit

- **GIVEN** A, B networked; T under enemy Guardian ECM; A 14 hexes (long), B 3 hexes (short) from T
- **WHEN** A fires at T
- **THEN** A SHALL use long (+4) and the breakdown SHALL say "C3 Network disrupted by ECM"

#### Scenario: ECM disruption does not dissolve the network

- **WHEN** A fires at target U, which is not under ECM, while T is
- **THEN** the C3 benefit SHALL apply on U and the network SHALL stay intact

### Requirement: C3 Equipment Specifications

On an Inner Sphere BattleMech: C3 Master Computer 5 tons, 5 slots, max 1 per unit; C3 Slave Unit 1 ton, 1 slot; C3i Computer 2.5 tons, 2 slots. C3 Slave and C3i SHALL be mutually exclusive.

**Source**: `src/types/equipment/ElectronicsTypes.ts:24` (ElectronicsCategory.C3), `public/data/equipment/official/electronics/c3.json`

#### Scenario: C3 Master Computer specifications

- **WHEN** a C3 Master Computer is mounted
- **THEN** it SHALL weigh 5 tons, use 5 slots, and be limited to 1 per unit

#### Scenario: C3 Slave Unit specifications

- **WHEN** a C3 Slave Unit is mounted
- **THEN** it SHALL weigh 1 ton and use 1 slot

#### Scenario: C3i Computer specifications

- **WHEN** a C3i Computer is mounted
- **THEN** it SHALL weigh 2.5 tons and use 2 slots

#### Scenario: C3 and C3i mutual exclusivity

- **WHEN** a C3i Computer is added to a unit with a C3 Slave
- **THEN** it SHALL be rejected with "C3 Slave cannot be combined with C3 Improved"

**Source**: `src/services/validation/rules/equipment/EquipmentUnitTypeRules.ts:EquipmentUnitTypeCompatibility`

## Dependencies

### Depends On

- **ecm-electronic-warfare**: Guardian ECM nullifies C3 sharing
- **electronics-system**: C3 equipment definitions (weight, slots, categories)
- **to-hit-resolution**: range-bracket pipeline where the C3 benefit applies

### Used By

- **combat-resolution**: C3 modifies to-hit during attack resolution
- **battle-value-system**: C3 modifier affects BV (`src/types/validation/BattleValue.ts:BVModifiers.c3Modifier`)

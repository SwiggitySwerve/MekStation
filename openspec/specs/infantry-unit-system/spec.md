# infantry-unit-system Specification

## Purpose

Define construction rules, state management, BLK parsing/serialization, validation, and customizer UI for conventional Infantry platoon units. Infantry are squad-based personnel units organized into platoons of multiple squads, distinguished from Battle Armor by their use of field guns, primary/secondary weapon types, armor kits, and transport-dependent mechanized variants.

## Non-Goals

- Combat mechanics and damage calculations OUT OF SCOPE
- Battle Armor construction rules (covered by a separate specification)
- ProtoMech construction rules (covered by a separate specification)
- Equipment database / weapon catalog details
- Campaign-level infantry management

## Requirements

### Requirement: Infantry Unit Classification

The system SHALL classify Infantry as a squad-based personnel unit type with `unitType: UnitType.INFANTRY`.

#### Scenario: Infantry unit type identification

- **WHEN** creating or parsing an Infantry unit
- **THEN** `unitType` MUST be `UnitType.INFANTRY`
- **AND** the unit MUST extend `ISquadUnit` from the base unit hierarchy
- **AND** the unit SHALL belong to the `PERSONNEL` unit category

#### Scenario: Infantry type guard

- **WHEN** checking if a unit is Infantry
- **THEN** `isInfantry(unit)` SHALL return `true` when `unit.unitType === UnitType.INFANTRY`
- **AND** `isPersonnelUnit(unit)` SHALL also return `true`

### Requirement: Platoon Composition

Infantry units SHALL be organized as platoons composed of multiple squads. The system SHALL initialize a platoon composition based on motive type with defaults drawn from TechManual.

#### Scenario: Default platoon configuration

- **WHEN** creating a new Infantry platoon with no options
- **THEN** `infantryMotive` SHALL default to Foot and `platoonComposition` SHALL be that motive's default, 7 squads of 4 troopers
- **AND** `squadSize` (troopers per squad) and `numberOfSquads` SHALL mirror `platoonComposition.troopersPerSquad` and `.squads`, so `squadSize` is `4` and `numberOfSquads` is `7`
- **AND** `platoonStrength` SHALL equal `squadSize * numberOfSquads` (28 soldiers)

#### Scenario: Squad size constraints

- **WHEN** setting squad size
- **THEN** `squadSize` MUST be clamped to the range `[1, 10]`
- **AND** the store SHALL enforce `Math.max(1, Math.min(10, squadSize))`

#### Scenario: Number of squads constraints

- **WHEN** setting number of squads
- **THEN** `numberOfSquads` MUST be clamped to the range `[1, 10]`
- **AND** the store SHALL enforce `Math.max(1, Math.min(10, numberOfSquads))`

#### Scenario: Standard platoon count warning

- **WHEN** validating an Infantry unit with more than 4 squads
- **THEN** a warning SHALL be generated: "Unusual number of squads (standard is 2-4)"

#### Scenario: Foot default

- **GIVEN** a new Foot-motive infantry platoon
- **WHEN** composition is initialized
- **THEN** `platoonComposition.squads` SHALL equal 7
- **AND** `platoonComposition.troopersPerSquad` SHALL equal 4
- **AND** total troopers SHALL equal 28

#### Scenario: Jump default

- **GIVEN** a new Jump-motive platoon
- **WHEN** composition is initialized
- **THEN** total troopers SHALL equal 25 (5 × 5)

#### Scenario: Mechanized default

- **GIVEN** a new Mechanized-Tracked platoon
- **WHEN** composition is initialized
- **THEN** total troopers SHALL equal 20 (4 × 5)

#### Scenario: Out-of-range platoon size

- **GIVEN** a platoon with 35 troopers
- **WHEN** validation runs
- **THEN** `VAL-INF-PLATOON` SHALL emit "platoon size 35 exceeds maximum 30"

### Requirement: Motion Types

Infantry units SHALL support multiple motion types determining movement capability. The system SHALL assign movement points based on motive type.

#### Scenario: Supported motion types

- **WHEN** configuring Infantry motion type
- **THEN** the system SHALL support the following `SquadMotionType` values:
  - `FOOT` — standard foot infantry (default, ground MP 1)
  - `JUMP` — jump-capable infantry
  - `MOTORIZED` — motorized transport
  - `MECHANIZED` — mechanized (IFV-transported)
  - `WHEELED` — wheeled transport
  - `TRACKED` — tracked transport
  - `HOVER` — hover transport
  - `VTOL` — VTOL transport
  - `BEAST` — beast-mounted

#### Scenario: Default motion type

- **WHEN** creating a new Infantry platoon with no motion type specified
- **THEN** `motionType` SHALL default to `SquadMotionType.FOOT`
- **AND** `groundMP` SHALL default to `1`
- **AND** `jumpMP` SHALL default to `0`

#### Scenario: Movement point constraints

- **WHEN** setting movement points
- **THEN** `groundMP` MUST be `>= 0`
- **AND** `jumpMP` MUST be `>= 0`

#### Scenario: Foot MP

- **GIVEN** a Foot platoon
- **WHEN** MP is computed
- **THEN** ground MP SHALL equal 1 and jump MP SHALL equal 0

#### Scenario: Jump MP

- **GIVEN** a Jump platoon
- **WHEN** MP is computed
- **THEN** ground MP SHALL equal 3 and jump MP SHALL equal 3

#### Scenario: Mechanized Hover MP

- **GIVEN** a Mechanized-Hover platoon
- **WHEN** MP is computed
- **THEN** ground MP SHALL equal 5

#### Scenario: VTOL troop cap

- **GIVEN** a Mechanized-VTOL platoon
- **WHEN** troopers exceed 10
- **THEN** `VAL-INF-MOTIVE` SHALL emit "VTOL motive supports up to 10 troopers"

### Requirement: Primary Weapon Types

Every Infantry platoon SHALL have a primary weapon type. The platoon SHALL select one primary weapon carried by every trooper.

Every infantry weapon entry (`IInfantryWeaponEntry`) SHALL carry a
canonical `infantryDamage` value: the weapon's damage per trooper, as
used by MegaMek's `Infantry.getDamagePerTrooper()` formula. This value
SHALL be a non-negative number and SHALL be distinct from the existing
`damageDivisor` field, which governs incoming-damage division rather
than outgoing per-trooper damage.

The infantry-weapon catalog SHALL populate `infantryDamage` for every
weapon it lists. The record-sheet print type `IInfantryWeaponSheet`
SHALL surface this per-trooper damage value threaded from the
construction-domain weapon entry.

#### Scenario: Available primary weapon types

- **WHEN** configuring Infantry primary weapon
- **THEN** the system SHALL support the `InfantryPrimaryWeaponType` enum values:
  - `RIFLE`, `LASER`, `SRM`, `FLAMER`, `MACHINE_GUN`, `AUTO_RIFLE`, `NEEDLER`, `GYROJET`, `SUPPORT`, `ARCHAIC`

#### Scenario: Default primary weapon

- **WHEN** creating a new Infantry platoon with no primary weapon specified
- **THEN** `primaryWeapon` SHALL default to `'Rifle'`

#### Scenario: Primary weapon validation

- **WHEN** validating an Infantry unit with no primary weapon defined
- **THEN** a WARNING (not error) SHALL be generated: "Infantry unit has no primary weapon defined"
- **AND** rule `VAL-PERS-003` SHALL produce this warning

#### Scenario: Primary weapon with equipment ID

- **WHEN** setting a primary weapon
- **THEN** `primaryWeapon` SHALL store the weapon display name (string)
- **AND** `primaryWeaponId` MAY store the equipment database ID (optional string)

#### Scenario: Primary weapon applied uniformly

- **GIVEN** a 28-trooper Foot platoon with primary weapon Laser Rifle
- **WHEN** squad fire is computed
- **THEN** all 28 troopers SHALL contribute Laser Rifle damage

#### Scenario: Heavy primary weapon on Foot

- **GIVEN** a Foot platoon
- **WHEN** primary weapon is set to Support Heavy MG (heavy weapon)
- **THEN** `VAL-INF-WEAPON` SHALL emit an error — heavy primary requires Mechanized / Motorized motive

#### Scenario: Infantry weapon entry carries a per-trooper damage value

- **GIVEN** any infantry weapon listed in the infantry-weapon catalog
- **WHEN** that weapon's `IInfantryWeaponEntry` is read
- **THEN** it SHALL expose a non-negative `infantryDamage` value
  representing damage per trooper, distinct from `damageDivisor`

#### Scenario: Per-trooper damage threaded into the record-sheet type

- **GIVEN** an infantry platoon's primary or secondary weapon
- **WHEN** the infantry record-sheet data (`IInfantryWeaponSheet`) is
  extracted
- **THEN** the weapon's `infantryDamage` value SHALL be present on the
  record-sheet weapon entry, sourced from the construction-domain
  `IInfantryWeaponEntry`

### Requirement: Secondary Weapons

Infantry platoons SHALL support optional secondary weapons in addition to the primary. A secondary weapon SHALL be carried by 1 per N troopers.

#### Scenario: Secondary weapon configuration

- **WHEN** configuring a secondary weapon
- **THEN** `secondaryWeapon` SHALL store the weapon name (string or undefined)
- **AND** `secondaryWeaponId` MAY store the equipment database ID
- **AND** `secondaryWeaponCount` SHALL specify the number of secondary weapons per squad, the unit the source files use (`secondn`: MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587, `BLKInfantryFile.java:114-116`, `ConvInfantry.java:1523-1552`)

#### Scenario: Default secondary weapon state

- **WHEN** creating a new Infantry platoon
- **THEN** `secondaryWeapon` SHALL be `undefined`
- **AND** `secondaryWeaponCount` SHALL default to `0`

#### Scenario: Secondary weapon count constraint

- **WHEN** setting secondary weapon count
- **THEN** the value MUST be `>= 0`

#### Scenario: Secondary weapon ratio

- **GIVEN** a squad of 8 troopers and a secondary weapon whose editor ratio is 1-per-4
- **WHEN** the player selects that secondary weapon in the editor
- **THEN** `secondaryWeaponCount` SHALL be set to `floor(troopersPerSquad / ratio)`, here 2 per squad, and a ratio of 0 or less gives 0
- **AND** the count is a default for a new selection: a count already stored or imported SHALL be kept when the unit is opened, and selecting None SHALL clear the weapon and set the count to 0
- **AND** the count is not multiplied by the number of squads when it is stored or shown

#### Scenario: Secondary count is shown, not edited

- **WHEN** a secondary weapon is selected in the editor
- **THEN** the Secondary Weapons tab shows the stored count as "<n> per squad"
- **AND** the editor provides no separate field to change that count, so a different count can come only from an imported unit; this is a stated limit of the editor, not a rule of the game

#### Scenario: Secondary count stays savable when the squad changes

- **GIVEN** a secondary weapon whose editor default would be 0 per squad for the current Troopers / Squad (for example SRM Launcher, 1-per-4, with 3 troopers)
- **WHEN** the player selects it
- **THEN** the editor SHALL refuse the selection, keep the stored weapon and count, and show the reason linked to the control, because a 0 count is not saved and the weapon would be lost on reopen
- **AND** when Troopers / Squad changes, the stored count SHALL be kept unchanged, including an imported count, and for an editor table weapon the editor SHALL state its default for the new size when that differs
- **AND** a Troopers / Squad value smaller than the stored secondary count SHALL be refused with its reason, since each secondary weapon needs at least one trooper (MegaMek 48fcb2f64 `TestInfantry.java:191-210`)

#### Scenario: New secondary pick respects the secondary weapon maximum

- **GIVEN** the validator's secondary weapons per squad maximum for the platoon's effective motive, specialization and augmentations (MegaMek 48fcb2f64 `TestInfantry.java:185-189,365-394`), for example 2 for a foot platoon with no specialization
- **WHEN** the player selects a secondary weapon whose ratio default exceeds it (for example Support Heavy MG, 1-per-2, with 7 troopers per squad)
- **THEN** the stored count SHALL be the maximum, here 2 per squad, and the editor default stated for a stored count SHALL use the same cap
- **AND** when the maximum is 0 the selection SHALL be refused with its reason linked to the control
- **AND** a stored or imported count SHALL NOT be changed by the cap

### Requirement: Field Guns

The system SHALL support field guns as equipment unique to the Infantry unit type.

#### Scenario: Field gun data structure

- **WHEN** adding a field gun to an Infantry platoon
- **THEN** each field gun SHALL be represented as `IInfantryFieldGun`:
  - `equipmentId: string` — equipment ID of the field gun
  - `name: string` — display name
  - `crew: number` — number of crew required to operate

#### Scenario: Default field gun crew

- **WHEN** parsing field guns from BLK format
- **THEN** crew SHALL default to `2` per field gun

#### Scenario: Jump infantry field gun restriction

- **WHEN** validating an Infantry unit with `motionType === SquadMotionType.JUMP`
- **AND** the unit has one or more field guns
- **THEN** validation SHALL produce an error: "Jump infantry cannot carry field guns"

#### Scenario: Field gun crew size validation

- **WHEN** validating an Infantry unit with a field gun
- **AND** the field gun's `crew` exceeds the unit's `squadSize`
- **THEN** validation SHALL produce an error: "Field gun {name} requires more crew than squad size"

#### Scenario: Field gun store actions

- **WHEN** managing field guns in the Infantry store
- **THEN** `addFieldGun(gun)` SHALL append a gun to the `fieldGuns` array
- **AND** `removeFieldGun(equipmentId)` SHALL remove the gun matching the equipment ID
- **AND** `clearFieldGuns()` SHALL empty the `fieldGuns` array

### Requirement: Armor Kits

Infantry units SHALL support armor kit selection affecting damage divisor. The system SHALL support armor kits that modify survival and combat without adding mech-scale armor points.

#### Scenario: Available armor kits

- **WHEN** selecting an armor kit
- **THEN** the system SHALL support the `InfantryArmorKit` enum values:
  - `NONE`, `STANDARD`, `FLAK`, `ABLATIVE`, `SNEAK_CAMO`, `SNEAK_IR`, `SNEAK_ECM`, `SNEAK_CAMO_IR`, `SNEAK_IR_ECM`, `SNEAK_COMPLETE`, `CLAN`, `ENVIRONMENTAL`

#### Scenario: Default armor kit

- **WHEN** creating a new Infantry platoon
- **THEN** `armorKit` SHALL default to `InfantryArmorKit.NONE`
- **AND** `damageDivisor` SHALL default to `1`

#### Scenario: Armor kit damage divisor mapping

- **WHEN** setting an armor kit
- **THEN** `damageDivisor` SHALL be automatically computed by `getArmorKitDivisor()`:
  - `NONE`, `STANDARD`, `FLAK` => `1`
  - `ABLATIVE` => `1.5`
  - `SNEAK_CAMO`, `SNEAK_IR`, `SNEAK_ECM`, `SNEAK_CAMO_IR`, `SNEAK_IR_ECM`, `SNEAK_COMPLETE` => `1`
  - `CLAN` => `2`
  - `ENVIRONMENTAL` => `1`

#### Scenario: Damage divisor floor

- **WHEN** setting `damageDivisor` directly
- **THEN** the value MUST be `>= 1`

#### Scenario: Flak kit modifier

- **GIVEN** an infantry platoon wearing Flak armor
- **WHEN** incoming damage is computed
- **THEN** damage divisor SHALL be applied per TW flak rules (ballistic resistance)

#### Scenario: Sneak suit motive restriction

- **GIVEN** a Motorized platoon
- **WHEN** armor kit is set to Sneak Camo
- **THEN** `VAL-INF-ARMOR-KIT` SHALL emit "Sneak suits require Foot motive"

#### Scenario: Environmental Sealing enables vacuum

- **GIVEN** a platoon with Environmental Sealing kit
- **WHEN** a vacuum / underwater scenario is started
- **THEN** the platoon SHALL be allowed to deploy

### Requirement: Specializations

The system SHALL support specialization types for Infantry platoons.

#### Scenario: Available specializations

- **WHEN** configuring Infantry specialization
- **THEN** the system SHALL support the `InfantrySpecialization` enum values:
  - `NONE`, `ANTI_MECH`, `PARATROOPER`, `MOUNTAIN`, `MARINE`, `XCT`, `TAG`, `ENGINEER`

#### Scenario: Default specialization

- **WHEN** creating a new Infantry platoon
- **THEN** `specialization` SHALL default to `InfantrySpecialization.NONE`

### Requirement: Anti-Mech Training

The system SHALL support anti-mech training that MUST enable swarm and leg attacks.

#### Scenario: Anti-mech capability flags

- **WHEN** an Infantry unit has `hasAntiMechTraining === true`
- **THEN** `canSwarm` SHALL be `true`
- **AND** `canLegAttack` SHALL be `true`

#### Scenario: Default anti-mech state

- **WHEN** creating a new Infantry platoon
- **THEN** `hasAntiMechTraining` SHALL be `false`
- **AND** `canSwarm` SHALL be `false`
- **AND** `canLegAttack` SHALL be `false`

#### Scenario: Anti-mech training validation

- **WHEN** validating an Infantry unit where `canSwarm` is `true`
- **AND** `hasAntiMechTraining` is `false`
- **THEN** validation SHALL produce an error: "Swarm attacks require anti-mech training"

### Requirement: Augmentation

The system SHALL support cybernetic augmentation for Infantry platoons.

#### Scenario: Augmentation configuration

- **WHEN** setting augmentation
- **THEN** `isAugmented` SHALL be set to the boolean value
- **AND** if `isAugmented === true`, `augmentationType` MAY specify the type (e.g., `'DEST'`)
- **AND** if `isAugmented === false`, `augmentationType` SHALL be cleared to `undefined`

#### Scenario: Default augmentation state

- **WHEN** creating a new Infantry platoon
- **THEN** `isAugmented` SHALL be `false`
- **AND** `augmentationType` SHALL be `undefined`

### Requirement: Infantry State Shape

The Infantry state SHALL be defined by `InfantryState` and managed via Zustand stores.

#### Scenario: Complete state interface

- **WHEN** defining the Infantry store state
- **THEN** `InfantryState` SHALL include:
  - **Identity**: `id` (readonly string), `name`, `chassis`, `model`, `mulId`, `year`, `rulesLevel`
  - **Classification**: `techBase` (Inner Sphere or Clan), `unitType` (always `UnitType.INFANTRY`)
  - **Platoon Configuration**: `infantryMotive`, `platoonComposition` (`squads`, `troopersPerSquad`, the editable source), the mirrored `squadSize` and `numberOfSquads`, `motionType`, `groundMP`, `jumpMP`
  - **Battle Value**: optional `bvBreakdown`, or `bvUnavailableReason` (and `bvUnavailableWeapon` when a weapon field caused it) when no value can be stated
  - **Weapons**: `primaryWeapon`, `primaryWeaponId?`, `secondaryWeapon?`, `secondaryWeaponId?`, `secondaryWeaponCount`
  - **Protection**: `armorKit`, `damageDivisor`
  - **Specialization**: `specialization`, `hasAntiMechTraining`, `isAugmented`, `augmentationType?`
  - **Field Guns**: `fieldGuns: IInfantryFieldGun[]`
  - **Metadata**: `isModified`, `createdAt`, `lastModifiedAt`

#### Scenario: Display name from chassis and model

- **WHEN** the store creates an Infantry unit, or its chassis or model is set (`setChassis`, `setModel` from the shared identity actions, used by the Platoon and Overview tabs)
- **THEN** `name` SHALL be the chassis and the model joined by one space, and exactly the chassis when the model is empty, so a complete multi-word chassis never gains a trailing space (`composeUnitName`, `src/utils/unit/composeUnitName.ts`)
- **AND** the chassis and model fields keep their own values, so showing the combined name changes no saved field

#### Scenario: Store persistence

- **WHEN** persisting Infantry state to localStorage
- **THEN** the storage key SHALL be `megamek-infantry-{id}`
- **AND** all state fields SHALL be partitioned for persistence (full state)
- **AND** `skipHydration` SHALL be `true` (manual hydration via registry)

#### Scenario: Store context and hooks

- **WHEN** accessing the Infantry store in React components
- **THEN** `InfantryStoreContext` SHALL provide the store via React Context
- **AND** `useInfantryStore(selector)` SHALL select state from context
- **AND** `useInfantryStoreApi()` SHALL return the raw store API
- **AND** both hooks SHALL throw if used outside `InfantryStoreContext.Provider`

### Requirement: IInfantry Interface

The parsed Infantry unit SHALL conform to the `IInfantry` interface extending `ISquadUnit`.

#### Scenario: IInfantry extends ISquadUnit

- **WHEN** defining the parsed Infantry data model
- **THEN** `IInfantry` SHALL extend `ISquadUnit` (which extends `IBaseUnit`)
- **AND** SHALL include Infantry-specific fields:
  - `numberOfSquads: number` — squads in platoon
  - `platoonStrength: number` — total soldiers (`squadSize * numberOfSquads`)
  - `primaryWeapon: string`, `primaryWeaponId?: string`
  - `secondaryWeapon?: string`, `secondaryWeaponId?: string`, `secondaryWeaponCount: number`
  - `armorKit: InfantryArmorKit`
  - `specialization: InfantrySpecialization`
  - `fieldGuns: readonly IInfantryFieldGun[]`
  - `hasAntiMechTraining: boolean`, `isAugmented: boolean`, `augmentationType?: string`
  - `canSwarm: boolean`, `canLegAttack: boolean`

### Requirement: BLK Format Parsing

The system SHALL parse Infantry units from BLK document format.

#### Scenario: Basic BLK field mapping

- **WHEN** parsing an Infantry BLK document
- **THEN** `squadSize` SHALL map from `document.squadSize` (default `7`)
- **AND** `numberOfSquads` SHALL map from `document.squadn` (default `4`)
- **AND** `primaryWeapon` SHALL map from `document.primary` (default `'Rifle'`)
- **AND** `secondaryWeapon` SHALL map from `document.secondary`
- **AND** `secondaryWeaponCount` SHALL map from `document.secondn` (default `0`)
- **AND** `platoonStrength` SHALL be calculated as `squadSize * numberOfSquads`

#### Scenario: Motion type mapping from BLK

- **WHEN** parsing motion type from BLK `document.motionType`
- **THEN** the string SHALL be case-insensitively mapped:
  - `'foot'` or `'leg'` => `SquadMotionType.FOOT`
  - `'jump'` => `SquadMotionType.JUMP`
  - `'motorized'` => `SquadMotionType.MOTORIZED`
  - `'mechanized'` => `SquadMotionType.MECHANIZED`
  - `'wheeled'` => `SquadMotionType.WHEELED`
  - `'tracked'` => `SquadMotionType.TRACKED`
  - `'hover'` => `SquadMotionType.HOVER`
  - `'vtol'` => `SquadMotionType.VTOL`
  - `'beast'` => `SquadMotionType.BEAST`
- **AND** unknown values SHALL default to `SquadMotionType.FOOT`

#### Scenario: Armor kit mapping from BLK

- **WHEN** parsing armor kit from BLK `document.armorKit`
- **THEN** the string SHALL be case-insensitively mapped:
  - `'none'` => `InfantryArmorKit.NONE`
  - `'standard'` => `InfantryArmorKit.STANDARD`
  - `'flak'` => `InfantryArmorKit.FLAK`
  - `'ablative'` => `InfantryArmorKit.ABLATIVE`
  - `'clan'` => `InfantryArmorKit.CLAN`
  - `'environmental'` => `InfantryArmorKit.ENVIRONMENTAL`
- **AND** unknown values SHALL default to `InfantryArmorKit.NONE`

#### Scenario: Movement parsing from BLK

- **WHEN** parsing movement from BLK
- **THEN** `groundMP` SHALL map from `document.cruiseMP` (default `1`)
- **AND** `jumpMP` SHALL map from `document.jumpingMP` (default `0`)
- **AND** `umuMP` SHALL be set to `0`

#### Scenario: Field gun parsing from BLK

- **WHEN** parsing field guns from BLK equipment
- **THEN** the handler SHALL scan `document.equipmentByLocation` entries
- **AND** any equipment name containing `'field gun'` (case-insensitive) SHALL be parsed as `IInfantryFieldGun`
- **AND** each field gun SHALL have `crew` default to `2`

#### Scenario: Specialization parsing from BLK raw tags

- **WHEN** parsing specialization from `document.rawTags.specialization`
- **THEN** the string SHALL be case-insensitively matched:
  - contains `'anti-mech'` or `'antimech'` => `ANTI_MECH`
  - contains `'para'` => `PARATROOPER`
  - contains `'mountain'` => `MOUNTAIN`
  - contains `'marine'` => `MARINE`
  - contains `'xct'` => `XCT`
  - contains `'tag'` => `TAG`
  - contains `'engineer'` => `ENGINEER`
- **AND** missing or unrecognized values SHALL default to `InfantrySpecialization.NONE`

#### Scenario: Anti-mech and augmentation flags from BLK

- **WHEN** parsing special flags from `document.rawTags`
- **THEN** `hasAntiMechTraining` SHALL be `true` if `rawTags.antimech` is `'true'` or `'1'`
- **AND** `isAugmented` SHALL be `true` if `rawTags.augmented` is `'true'` or `'1'`
- **AND** `augmentationType` SHALL map from `rawTags.augmentationtype`

#### Scenario: Tech base parsing from BLK

- **WHEN** parsing tech base from BLK `document.type` string
- **THEN** if the string contains `'clan'` (case-insensitive) and NOT `'mixed'`, tech base SHALL be `TechBase.CLAN`
- **AND** otherwise tech base SHALL default to `TechBase.INNER_SPHERE`

#### Scenario: Rules level parsing from BLK

- **WHEN** parsing rules level from BLK `document.type` string
- **THEN** `'level 1'` or `'introductory'` => `RulesLevel.INTRODUCTORY`
- **AND** `'level 2'` or `'standard'` => `RulesLevel.STANDARD`
- **AND** `'level 3'` or `'advanced'` => `RulesLevel.ADVANCED`
- **AND** default SHALL be `RulesLevel.INTRODUCTORY`

### Requirement: BLK Format Serialization

The system SHALL serialize Infantry units to the standard serialized format.

#### Scenario: Serialized Infantry fields

- **WHEN** serializing an Infantry unit
- **THEN** `configuration` SHALL be set to `unit.motionType`
- **AND** `rulesLevel` SHALL be set to `String(unit.rulesLevel)`
- **AND** common fields (chassis, model, unitType) SHALL be included

#### Scenario: Deserialization placeholder

- **WHEN** attempting to deserialize an Infantry unit from standard format
- **THEN** the handler SHALL return a failure result with message: "Infantry deserialization not yet implemented"

### Requirement: Infantry Validation Rules

The system SHALL validate Infantry units using both handler-specific and shared personnel rules.

#### Scenario: Squad size range validation (handler)

- **WHEN** validating squad size in `InfantryUnitHandler`
- **THEN** squad size outside range `[1, 10]` SHALL produce an error: "Infantry squad size must be between 1 and 10"

#### Scenario: Squad size positive integer validation (shared rule VAL-PERS-001)

- **WHEN** validating squad size via `PersonnelSquadSizeValid`
- **THEN** squad size MUST be a positive integer
- **AND** `undefined`, `0`, negative, or non-integer values SHALL produce error severity `ERROR`
- **AND** this rule applies to both Infantry and Battle Armor unit types

#### Scenario: Primary weapon required (shared rule VAL-PERS-003)

- **WHEN** validating via `InfantryPrimaryWeaponRequired`
- **THEN** missing primary weapon SHALL produce severity `WARNING` (not error)
- **AND** this rule applies only to `UnitType.INFANTRY`

### Requirement: Weight Calculation

The system SHALL calculate Infantry platoon weight.

#### Scenario: Weight from platoon strength

- **WHEN** calculating Infantry weight
- **THEN** base weight SHALL be `platoonStrength * 0.08` tons (80kg per soldier)
- **AND** each field gun SHALL add `0.5` tons
- **AND** total weight SHALL be the sum

#### Scenario: Weight calculation example

- **WHEN** a platoon has 28 soldiers and 0 field guns
- **THEN** weight SHALL be `28 * 0.08 = 2.24` tons

#### Scenario: Weight with field guns example

- **WHEN** a platoon has 16 soldiers and 2 field guns
- **THEN** weight SHALL be `16 * 0.08 + 2 * 0.5 = 2.28` tons

### Requirement: Battle Value Calculation

The system SHALL use the [infantry BV rules](../battle-value-system/spec.md#requirement-infantry-bv-dispatch) for the platoon and its breakdown.

#### Scenario: Base BV per soldier

- **WHEN** calculating Infantry BV
- **THEN** the per-trooper calculation SHALL use the platoon's actual loadout

#### Scenario: Weapon BV modifiers

- **WHEN** only a weapon's display name changes
- **THEN** the resolved weapon contribution SHALL stay the same

#### Scenario: Anti-mech training BV modifier

- **WHEN** `hasAntiMechTraining` is `true`
- **THEN** the [training modifier](../battle-value-system/spec.md#requirement-infantry-anti-mech-training-multiplier) SHALL apply once

#### Scenario: Armor BV modifier

- **WHEN** `armorKit` is not `NONE`
- **THEN** the [per-trooper calculation](../battle-value-system/spec.md#requirement-infantry-per-trooper-bv) SHALL use the selected kit

#### Scenario: Total BV calculation

- **WHEN** calculating total BV
- **THEN** the displayed value SHALL match the final platoon breakdown

#### Scenario: Unsupported BV stays unavailable

- **WHEN** the platoon's BV cannot be computed, for example because a weapon reference resolves to no priced weapon (`UnresolvedInfantryWeaponError`, see `src/utils/construction/infantry/RULES.md`)
- **THEN** the store SHALL hold no `bvBreakdown` and SHALL hold the cause in `bvUnavailableReason` (naming the weapon field in `bvUnavailableWeapon` when a weapon caused it), and the editor SHALL NOT fail or substitute an estimate or 0
- **AND** the status bar BV SHALL read "Unavailable" in the warning state with the reason as its tooltip, and the record sheet SHALL print "BV unavailable"
- **AND** Transport Wt SHALL likewise read "Unavailable" with its reason when the carrying weight cannot be read

#### Scenario: Choose a weapon with a known BV

- **GIVEN** a platoon that uses catalog weapon prices
- **WHEN** a primary or secondary choice has no entry in the source BV table
- **THEN** the dropdown SHALL identify the choice with "(no BV)" while keeping the stored name and ID unchanged
- **AND** a selected weapon that prevents calculation SHALL be identified beside its control and linked to the explanation for screen readers
- **AND** after correcting a selection, the editor SHALL show the next unresolved field if one remains or the computed BV when available
- **AND** platoons priced with editor weapon data SHALL keep their regular weapon labels

### Requirement: Customizer UI

The Infantry customizer SHALL present the focused tabs of the infantry tab set, each editing its own part of the platoon through real controls, and SHALL say plainly what a tab cannot edit. The tab names and their order are owned by `openspec/specs/multi-unit-tabs/spec.md`.

#### Scenario: Customizer component structure

- **WHEN** rendering the Infantry customizer
- **THEN** `InfantryCustomizer` SHALL wrap content in `InfantryStoreContext.Provider`
- **AND** SHALL render a status bar of Troopers, Transport Wt, Protection, Movement and BV above the tab bar, and the tab bar and panel from the `INFANTRY_TABS` registry, opening on Platoon unless told otherwise
- **AND** SHALL hide the status bar below 640px while the Preview tab is active

#### Scenario: Platoon tab

- **WHEN** rendering the Platoon tab
- **THEN** it SHALL show Identity (Unit Name from `chassis`, Variant from `model`, Tech Base as an Inner Sphere or Clan select)
- **AND** Platoon Configuration with a Motive Type select over every `InfantryMotive`, Squads (1-10), Troopers / Squad (1-10) and Platoon Strength as a computed display ("<n> soldiers")
- **AND** Ground MP and Jump MP SHALL be read-only displays set by the chosen motive; the editor has no separate MP control, which is a stated limit of the editor

#### Scenario: Weapon tabs

- **WHEN** rendering the Primary Weapon or Secondary Weapons tab
- **THEN** each SHALL be a select over the weapon table, with heavy primary weapons offered only for the motives in `HEAVY_WEAPON_MOTIVES`, and Secondary offering "None"
- **AND** choosing a weapon SHALL store both its name and its table id
- **AND** a stored weapon missing from the table SHALL remain visible as a disabled option labelled with its projected display name (`smallUnitEquipmentName` expands a known catalog token to the catalog name and leaves a custom label as it is), without rewriting the stored name or id
- **AND** the Secondary Weapons tab SHALL show the per-squad count as described under Secondary Weapons

#### Scenario: Field Guns tab

- **WHEN** the motive is Foot or Motorized
- **THEN** the Field Guns tab SHALL list each assigned gun with its crew and an editable ammo count, a Remove button, and an Add Field Gun select that disables a gun already added
- **AND** for any other motive the tab SHALL NOT appear, and if it is reached anyway it SHALL say "Field guns require Foot or Motorized motive." and disable the add control

#### Scenario: Specialization tab

- **WHEN** rendering the Specialization tab
- **THEN** it SHALL show Armor Kit, Specialization (every `InfantrySpecialization`) and an Anti-Mech Training checkbox
- **AND** the sneak kits SHALL be offered only for motives in `SNEAK_ELIGIBLE_MOTIVES` (Foot); a stored kit the motive cannot use SHALL stay shown as a disabled option with an alert, "Sneak suits require Foot movement. Choose another armor kit or change Motive Type on the Platoon tab."

#### Scenario: Read-only mode

- **WHEN** `readOnly` prop is `true`
- **THEN** all inputs and selects SHALL be disabled
- **AND** no store actions SHALL be invoked on change events

#### Scenario: Computed platoon strength display

- **WHEN** squads or troopers per squad changes
- **THEN** the Platoon Strength display SHALL update to `squads * troopersPerSquad` with suffix " soldiers"

**Source**: `src/components/customizer/infantry/InfantryCustomizer.tsx`, `InfantryBuildTab.sections.tsx`, `InfantryBuildTab.logic.ts`, `InfantryFieldGunsTab.tsx`, `InfantrySpecializationTab.tsx`, `InfantryProtectionSection.tsx`; `src/components/customizer/tabs/customizerTabPanel.ts` (`editorStatsClass`). The tab layout and the limits above are chosen editor policy, not MegaMek rules.

### Requirement: Handler Registration

The `InfantryUnitHandler` SHALL be registered in the unit type handler system.

#### Scenario: Handler identity

- **WHEN** creating an `InfantryUnitHandler`
- **THEN** `unitType` SHALL be `UnitType.INFANTRY`
- **AND** `displayName` SHALL be `'Infantry'`
- **AND** `getLocations()` SHALL return `['Platoon']`

#### Scenario: Handler can-handle check

- **WHEN** checking if the handler can handle a BLK document
- **THEN** it SHALL return `true` only when `document.mappedUnitType === UnitType.INFANTRY`

#### Scenario: Factory function

- **WHEN** calling `createInfantryHandler()`
- **THEN** a new `InfantryUnitHandler` instance SHALL be returned
- **AND** each call SHALL create an independent instance

### Requirement: Transport Requirements

The system SHALL classify Infantry platoons by transport dependency based on motion type.

#### Scenario: Transport-dependent motion types

- **WHEN** an Infantry platoon has `motionType` of `MECHANIZED`, `WHEELED`, `TRACKED`, `HOVER`, or `VTOL`
- **THEN** the platoon is classified as transport-dependent
- **AND** ground MP SHALL reflect the transport vehicle's movement capability

#### Scenario: Foot and jump infantry independence

- **WHEN** an Infantry platoon has `motionType` of `FOOT` or `JUMP`
- **THEN** the platoon is classified as independent (no transport required)

### Requirement: Infantry BV Breakdown on Unit State

Every infantry platoon SHALL carry an `IInfantryBVBreakdown` populated by the calculator.

#### Scenario: Breakdown shape

- **GIVEN** an infantry platoon after construction completes
- **WHEN** BV is computed
- **THEN** `unit.bvBreakdown` SHALL contain `perTrooper`, `motiveMultiplier`, `antiMechMultiplier`, `fieldGunBV`, `platoonBV`, `pilotMultiplier`, `final`

#### Scenario: Breakdown live update

- **GIVEN** an existing platoon with BV 420
- **WHEN** the user toggles Anti-Mech training on
- **THEN** `unit.bvBreakdown.antiMechMultiplier` SHALL become 1.1
- **AND** `unit.bvBreakdown.final` SHALL update live

### Requirement: Infantry BV Parity Harness

The validation tooling SHALL produce an infantry BV parity report.

#### Scenario: Validator output

- **WHEN** the infantry BV validator runs
- **THEN** it SHALL emit `validation-output/infantry-bv-validation-report.json`
- **AND** the report SHALL list each platoon with `computedBV`, `mulBV`, `delta`, `deltaPct`

### Requirement: Field Gun Crew Integration

The system SHALL allow a platoon to crew one field gun from the approved list.

#### Scenario: Field gun crew

- **GIVEN** a 20-trooper platoon crewing an AC/5 field gun (crew 3)
- **WHEN** effective combat-ready trooper count is computed
- **THEN** 17 troopers SHALL contribute personal weapons
- **AND** 3 troopers SHALL operate the field gun

#### Scenario: Over-crew field gun

- **GIVEN** a 5-trooper platoon with an AC/20 field gun (crew 5)
- **WHEN** validation runs
- **THEN** `VAL-INF-FIELD-GUN` SHALL emit "field gun crew ≥ platoon size"

### Requirement: Anti-Mech Training Combat Activation

The system SHALL support an anti-mech training flag enabling leg / swarm attacks in combat.

#### Scenario: Anti-mech enabled

- **GIVEN** a Foot platoon with `antiMechTraining = true`
- **WHEN** combat options are enumerated
- **THEN** Leg Attack and Swarm Attack SHALL be available options
- **AND** the BV multiplier for anti-mech training SHALL be recorded for the BV calculator

#### Scenario: Motorized cannot train anti-mech

- **GIVEN** a Motorized platoon with `antiMechTraining = true`
- **WHEN** validation runs
- **THEN** `VAL-INF-ANTI-MECH` SHALL emit "anti-mech training requires Foot, Jump, or Mechanized motive"

### Requirement: Infantry Construction Validation Registry

The validation registry SHALL include the `VAL-INF-*` rule group.

#### Scenario: Rule ids registered

- **WHEN** the validation registry initializes
- **THEN** `VAL-INF-PLATOON`, `VAL-INF-MOTIVE`, `VAL-INF-ARMOR-KIT`, `VAL-INF-WEAPON`, `VAL-INF-FIELD-GUN`, and `VAL-INF-ANTI-MECH` SHALL be registered

### Requirement: Infantry Platoon Combat State

Each infantry platoon SHALL carry combat state tracked across the battle.

#### Scenario: Combat state initialization

- **GIVEN** a 28-trooper Foot platoon entering combat
- **WHEN** combat state is initialized
- **THEN** `unit.combatState.state.survivingTroopers` SHALL equal 28
- **AND** `morale = "normal"`, `pinned = false`, `routed = false`
- **AND** `fieldGunOperational` SHALL reflect whether the field gun is present and crewed
- **AND** `antiMechCommitted` SHALL be `false`

#### Scenario: State after casualties

- **GIVEN** the same platoon after taking 15 casualties
- **WHEN** combat state is read
- **THEN** `survivingTroopers` SHALL equal 13
- **AND** casualties past 75% SHALL have triggered a morale check

### Requirement: Field Gun Crew Damage

Field gun crew SHALL share in platoon damage; per 2 points of kit-adjusted damage, 1 crew is lost.

#### Scenario: Field gun crew casualty

- **GIVEN** an AC/5 field gun with 3 crew, operated by an otherwise-20-trooper platoon
- **WHEN** 4 kit-adjusted damage hits the field gun hex
- **THEN** 2 field gun crew SHALL die
- **AND** field gun remains operational (1 crew left)

#### Scenario: Field gun destroyed

- **GIVEN** a 3-crew field gun where all 3 die
- **WHEN** the final crew death event fires
- **THEN** `FieldGunDestroyed` SHALL fire
- **AND** the field gun SHALL no longer be a firing option

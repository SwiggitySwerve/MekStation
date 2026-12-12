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
- **THEN** `squadSize` SHALL default to `7` soldiers per squad
- **AND** `numberOfSquads` SHALL default to `4`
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

Infantry weapon data (per-trooper damage, ranges, heat, BV, and the
support and archaic flags) SHALL have one source: the equipment catalog,
checked against pinned MegaMek. Each editor weapon option SHALL name one
catalog infantry weapon and take its damage, ranges and heat from it, and
no second table of infantry weapon damage, ranges, BV or flags SHALL
exist.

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

#### Scenario: Bare weapon name resolves to pinned facts

- **GIVEN** a weapon reference with the name `Gyrojet Rifle` and no id
- **WHEN** the infantry weapon is resolved
- **THEN** its per-trooper damage SHALL be 0.35 and its long range 3,
  the pinned `InfantryRifleGyrojetRifleWeapon` values, whether the name
  matches the editor option or the catalog weapon

#### Scenario: Source-fact BV reads the catalog

- **GIVEN** a catalog infantry unit priced from source facts
- **WHEN** its BV is computed
- **THEN** each trooper weapon's BV and support and archaic flags SHALL
  come from that weapon's equipment-catalog entry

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
- **AND** `secondaryWeaponCount` SHALL specify the number of secondary weapons per squad

#### Scenario: Default secondary weapon state

- **WHEN** creating a new Infantry platoon
- **THEN** `secondaryWeapon` SHALL be `undefined`
- **AND** `secondaryWeaponCount` SHALL default to `0`

#### Scenario: Secondary weapon count constraint

- **WHEN** setting secondary weapon count
- **THEN** the value MUST be `>= 0`

#### Scenario: Secondary weapon ratio

- **GIVEN** a 28-trooper platoon with secondary SRM Launcher at ratio 1-per-4
- **WHEN** secondary count is computed
- **THEN** 7 troopers SHALL carry the secondary (28 / 4)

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
  - **Platoon Configuration**: `squadSize`, `numberOfSquads`, `motionType`, `groundMP`, `jumpMP`
  - **Weapons**: `primaryWeapon`, `primaryWeaponId?`, `secondaryWeapon?`, `secondaryWeaponId?`, `secondaryWeaponCount`
  - **Protection**: `armorKit`, `damageDivisor`
  - **Specialization**: `specialization`, `hasAntiMechTraining`, `isAugmented`, `augmentationType?`
  - **Field Guns**: `fieldGuns: IInfantryFieldGun[]`
  - **Metadata**: `isModified`, `createdAt`, `lastModifiedAt`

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

The system SHALL calculate Infantry battle value (BV).

#### Scenario: Base BV per soldier

- **WHEN** calculating Infantry BV
- **THEN** base BV per soldier SHALL be `2`

#### Scenario: Weapon BV modifiers

- **WHEN** primary weapon name contains `'laser'` (case-insensitive)
- **THEN** BV per soldier SHALL increase by `1`
- **WHEN** primary weapon name contains `'srm'` (case-insensitive)
- **THEN** BV per soldier SHALL increase by `2`

#### Scenario: Anti-mech training BV modifier

- **WHEN** `hasAntiMechTraining` is `true`
- **THEN** BV per soldier SHALL increase by `1`

#### Scenario: Armor BV modifier

- **WHEN** `armorKit` is not `NONE`
- **THEN** BV per soldier SHALL increase by `0.5`

#### Scenario: Total BV calculation

- **WHEN** calculating total BV
- **THEN** total BV SHALL be `Math.round(platoonStrength * bvPerSoldier)`

### Requirement: Customizer UI

The Infantry customizer SHALL provide a simplified single-tab interface.

#### Scenario: Customizer component structure

- **WHEN** rendering the Infantry customizer
- **THEN** `InfantryCustomizer` SHALL wrap content in `InfantryStoreContext.Provider`
- **AND** SHALL display a header: "Infantry Platoon Configuration"
- **AND** SHALL render a single `InfantryBuildTab` component

#### Scenario: Build tab sections

- **WHEN** rendering the `InfantryBuildTab`
- **THEN** the tab SHALL display four sections:
  1. **Identity** — Unit Name (chassis), Variant (model), Tech Base (IS/Clan select)
  2. **Platoon Configuration** — Squad Size (1-10), Number of Squads (1-10), Platoon Strength (computed display), Motion Type (Foot/Motorized/Mechanized/Jump), Ground MP (0-5), Jump MP (0-5)
  3. **Weapons** — Primary Weapon (text input), Secondary Weapon (text input, placeholder "None"), Secondary Count (number input)
  4. **Protection & Specialization** — Armor Kit (select from all `InfantryArmorKit` values), Specialization (select from all `InfantrySpecialization` values), Anti-Mech Training (checkbox)

#### Scenario: Read-only mode

- **WHEN** `readOnly` prop is `true`
- **THEN** all inputs and selects SHALL be disabled
- **AND** no store actions SHALL be invoked on change events

#### Scenario: Computed platoon strength display

- **WHEN** squad size or number of squads changes
- **THEN** the Platoon Strength display SHALL update to `squadSize * numberOfSquads` with suffix " soldiers"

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
- **THEN** `unit.combatState.platoon.survivingTroopers` SHALL equal 28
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

## Implementation Mapping

| Concept                                      | Source File                                                         |
| -------------------------------------------- | ------------------------------------------------------------------- |
| `InfantryState` interface + defaults         | `src/stores/infantryState.ts`                                       |
| Zustand store factory + actions              | `src/stores/useInfantryStore.ts`                                    |
| `IInfantry` + `IInfantryFieldGun` interfaces | `src/types/unit/PersonnelInterfaces.ts`                             |
| `ISquadUnit` + `SquadMotionType` base types  | `src/types/unit/BaseUnitInterfaces.ts`                              |
| BLK parsing + validation + serialization     | `src/services/units/handlers/InfantryUnitHandler.ts`                |
| Shared personnel validation rules            | `src/services/validation/rules/personnel/PersonnelCategoryRules.ts` |
| Customizer UI                                | `src/components/customizer/infantry/InfantryCustomizer.tsx`         |
| Build tab UI                                 | `src/components/customizer/infantry/InfantryBuildTab.tsx`           |
| Unit store registry (shared)                 | `src/stores/unitStoreRegistry.ts`                                   |

## Dependencies

### Depends On

- **Base Unit Interfaces** — `ISquadUnit`, `IBaseUnit`, `SquadMotionType`, `ISquadMovement`
- **BattleMech Interfaces** — `UnitType` enum
- **Unit Validation Framework** — `IUnitValidationRuleDefinition`, validation context
- **Personnel Category Rules** — shared `VAL-PERS-001` (squad size), `VAL-PERS-003` (primary weapon)
- **BLK Format** — `IBlkDocument` for parsing
- **Unit Store Architecture** — `createStoreRegistry` pattern, `clientSafeStorage`

### Depended On By

- **Force Builder** — Infantry platoons can be added to combat forces
- **Record Sheet Export** — Infantry record sheet generation
- **Compendium** — Infantry units in unit catalog

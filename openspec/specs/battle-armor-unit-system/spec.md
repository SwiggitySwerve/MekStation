# battle-armor-unit-system Specification

## Purpose

Define the construction, state management, serialization, and customizer UI rules for Battle Armor (BA) units. Battle Armor are squad-based powered armor suits where multiple troopers operate as a single tactical unit, sharing equipment loadouts. This spec covers chassis configuration, weight classes, manipulators, squad composition, equipment mounting, BLK format parsing, validation, and the customizer workflow.

## Non-Goals

- Combat mechanics (damage resolution, swarm attacks, anti-mech tactics) are OUT OF SCOPE
- Pilot/warrior skill progression is OUT OF SCOPE
- Campaign-level BA repair and replacement is OUT OF SCOPE

## Requirements

### Requirement: Chassis Types

The system SHALL support two Battle Armor chassis types.

#### Scenario: Biped chassis (default)

- **WHEN** creating or parsing a Battle Armor unit
- **THEN** the chassis type SHALL default to `Biped`
- **AND** biped chassis SHALL support left and right arm manipulators

#### Scenario: Quad chassis

- **WHEN** the chassis string contains `"quad"` (case-insensitive)
- **THEN** the chassis type SHALL be set to `Quad`

#### Scenario: Unknown chassis string

- **WHEN** the chassis string is unrecognized or absent
- **THEN** the system SHALL default to `Biped`

### Requirement: Weight Classes

The system SHALL support five Battle Armor weight classes with per-trooper weight thresholds in kilograms.

#### Scenario: PA(L) - Power Armor Light (code 0)

- **WHEN** weight class code is `0`
- **THEN** weight class SHALL be `PA(L)`
- **AND** per-trooper weight range SHALL be 80-400 kg
- **AND** maximum armor per trooper SHALL be 2

#### Scenario: Light (code 1)

- **WHEN** weight class code is `1`
- **THEN** weight class SHALL be `Light`
- **AND** per-trooper weight range SHALL be 401-750 kg
- **AND** maximum armor per trooper SHALL be 5

#### Scenario: Medium (code 2)

- **WHEN** weight class code is `2`
- **THEN** weight class SHALL be `Medium`
- **AND** per-trooper weight range SHALL be 751-1000 kg
- **AND** maximum armor per trooper SHALL be 8

#### Scenario: Heavy (code 3)

- **WHEN** weight class code is `3`
- **THEN** weight class SHALL be `Heavy`
- **AND** per-trooper weight range SHALL be 1001-1500 kg
- **AND** maximum armor per trooper SHALL be 10

#### Scenario: Assault (code 4)

- **WHEN** weight class code is `4`
- **THEN** weight class SHALL be `Assault`
- **AND** per-trooper weight range SHALL be 1501-2000 kg
- **AND** maximum armor per trooper SHALL be 14

#### Scenario: Default weight class

- **WHEN** weight class code is unspecified or invalid
- **THEN** the system SHALL default to `Medium`

### Requirement: Weight Per Trooper Calculation

The system SHALL calculate weight per trooper from the total squad tonnage.

#### Scenario: Standard weight calculation

- **WHEN** parsing a BLK document with `tonnage` and `trooperCount`
- **THEN** `weightPerTrooper` SHALL be `(tonnage * 1000) / trooperCount` in kilograms

#### Scenario: Total weight calculation

- **WHEN** calculating total BA unit weight
- **THEN** total weight SHALL be `(weightPerTrooper / 1000) * squadSize` in tons

### Requirement: Squad Composition

The system SHALL enforce squad size constraints for Battle Armor units.

#### Scenario: Valid squad sizes

- **WHEN** setting squad size
- **THEN** the system SHALL clamp the value to the range 1-6
- **AND** typical Inner Sphere squads SHALL have 4 troopers
- **AND** typical Clan squads (e.g., Elementals) SHALL have 5 troopers

#### Scenario: Default squad size

- **WHEN** trooper count is unspecified or zero in a BLK document
- **THEN** the system SHALL default to 4 troopers

#### Scenario: Unusual squad size warning

- **WHEN** squad size is outside the range 1-6
- **THEN** parsing SHALL produce a warning
- **AND** validation SHALL produce an error for sizes outside 1-6

### Requirement: Motion Types

The system SHALL support multiple motion types for Battle Armor.

#### Scenario: Supported motion types

- **WHEN** configuring BA movement
- **THEN** the system SHALL support: `Foot`, `Jump`, `VTOL`, `UMU`, `Mechanized`

#### Scenario: Motion type parsing

- **WHEN** parsing motion type from BLK format
- **THEN** `"jump"` SHALL map to `Jump`
- **AND** `"leg"` or `"foot"` SHALL map to `Foot`
- **AND** `"vtol"` SHALL map to `VTOL`
- **AND** `"umu"` SHALL map to `UMU`
- **AND** `"mechanized"` SHALL map to `Mechanized`

#### Scenario: Default motion type

- **WHEN** motion type is unspecified or unrecognized
- **THEN** the system SHALL default to `Jump`

### Requirement: Movement Points

The system SHALL track ground, jump, and underwater movement.

#### Scenario: Ground MP

- **WHEN** parsing ground MP from BLK `cruiseMP`
- **THEN** ground MP SHALL default to 1 if unspecified
- **AND** ground MP SHALL be clamped to minimum 0

#### Scenario: Jump MP

- **WHEN** parsing jump MP from BLK `jumpingMP`
- **THEN** jump MP SHALL default to 0 if unspecified
- **AND** jump MP SHALL be clamped to minimum 0

#### Scenario: UMU MP

- **WHEN** parsing UMU MP from raw tag `umump`
- **THEN** UMU MP SHALL default to 0 if absent
- **AND** UMU MP SHALL be clamped to minimum 0

#### Scenario: Mechanical jump boosters

- **WHEN** raw tag `mechanicaljumpboosters` is `"true"`
- **THEN** `hasMechanicalJumpBoosters` SHALL be set to `true`
- **AND** these replace standard jump jets

### Requirement: Manipulator Types

The system SHALL support 11 manipulator types for left and right arms.

#### Scenario: Available manipulator types

- **WHEN** configuring manipulators
- **THEN** the system SHALL support:
  - `None` (default)
  - `Armored Glove`
  - `Basic`
  - `Basic/Mine Clearance`
  - `Battle`
  - `Battle Vibro`
  - `Heavy Battle`
  - `Heavy Battle Vibro`
  - `Cargo Lifter`
  - `Industrial Drill`
  - `Salvage Arm`

#### Scenario: Manipulator parsing from BLK

- **WHEN** parsing manipulators from a BLK
- **THEN** each arm's manipulator SHALL be its first F_BA_MANIPULATOR mount tagged `:LA` or `:RA` (pinned `BattleArmor.java:1820-1828`), named by its MegaMek internal name, or null when the arm has none
- **AND** a raw-BLK import SHALL write those internal names into the unit definition, as the catalog does
- **AND** the editor type SHALL be read from the internal name after splitting its CamelCase words and dropping `Claw` and `Manipulator`, matching substrings (case-insensitive) in priority order:
  1. `"armored glove"` -> `Armored Glove`
  2. `"heavy battle vibro"` -> `Heavy Battle Vibro`
  3. `"heavy battle"` -> `Heavy Battle`
  4. `"battle vibro"` -> `Battle Vibro`
  5. `"battle"` -> `Battle`
  6. `"basic mine"` -> `Basic/Mine Clearance`
  7. `"basic"` -> `Basic`
  8. `"cargo"` -> `Cargo Lifter`
  9. `"drill"` -> `Industrial Drill`
  10. `"salvage"` -> `Salvage Arm`
- **AND** the editor mapper SHALL refuse a non-null manipulator string it cannot read rather than open it as `None`
- **AND** a stored manipulator of exactly `"None"` (written by raw-BLK imports before manipulators were read from arm mounts) SHALL be refused with a message telling the user to re-import the BLK file

#### Scenario: Default manipulators

- **WHEN** neither arm carries a manipulator mount
- **THEN** both left and right SHALL be `None`

### Requirement: Equipment Mounting

The system SHALL manage equipment mounted on Battle Armor with location tracking.

#### Scenario: Equipment locations

- **WHEN** mounting equipment
- **THEN** the system SHALL support five locations:
  - `Squad` - shared across entire squad (default)
  - `Body` - individual trooper body
  - `Left Arm` - left arm/manipulator
  - `Right Arm` - right arm/manipulator
  - `Turret` - turret mount (if equipped)

#### Scenario: Mounted equipment properties

- **WHEN** equipment is mounted
- **THEN** each mount SHALL track:
  - `id` - unique mount instance ID
  - `equipmentId` - reference to equipment definition
  - `name` - display name
  - `location` - one of the five BA locations
  - `isAPMount` - whether this occupies the anti-personnel mount
  - `isTurretMounted` - whether this is turret-mounted
  - `isModular` - whether this can be field-swapped

#### Scenario: Default equipment location

- **WHEN** adding equipment without specifying a location
- **THEN** the system SHALL default to `Squad`

#### Scenario: Equipment ID uniqueness

- **WHEN** multiple equipment items are mounted
- **THEN** each mount SHALL have a unique `id`

### Requirement: Mount Options

The system SHALL support three special weapon mount types.

#### Scenario: Anti-personnel mount

- **WHEN** raw tag `apmount` is `"true"`
- **THEN** `hasAPMount` SHALL be `true`
- **AND** equipment parsed from `"AP Equipment"` location keys SHALL have `isAPMount: true`

#### Scenario: Modular mount

- **WHEN** raw tag `modularmount` is `"true"`
- **THEN** `hasModularMount` SHALL be `true`

#### Scenario: Turret mount

- **WHEN** raw tag `turretmount` is `"true"` or `"1"`
- **THEN** `hasTurretMount` SHALL be `true`
- **AND** equipment parsed from `"Turret Equipment"` location keys SHALL have `isTurretMounted: true` and location `Turret`

### Requirement: Special Systems

The system SHALL track BA special defensive systems.

#### Scenario: Stealth system

- **WHEN** raw tag `stealth` is `"true"`
- **THEN** `hasStealthSystem` SHALL be `true`
- **AND** `stealthType` MAY specify the variant

#### Scenario: Mimetic armor

- **WHEN** raw tag `mimetic` is `"true"`
- **THEN** `hasMimeticArmor` SHALL be `true`

#### Scenario: Fire-resistant armor

- **WHEN** raw tag `fireresistant` is `"true"`
- **THEN** `hasFireResistantArmor` SHALL be `true`

#### Scenario: Default special systems

- **WHEN** raw tags are absent
- **THEN** all special system flags SHALL default to `false`

### Requirement: Tech Base

The system SHALL determine tech base from the BLK type string.

#### Scenario: Clan tech base

- **WHEN** the type string contains `"clan"` (case-insensitive) and does NOT contain `"mixed"`
- **THEN** tech base SHALL be `Clan`

#### Scenario: Inner Sphere tech base

- **WHEN** the type string does not match Clan criteria
- **THEN** tech base SHALL be `Inner Sphere`

#### Scenario: Mixed tech handling

- **WHEN** the type string contains `"mixed"`
- **THEN** tech base SHALL default to `Inner Sphere`

### Requirement: Armor Per Trooper

The system SHALL enforce maximum armor per trooper based on weight class.

#### Scenario: Armor maximums by weight class

- **WHEN** validating armor per trooper
- **THEN** the system SHALL enforce:
  - PA(L): max 2
  - Light: max 5
  - Medium: max 8
  - Heavy: max 10
  - Assault: max 14
- **AND** exceeding the maximum SHALL produce a validation error

### Requirement: Assault BA Restrictions

Assault-class Battle Armor SHALL have specific capability restrictions.

#### Scenario: Swarm attack restriction

- **WHEN** a BA unit has weight class `Assault`
- **THEN** `canSwarm` SHALL be `false`
- **AND** validation SHALL error if `canSwarm` is `true`

#### Scenario: OmniMech mount restriction

- **WHEN** a BA unit has weight class `Assault`
- **THEN** `canMountOmni` SHALL be `false`
- **AND** validation SHALL error if `canMountOmni` is `true`

#### Scenario: Non-assault capabilities

- **WHEN** a BA unit is NOT weight class `Assault`
- **THEN** `canSwarm` SHALL be `true`
- **AND** `canMountOmni` SHALL be `true`

#### Scenario: Universal capabilities

- **WHEN** any BA unit is parsed
- **THEN** `canLegAttack` SHALL be `true`
- **AND** `canAntiMech` SHALL be `true`

### Requirement: BLK Format Parsing

The system SHALL parse Battle Armor units from BLK documents.

#### Scenario: Standard BLK parsing

- **WHEN** a BLK document has `mappedUnitType` of `BATTLE_ARMOR`
- **THEN** the handler SHALL parse all BA-specific fields
- **AND** return `success: true` with a fully populated `IBattleArmor`

#### Scenario: Minimal BLK document

- **WHEN** parsing a BLK document with only required fields
- **THEN** optional fields SHALL use defaults:
  - squadSize: 4
  - chassisType: Biped
  - motionType: Jump
  - groundMP: 1
  - jumpMP: 0
  - manipulators: None/None
  - all special systems: false

#### Scenario: Equipment location normalization

- **WHEN** parsing equipment from `equipmentByLocation`
- **THEN** `"Squad Equipment"` SHALL normalize to `Squad`
- **AND** `"Body Equipment"` SHALL normalize to `Body`
- **AND** `"Left Arm Equipment"` SHALL normalize to `Left Arm`
- **AND** `"Right Arm Equipment"` SHALL normalize to `Right Arm`
- **AND** `"Turret Equipment"` SHALL normalize to `Turret`
- **AND** unknown locations SHALL default to `Squad`

### Requirement: BLK Format Serialization

The system SHALL serialize Battle Armor units to a standard format.

#### Scenario: Serialization output

- **WHEN** serializing a Battle Armor unit
- **THEN** the output SHALL include `unitType`, `tonnage`, `chassis`, `configuration` (chassis type), and `rulesLevel`

#### Scenario: Deserialization status

- **WHEN** attempting to deserialize a Battle Armor unit
- **THEN** the system SHALL return a failure result indicating "not yet implemented"

### Requirement: Scope — BV Calculation Included

BA construction SHALL include full BV 2.0 calculation (previously scoped as simplified only).

#### Scenario: Full BA BV supported

- **GIVEN** any legally constructed BA squad
- **WHEN** `calculateBattleValue` runs
- **THEN** the full BV 2.0 BA formula SHALL be applied (per-trooper defensive + offensive, squad scaled, pilot adjusted)
- **AND** the legacy simplified formula SHALL no longer be used

### Requirement: BA BV Breakdown on Unit State

Every BA squad SHALL carry an `IBABreakdown` populated by the calculator.

#### Scenario: Breakdown shape

- **GIVEN** a BA squad after construction completes
- **WHEN** BV is computed
- **THEN** `unit.bvBreakdown` SHALL contain `perTrooper.defensive`, `perTrooper.offensive`, `squadTotal`, `pilotMultiplier`, `final`

#### Scenario: Breakdown recomputed on edit

- **GIVEN** an existing squad with BV 500
- **WHEN** the user adds an SRM-2 to each trooper
- **THEN** `unit.bvBreakdown.perTrooper.offensive` SHALL increase
- **AND** `unit.bvBreakdown.final` SHALL update live

### Requirement: BA BV Parity Harness

The validation tooling SHALL produce a BA BV parity report.

#### Scenario: Validator output

- **WHEN** the BA BV validator runs
- **THEN** it SHALL emit `validation-output/battle-armor-bv-validation-report.json`
- **AND** the report SHALL list each squad with `computedBV`, `mulBV`, `delta`, `deltaPct`

### Requirement: BA Squad Combat State

Each BA squad SHALL carry per-trooper and squad-wide combat state.

#### Scenario: Combat state initialization

- **GIVEN** a 4-trooper BA squad entering combat
- **WHEN** combat state is initialized
- **THEN** `unit.combatState.state.troopers` SHALL be a 4-element array
- **AND** each element SHALL have `alive=true`, `armorRemaining=armorPoints`, `equipmentDestroyed=[]`
- **AND** `unit.combatState.state.swarmingUnitId` SHALL be undefined
- **AND** `unit.combatState.state.mimeticActiveThisTurn` SHALL reflect whether the squad moved

#### Scenario: Swarm state on attach

- **GIVEN** a BA squad that successfully swarms a mech
- **WHEN** `SwarmAttached` fires
- **THEN** `unit.combatState.state.swarmingUnitId` SHALL be set to the target mech's id

#### Scenario: Dead trooper retained in state

- **GIVEN** a 4-trooper squad where trooper index 2 has died
- **WHEN** combat state is read
- **THEN** `troopers[2].alive` SHALL be `false`
- **AND** squad fire SHALL skip trooper 2 when counting attack dice

## Reference Data

### State and Model

`BattleArmorState`: identity (`id`, `name`, `chassis`, `model`, `mulId` "-1" for custom, `year` default 3050, `rulesLevel`); classification (`techBase` IS or Clan, `unitType` BATTLE_ARMOR, `chassisType` Biped/Quad, `weightClass` PA(L)/Light/Medium/Heavy/Assault, `weightPerTrooper` in kg); squad (`squadSize` 1–6, `motionType`, `groundMP`, `jumpMP`, `hasMechanicalJumpBoosters`, `umuMP`); `leftManipulator`/`rightManipulator`; `armorType`, `armorPerTrooper`; mounts (`hasAPMount`, `hasModularMount`, `hasTurretMount`); specials (`hasStealthSystem`, optional `stealthType`, `hasMimeticArmor`, `hasFireResistantArmor`); `equipment`; `isModified`, `createdAt`, `lastModifiedAt`. The parsed `IBattleArmor` extends `ISquadUnit` with the same fields (`baWeightClass` for the class) plus derived `canSwarm`, `canLegAttack`, `canMountOmni`, `canAntiMech`.

- Mounted equipment: `id`, `equipmentId`, `name`, `location` (Squad, Body, Left Arm, Right Arm, Turret), `isAPMount`, `isTurretMounted`, `isModular`.
- `ManipulatorType`: None, Armored Glove, Basic, Basic/Mine Clearance, Battle, Battle Vibro, Heavy Battle, Heavy Battle Vibro, Cargo Lifter, Industrial Drill, Salvage Arm.

### Validation Rules

| Rule                               | Applies to          | Severity       | Condition                                                                                                       |
| ---------------------------------- | ------------------- | -------------- | --------------------------------------------------------------------------------------------------------------- |
| VAL-PERS-001 Squad Size Valid      | Infantry, BA        | ERROR          | `squadSize` is a positive integer; the BA handler also enforces 1–6                                             |
| VAL-PERS-002 BA Weight Range       | BA                  | CRITICAL_ERROR | Trooper weight 0.4–2.0 t; uses `weight` when `trooperWeight` is undefined                                       |
| Weight vs Weight Class             | BA                  | WARNING        | `weightPerTrooper` within the class: PA(L) 80–400 kg, Light 401–750, Medium 751–1000, Heavy 1001–1500, Assault 1501–2000 |
| Armor Per Trooper Maximum          | BA                  | ERROR          | `armorPerTrooper` ≤ the weight class maximum                                                                    |
| Assault Capability Constraints     | Assault BA          | ERROR          | `canSwarm` and `canMountOmni` are false                                                                         |

### Store

- `createBattleArmorStore(initialState)` / `createNewBattleArmorStore(options)`: Zustand persist store, key `megamek-battlearmor-{id}`, `skipHydration: true`, `partialize` persists all state fields and no actions.
- Registry: `getBattleArmorStore`, `hydrateOrCreateBattleArmor(id, fallback)`, `createAndRegisterBattleArmor`, `duplicateBattleArmor(sourceId, newName?)` (deep copy, new ID), `deleteBattleArmor` (also clears localStorage), `clearAllBattleArmorStores(clearStorage?)`. Invalid UUIDs are replaced with generated ones and a warning is logged.
- Every action sets `isModified: true` and `lastModifiedAt: Date.now()`. `setChassis`/`setModel` update `name`; `setWeightPerTrooper`, `setGroundMP`, `setJumpMP`, `setUmuMP` and `setArmorPerTrooper` clamp to ≥ 0; `setSquadSize` clamps to 1–6; disabling `setStealthSystem` clears `stealthType`; `addEquipment` returns the instance ID. Other actions set tech base, chassis type, weight class, motion type, jump boosters, manipulators, armor type, mounts, mimetic and fire-resistant armor, per-equipment location/AP/turret/modular flags, clear all equipment, and markModified.
- `BattleArmorStoreContext`, `useBattleArmorStore(selector)` (throws outside a provider), `useBattleArmorStoreApi()`.

### Customizer

`BATTLE_ARMOR_TABS` lists, in order: Overview (`BattleArmorOverviewTab` via `OverviewTabForType`); Chassis (`BattleArmorChassisTab`, an alias of `BattleArmorStructureTab`); Squad (`BattleArmorSquadTab`); Manipulators, Modular Weapons, AP Weapons and Jump/UMU (placeholders deferring per-arm manipulators, modular weapon weight/crit tracking, one AP weapon slot with weight/crit accounting, and Jump/UMU MP/weight accounting); Preview (`BattleArmorPreviewTab` via `PreviewTabForType`); Fluff (shared `FluffTab`).

- Chassis tab: chassis name, model, tech base (IS/Clan); chassis type (Biped/Quad), weight class (all 5), weight/trooper kg (400–2000, step 50); motion type (Foot/Jump/VTOL/UMU), ground MP 0–5, jump MP 0–5; left and right manipulators (all 11).
- Squad tab: squad size 1–6, armor/trooper 0–14 with total squad armor; AP, Modular and Turret mount checkboxes; `EquipmentBrowser`; mounted list with a 5-location selector, remove buttons and "Clear All".
- On large screens a diagram sidebar shows the chassis type, a 3-column trooper grid with armor per trooper, squad size and total armor (squadSize × armorPerTrooper).
- `BattleArmorCustomizer` takes `store: StoreApi<BattleArmorStore>`, `initialTab` and `onTabChange`. Read-only mode disables inputs and hides remove/clear buttons.

### Handler

`BattleArmorUnitHandler` extends `AbstractUnitTypeHandler<IBattleArmor>`: `displayName` "Battle Armor", all five locations, `canHandle` when `mappedUnitType === BATTLE_ARMOR`; parsing runs `parseCommonFields` → `parseTypeSpecificFields` → `combineFields`. Raw boolean tags accept `"true"` or `"1"`; arrays use the first element.

### Known Limitations

- The BLK parser's `||` treats PA(L) weight class code `0` as falsy and defaults to Medium (`??` would be correct).
- Standard-format deserialization returns failure; unit C-Bill cost is not computed until the MegaMek cost calculators are ported.

# protomech-unit-system Specification

## Purpose

Define the construction, state management, serialization, and customizer UI rules for ProtoMech units. ProtoMechs are Clan-exclusive proto-scale combat walkers that operate in points (typically 5 units). This spec covers weight classes, structure/armor by location, equipment mounting, main gun system, special systems (glider, quad, myomer booster), BLK format parsing, point composition mechanics, validation, and the customizer workflow.

## Non-Goals

- Detailed combat tables and crit/hit-location rules live in `combat-resolution`; this spec only defines the per-unit combat state shape and heat baseline the combat pipeline reads
- Pilot/warrior skill progression is OUT OF SCOPE
- Campaign-level ProtoMech repair and replacement is OUT OF SCOPE
- Inner Sphere ProtoMech variants are OUT OF SCOPE (ProtoMechs are Clan-only)

## Requirements

### Requirement: Clan-Only Tech Base

The system SHALL enforce ProtoMechs as Clan-exclusive technology.

#### Scenario: Default tech base

- **WHEN** creating or parsing a ProtoMech unit
- **THEN** tech base SHALL always be set to `Clan`
- **AND** rules level SHALL default to `Advanced`

#### Scenario: Non-Clan tech base warning

- **WHEN** a ProtoMech unit has a tech base other than `Clan`
- **THEN** validation SHALL produce a warning: "ProtoMechs are Clan-only technology"

### Requirement: Weight Classes

The system SHALL support three ProtoMech weight classes based on individual unit tonnage (2-9 tons).

#### Scenario: Light ProtoMech (2-4 tons)

- **WHEN** individual ProtoMech tonnage is 2, 3, or 4 tons
- **THEN** weight class SHALL be `Light`

#### Scenario: Medium ProtoMech (5-6 tons)

- **WHEN** individual ProtoMech tonnage is 5 or 6 tons
- **THEN** weight class SHALL be `Medium`

#### Scenario: Heavy ProtoMech (7-9 tons)

- **WHEN** individual ProtoMech tonnage is 7, 8, or 9 tons
- **THEN** weight class SHALL be `Heavy`

#### Scenario: Tonnage clamping

- **WHEN** setting ProtoMech tonnage via the store
- **THEN** the system SHALL clamp the value to the range 2-9 tons
- **AND** recalculate cruise MP as `max(1, 10 - tonnage)`
- **AND** recalculate flank MP as `ceil(cruiseMP * 1.5)`
- **AND** recalculate engine rating as `tonnage * cruiseMP`

#### Scenario: Invalid weight validation

- **WHEN** a ProtoMech weighs less than 2 tons
- **THEN** validation SHALL produce an error: "ProtoMech must be at least 2 tons"
- **WHEN** a ProtoMech weighs more than 9 tons
- **THEN** validation SHALL produce an error: "ProtoMech cannot exceed 9 tons"

### Requirement: Tonnage Options

The customizer UI SHALL present ProtoMech tonnage as a discrete selector.

#### Scenario: Available tonnage values

- **WHEN** configuring ProtoMech tonnage in the customizer
- **THEN** the system SHALL offer: 2, 3, 4, 5, 6, 7, 8, 9 tons

### Requirement: Chassis Variants

The system SHALL support biped, quad, and glider ProtoMech configurations.

#### Scenario: Biped (default)

- **WHEN** creating a ProtoMech without specifying chassis variant
- **THEN** `isQuad` SHALL be `false`
- **AND** `isGlider` SHALL be `false`

#### Scenario: Quad ProtoMech

- **WHEN** the raw tag `quad` is `"true"` or `"1"` in a BLK document
- **THEN** `isQuad` SHALL be set to `true`
- **AND** a quad ProtoMech MAY mount a Main Gun, which SHALL hold one slot-taking mount, or two when the quad is also ultraheavy, as the ProtoMech Main Gun And Arm Placement requirement defines (MegaMek `TestProtoMek.java:594,620-621` at `48fcb2f64`)

#### Scenario: Glider ProtoMech

- **WHEN** the raw tag `glider` is `"true"` or `"1"` in a BLK document
- **THEN** `isGlider` SHALL be set to `true`
- **AND** glider ProtoMechs SHALL require at least 2 jump MP
- **AND** validation SHALL produce an error if jump MP is less than 2: "Glider ProtoMechs require at least 2 jump MP"

### Requirement: ProtoMech Locations

The system SHALL define six equipment/armor locations for ProtoMechs.

#### Scenario: Standard locations

- **WHEN** configuring a ProtoMech
- **THEN** the system SHALL support:
  - `Head` - cockpit area
  - `Torso` - main body (default equipment location)
  - `Left Arm` - left appendage
  - `Right Arm` - right appendage
  - `Legs` - lower body
  - `Main Gun` - dedicated heavy weapon mount

#### Scenario: Main Gun location visibility

- **WHEN** the ProtoMech does NOT have a main gun
- **THEN** the `Main Gun` location SHALL be hidden from armor allocation UI
- **AND** main gun armor SHALL be 0

### Requirement: Internal Structure

The system SHALL calculate internal structure points per location based on tonnage.

#### Scenario: Structure calculation from handler

- **WHEN** parsing a ProtoMech from BLK format
- **THEN** internal structure SHALL be calculated as:
  - Head: 1 (fixed)
  - Torso: `ceil(tonnage / 2)`
  - Left Arm: `ceil(tonnage / 4)`
  - Right Arm: `ceil(tonnage / 4)`
  - Legs: `ceil(tonnage / 3)`
  - Main Gun: 1 (fixed)

#### Scenario: Structure calculation from store default

- **WHEN** creating a new ProtoMech via the store factory
- **THEN** internal structure SHALL be calculated as:
  - Head: `max(1, floor(base * 0.5))` where `base = ceil(tonnage / 2)`
  - Torso: `base + 2`
  - Left Arm: `max(1, floor(base * 0.75))`
  - Right Arm: `max(1, floor(base * 0.75))`
  - Legs: `base + 1`
  - Main Gun: 1

### Requirement: Armor Allocation

The system SHALL track armor points per location independently.

#### Scenario: Empty armor allocation

- **WHEN** creating a new ProtoMech
- **THEN** all armor locations SHALL start at 0

#### Scenario: Setting location armor

- **WHEN** setting armor for a specific location
- **THEN** the value SHALL be clamped to minimum 0
- **AND** the store SHALL mark the unit as modified

#### Scenario: Auto-allocate armor

- **WHEN** invoking auto armor allocation
- **THEN** total available armor SHALL be `tonnage * 6`
- **AND** distribution SHALL be:
  - Head: `floor(maxArmor * 0.10)`
  - Torso: `floor(maxArmor * 0.35)`
  - Left Arm: `floor(maxArmor * 0.10)`
  - Right Arm: `floor(maxArmor * 0.10)`
  - Legs: `floor(maxArmor * 0.25)`
  - Main Gun: 2 if `hasMainGun`, otherwise 0

#### Scenario: Clear all armor

- **WHEN** clearing all armor
- **THEN** all six locations SHALL be set to 0

#### Scenario: BLK armor parsing order

- **WHEN** parsing armor from a BLK document's `armor` array
- **THEN** the array SHALL be mapped to locations in order: Head, Torso, Left Arm, Right Arm, Legs, Main Gun

### Requirement: Movement

The system SHALL track cruise, flank, and jump movement points.

#### Scenario: Cruise MP

- **WHEN** setting cruise MP
- **THEN** the value SHALL be clamped to minimum 1
- **AND** flank MP SHALL be recalculated as `ceil(cruiseMP * 1.5)`
- **AND** engine rating SHALL be recalculated as `tonnage * cruiseMP`

#### Scenario: Flank MP (derived)

- **WHEN** displaying flank MP
- **THEN** flank MP SHALL be `ceil(cruiseMP * 1.5)`
- **AND** flank MP SHALL be read-only in the UI

#### Scenario: Jump MP

- **WHEN** setting jump MP
- **THEN** the value SHALL be clamped to minimum 0
- **AND** the UI SHALL enforce maximum of `cruiseMP`

#### Scenario: Default cruise MP from tonnage

- **WHEN** creating a new ProtoMech with a given tonnage
- **THEN** default cruise MP SHALL be `max(1, 10 - tonnage)`

#### Scenario: Movement validation

- **WHEN** validating movement
- **THEN** cruise MP MUST be at least 1
- **AND** validation SHALL produce an error if cruise MP is less than 1: "ProtoMech must have at least 1 cruise MP"

#### Scenario: Motion type derivation

- **WHEN** parsing from BLK format
- **THEN** motion type SHALL be `Jump` if `jumpMP > 0`, otherwise `Foot`

### Requirement: Engine Rating

The system SHALL calculate engine rating from tonnage and cruise MP.

#### Scenario: Engine rating formula

- **WHEN** calculating engine rating
- **THEN** engine rating SHALL be `tonnage * cruiseMP`

#### Scenario: Setting engine rating directly

- **WHEN** engine rating is set directly (e.g., from BLK parsing)
- **THEN** cruise MP SHALL be recalculated as `floor(engineRating / tonnage)`
- **AND** flank MP SHALL be recalculated as `ceil(cruiseMP * 1.5)`

### Requirement: Main Gun System

The system SHALL support an optional dedicated main gun mount.

#### Scenario: Enabling main gun

- **WHEN** `hasMainGun` is set to `true`
- **THEN** the `Main Gun` location SHALL be available for equipment and armor
- **AND** main gun presence SHALL be detected from equipment location during BLK parsing

#### Scenario: Quad main gun limit

- **WHEN** a quad ProtoMech has main gun equipment
- **THEN** validation SHALL NOT report an error for the Main Gun's presence
- **AND** the Main Gun SHALL hold one slot-taking mount, or two when the quad is also ultraheavy (above 9 tons), as the ProtoMech Main Gun And Arm Placement requirement defines (MegaMek `TestProtoMek.java:594,620-621` at `48fcb2f64`)

#### Scenario: Main gun detection during parsing

- **WHEN** parsing a BLK document
- **THEN** `hasMainGun` SHALL be `true` if any equipment has location `Main Gun`

### Requirement: Special Systems

The system SHALL support three optional ProtoMech special systems.

#### Scenario: Myomer Booster

- **WHEN** raw tag `myomerbooster` is `"true"` or `"1"`
- **THEN** `hasMyomerBooster` SHALL be `true`

#### Scenario: Magnetic Clamps

- **WHEN** raw tag `magneticclamps` is `"true"` or `"1"`
- **THEN** `hasMagneticClamps` SHALL be `true`

#### Scenario: Extended Torso Twist

- **WHEN** raw tag `extendedtorsotwist` is `"true"` or `"1"`
- **THEN** `hasExtendedTorsoTwist` SHALL be `true`

#### Scenario: Default special systems

- **WHEN** raw tags are absent
- **THEN** all special system flags SHALL default to `false`

### Requirement: Equipment Mounting

The system SHALL manage equipment mounted on ProtoMechs with location tracking.

#### Scenario: Mounted equipment properties

- **WHEN** equipment is mounted
- **THEN** each mount SHALL track:
  - `id` - unique mount instance ID
  - `equipmentId` - reference to equipment definition
  - `name` - display name
  - `location` - one of the six ProtoMech locations
  - `linkedAmmoId` - optional linked ammunition mount ID

#### Scenario: Default equipment location

- **WHEN** adding equipment without specifying a location
- **THEN** the system SHALL default to `Torso`

#### Scenario: Equipment ID uniqueness

- **WHEN** multiple equipment items are mounted
- **THEN** each mount SHALL have a unique `id`

#### Scenario: Ammo linking

- **WHEN** linking ammunition to a weapon
- **THEN** the weapon mount's `linkedAmmoId` SHALL be set to the ammo mount's `id`
- **AND** unlinking SHALL set `linkedAmmoId` to `undefined`

#### Scenario: Equipment location normalization from BLK

- **WHEN** parsing equipment from `equipmentByLocation`
- **THEN** `"head"` or `"head equipment"` SHALL normalize to `Head`
- **AND** `"torso"` or `"torso equipment"` SHALL normalize to `Torso`
- **AND** `"main gun"` or `"main gun equipment"` SHALL normalize to `Main Gun`
- **AND** `"left arm"` or `"left arm equipment"` SHALL normalize to `Left Arm`
- **AND** `"right arm"` or `"right arm equipment"` SHALL normalize to `Right Arm`
- **AND** `"legs"` or `"legs equipment"` SHALL normalize to `Legs`
- **AND** unknown locations SHALL default to `Torso`

### Requirement: Point Composition

The system SHALL model ProtoMechs operating in points (tactical groups).

#### Scenario: Default point size

- **WHEN** creating a new ProtoMech
- **THEN** point size SHALL default to 5

#### Scenario: Point size range

- **WHEN** setting point size via the store
- **THEN** the value SHALL be clamped to the range 1-5

#### Scenario: Unusual point size warning

- **WHEN** point size is outside the range 1-6 during validation
- **THEN** validation SHALL produce a warning: "Unusual point size (standard is 5)"

#### Scenario: Total weight calculation

- **WHEN** calculating total unit weight
- **THEN** total weight SHALL be `weightPerUnit * pointSize`

#### Scenario: BV scaling by point

- **WHEN** calculating Battle Value
- **THEN** per-unit BV SHALL be multiplied by `pointSize`

### Requirement: BLK Format Parsing

The system SHALL parse ProtoMech units from BLK documents.

#### Scenario: Standard BLK parsing

- **WHEN** a BLK document has `mappedUnitType` of `PROTOMECH`
- **THEN** the handler SHALL parse all ProtoMech-specific fields
- **AND** return `success: true` with a fully populated `IProtoMech`

#### Scenario: Minimal BLK document defaults

- **WHEN** parsing a BLK document with only required fields
- **THEN** optional fields SHALL use defaults:
  - pointSize: 5 (from `trooperCount`, default 5)
  - cruiseMP: 4 (if unspecified)
  - jumpMP: 0 (if unspecified)
  - all special systems: `false`
  - motion type: `Foot` (if jumpMP is 0)

#### Scenario: Point size from trooperCount

- **WHEN** a BLK document has a `trooperCount` field
- **THEN** `pointSize` SHALL be set to `trooperCount`
- **AND** `squadSize` SHALL equal `pointSize`

### Requirement: BLK Format Serialization

The system SHALL serialize ProtoMech units to a standard format.

#### Scenario: Serialization output

- **WHEN** serializing a ProtoMech unit
- **THEN** the output SHALL include `configuration` (either `"Quad"` or `"Biped"`) and `rulesLevel`

#### Scenario: Deserialization status

- **WHEN** attempting to deserialize a ProtoMech unit
- **THEN** the system SHALL return a failure result: "ProtoMech deserialization not yet implemented"

### Requirement: Scope — Full BV Calculation Included

ProtoMech construction SHALL include full BV 2.0 calculation (previously scoped as simplified only).

#### Scenario: Full proto BV supported

- **GIVEN** any legally constructed ProtoMech
- **WHEN** `calculateBattleValue` runs
- **THEN** the full BV 2.0 proto formula SHALL be applied (defensive + offensive, chassis multiplier, pilot adjustment)
- **AND** the legacy simplified formula SHALL no longer be used

### Requirement: ProtoMech BV Breakdown on Unit State

Every ProtoMech SHALL carry an `IProtoMechBVBreakdown` populated by the calculator.

#### Scenario: Breakdown shape

- **GIVEN** a ProtoMech after construction completes
- **WHEN** BV is computed
- **THEN** `unit.bvBreakdown` SHALL contain `defensive`, `offensive`, `chassisMultiplier`, `pilotMultiplier`, `final`

### Requirement: Proto Point BV Aggregation

The system SHALL support aggregating up to 5 proto BVs into a point BV for force-level reporting.

#### Scenario: Point aggregation

- **GIVEN** a point of 5 protos with BVs 250, 300, 275, 290, 310
- **WHEN** point BV is computed
- **THEN** point BV SHALL equal the sum = 1425
- **AND** the aggregate SHALL be displayed in force-level tools (not used during combat dispatch)

### Requirement: ProtoMech Combat State

Each ProtoMech in a battle SHALL carry a `proto` combat-state envelope seeded from `protoMechInit` (`src/utils/gameplay/gameState/combatStateInitialization.ts:120–146`). Its armor and structure maps SHALL use the MegaMek locations (`ProtoMek.java:102-108,787-789` at MegaMek `48fcb2f64`): Head, Torso and Legs always, Left Arm and Right Arm except on a quad, and Main Gun only when `hasMainGun`. A quad SHALL have one `Legs` location. The envelope is only a seed. Weapon hits SHALL update the reduced unit state, which is authoritative (`src/utils/gameplay/protomech/state.ts:34-49`). Hit, damage and critical rules belong to `combat-resolution`.

Before a ProtoMech can be fired on, `isSupportedProtoMechDamageState` (`src/utils/gameplay/protomech/structure.ts:64-87`) SHALL hold. It requires:

- a non-negative integer armor value at every location the hit table can reach;
- a positive integer structure value at each of those locations, or 0 only on a destroyed location;
- no key for any other location.

**Current limits.** Initialization requires both maps but copies their entries without checking location completeness (`src/utils/gameplay/protomech/state.ts:147–168`). The replay fixture `src/lib/events/replay/__fixtures__/CombatLifecycleBaselineSchemaPack.fixture.ts:155-160` has a main gun with no Main Gun structure and no arm or leg values, so attacks on it are refused.

#### Scenario: Biped combat state initialization

- **GIVEN** a biped ProtoMech with a main gun entering combat
- **WHEN** combat state is initialized
- **THEN** the armor and structure maps SHALL hold Head, Torso, Left Arm, Right Arm, Legs and Main Gun
- **AND** `destroyedLocations` SHALL be empty
- **AND** the seed fields `pilotWounded` and `destroyed` SHALL be `false`

#### Scenario: Quad combat state

- **GIVEN** a quad ProtoMech
- **WHEN** its damage state is checked
- **THEN** it SHALL be supported with a single `Legs` location and no arm entries
- **AND** a state keyed with `Front Legs` or `Rear Legs` SHALL NOT be supported

#### Scenario: Main gun without structure

- **GIVEN** `hasMainGun` is true and Main Gun structure is missing
- **WHEN** its damage state is checked
- **THEN** it SHALL NOT be supported

### Requirement: ProtoMech Heat Rules

The system SHALL apply simplified proto heat rules separate from the mech heat table.

#### Scenario: Proto shutdown threshold

- **GIVEN** a proto whose heat reaches 4
- **WHEN** heat effects are computed
- **THEN** a shutdown check SHALL be triggered (lower threshold than mechs)

#### Scenario: Proto heat sink baseline

- **GIVEN** any proto
- **WHEN** heat-sink count is read
- **THEN** the base SHALL be 2 (engine-integrated)
- **AND** extra heat sinks SHALL be the only configurable additions

### Requirement: Quad ProtoMech Hit-Location Remapping

On a quad ProtoMech, hit-table results that name an arm SHALL hit the single `Legs` location, and the Legs result SHALL stay `Legs` (`ProtoMek.java:107,685-735` at MegaMek `48fcb2f64`). MegaMek has no front or rear leg location on a ProtoMech. The owner is `mapSlotToLocation` (`src/utils/gameplay/protomech/hitLocation.ts:56-78`).

**Current limits.** The `ProtoLocation.FRONT_LEGS` and `REAR_LEGS` values and `IProtoQuadArmorByLocation` (`src/types/unit/ProtoMechInterfaces.ts:76-106`) are types with no MegaMek location. A combat state that uses them is refused before firing.

#### Scenario: Quad ProtoMech arm slots resolve to Legs

- **WHEN** `mapSlotToLocation('right_arm', ProtoChassis.QUAD, hasMainGun)` or `mapSlotToLocation('left_arm', ProtoChassis.QUAD, hasMainGun)` is called
- **THEN** the resolver SHALL return `ProtoLocation.LEGS`

#### Scenario: Quad ProtoMech legs slot stays Legs

- **WHEN** `mapSlotToLocation('legs', ProtoChassis.QUAD, hasMainGun)` is called
- **THEN** the resolver SHALL return `ProtoLocation.LEGS`

#### Scenario: Biped ProtoMech location resolution preserves left/right distinction

- **WHEN** `mapSlotToLocation('right_arm', ProtoChassis.BIPED, hasMainGun)` is called
- **THEN** the resolver SHALL return `ProtoLocation.RIGHT_ARM`
- **AND** the symmetric `'left_arm'` call SHALL return `ProtoLocation.LEFT_ARM`
- **AND** the `'legs'` slot SHALL return `ProtoLocation.LEGS`

## Reference Data

### State and Model

`ProtoMechState`: identity (`id`, `name`, `chassis`, `model`, `mulId` "-1" for custom, `year` default 3060, `rulesLevel`); classification (`techBase` always Clan, `unitType` PROTOMECH, `tonnage` 2–9, `pointSize` 1–5, `isQuad`, `isGlider`); movement (`engineRating` = tonnage × cruiseMP, `cruiseMP` ≥ 1, `flankMP` = ceil(cruiseMP × 1.5) derived, `jumpMP` ≥ 0); `structureByLocation` and `armorByLocation` keyed by Head, Torso, Left Arm, Right Arm, Legs, Main Gun; `armorType` (0 = Standard ProtoMech armor); `hasMainGun`; `hasMyomerBooster`, `hasMagneticClamps`, `hasExtendedTorsoTwist`; `equipment` (`id`, `equipmentId`, `name`, `location`, optional `linkedAmmoId`); `isModified`, `createdAt`, `lastModifiedAt`. The parsed `IProtoMech` extends `ISquadUnit` with `weightPerUnit` (2–9) and `pointSize` (typically 5).

### Validation Rules

| Rule                     | Applies to     | Severity | Condition                                                                                                                   | Message                                                  |
| ------------------------ | -------------- | -------- | --------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| ProtoMech Weight Range   | ProtoMech      | ERROR    | `weightPerUnit` 2–9 inclusive                                                                                               | `ProtoMech must be at least 2 tons` / `ProtoMech cannot exceed 9 tons` |
| Minimum Cruise MP        | ProtoMech      | ERROR    | `cruiseMP` ≥ 1                                                                                                              | `ProtoMech must have at least 1 cruise MP`               |
| Quad Main Gun Limit      | Quad ProtoMech | ERROR    | A quad MAY set `hasMainGun`; its Main Gun holds at most one slot-taking mount, or two when ultraheavy (above 9 t)           | the `VAL-PROTO-MAIN-GUN` finding (`TestProtoMek.java:594,620-621` at `48fcb2f64`) |
| Glider Jump MP           | Glider         | ERROR    | `isGlider` requires `jumpMP` ≥ 2                                                                                            | `Glider ProtoMechs require at least 2 jump MP`           |
| Clan-Only Tech Base      | ProtoMech      | WARNING  | `techBase` SHOULD be Clan                                                                                                   | `ProtoMechs are Clan-only technology`                    |
| Point Size Range         | ProtoMech      | WARNING  | `pointSize` SHOULD be 1–6                                                                                                   | `Unusual point size (standard is 5)`                     |

VAL-PERS-001 (squad size) applies to Infantry and Battle Armor only; ProtoMech point size is checked by the handler's `validateTypeSpecificRules`, which holds all ProtoMech validation.

### Store

- `createProtoMechStore(initialState)` / `createNewProtoMechStore(options)`: Zustand persist store, key `megamek-protomech-{id}`, `skipHydration: true`, `partialize` persists all state fields and no actions.
- Registry: `getProtoMechStore`, `hasProtoMechStore`, `getAllProtoMechIds`, `getProtoMechStoreCount`, `hydrateOrCreateProtoMech(id, fallback)`, `createAndRegisterProtoMech`, `duplicateProtoMech(sourceId, newName?)` (deep copy with new ID, including movement, armor and special systems), `deleteProtoMech` (also clears localStorage), `clearAllProtoMechStores(clearStorage?)`, `createProtoMechFromFullState`. Invalid UUIDs are replaced with generated ones and a warning is logged.
- Every action sets `isModified: true` and `lastModifiedAt: Date.now()`. `setChassis`/`setModel` update `name`; `setTonnage` clamps to 2–9 and recalculates cruise, flank and engine rating; `setPointSize` clamps to 1–5; `setEngineRating` recalculates cruise and flank; `setCruiseMP` (min 1) recalculates flank and engine rating; `setJumpMP` min 0; location armor and structure min 0; `addEquipment` returns the instance ID. Other actions: setQuad, setGlider, setArmorType, autoAllocateArmor, clearAllArmor, setMainGun, the three special-system setters, removeEquipment, updateEquipmentLocation, linkAmmo, clearAllEquipment, markModified.
- `ProtoMechStoreContext`, `useProtoMechStore(selector)` (throws outside a provider), `useProtoMechStoreApi()`.

### Customizer

The shared registry tab shell exposes Overview, Structure, Armor, Main Gun, Equipment (placeholder body until `add-protomech-construction`), conditional Glider, Preview (store-backed record sheet with print toolbar) and Fluff; the default tab is `structure` and the header reads "ProtoMech Configuration". `ProtoMechCustomizer` takes `store: StoreApi<ProtoMechStore>`. The Structure tab holds identity (chassis, model), chassis (tonnage select 2–9, Quad, Glider, Main Gun Mount), movement (cruise 1–10, read-only flank, jump 0–cruise) and armor (Auto, red Clear, total, per-location inputs with structure maximum; Main Gun hidden without a main gun). Read-only mode disables every input and the armor buttons.

### Handler

`ProtoMechUnitHandler` extends `AbstractUnitTypeHandler<IProtoMech>`: `displayName` "ProtoMech", all six locations, `canHandle` when `mappedUnitType === PROTOMECH`. Parsing runs `parseCommonFields` → `parseTypeSpecificFields` → `combineFields`, which forces `techBase: Clan` and `rulesLevel: Advanced`. Raw boolean tags accept `"true"` or `"1"`; arrays use the first element. Weight class: 2–4 t Light, 5–6 t Medium, 7–9 t Heavy.

### Known Limitations

- Standard-format deserialization returns failure.
- Handler BV is simplified (armor + movement, no equipment BV); unit C-Bill cost is not computed until the MegaMek cost calculators are ported.
- Handler and store structure defaults are separate simplified approximations.
- `isSquadUnit` does not include PROTOMECH although `IProtoMech` extends `ISquadUnit`.
- No extra Glider movement or weight penalties are modeled.
- The store clamps tonnage to 2–9; Ultraheavy 10–15 t structure options stay outside the store contract until their construction rules are resolved.

## MODIFIED Requirements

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

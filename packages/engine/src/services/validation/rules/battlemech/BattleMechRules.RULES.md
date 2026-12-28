# BattleMech tonnage validation

`constructionConstants.BATTLEMECH_TONNAGE` owns the accepted range and step.
The service rule, construction validator and structure controls read that owner:
10/15-ton ultralights remain available alongside standard and superheavy mechs.
The five-ton increment, 200-ton maximum and other construction checks remain.

Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
`TestMek.java:1814-1820` checks multiples of five without a 20-ton floor;
`Mek.java:1068-1069` defines the 10/15-ton internal-structure rows.

The standard weight-class classifier retains its separate 20-100-ton scope.
It does not own source validity.

## Component introduction years

`BattleMechIntroductionYear` owns the mech component-date check. It reads
one live accessor, `getMechComponentIntroductionDates`, over the equipment
catalog and existing construction definition owners. Catalog date batches
feed it without validator changes or cached dates. The
editor supplies armor identity and mixed-tech mode alongside its other types.
Pinned `TestEntity.java:1471-1622` at `48fcb2f64` skips ammunition,
deduplicates equipment types and exempts retrofittable EI/DNI cockpit mods.
Armor that differs by location is checked type by type, each on its location's
own tech side (`:1526-1557`).
A single-tech design uses its own date side; mixed-tech small cockpits use
the earliest side. The validation year (explicit campaign year when supplied,
otherwise design introduction) permits dates through year + 5 inclusively.
Unknown definitions have no available date to test. No chassis exceptions
or changes to catalog dates belong in this rule. In a campaign refit the
campaign's own part limits (`campaignPartLimits`) take its place.

A design's own year only warns, so it never stops a save. MegaMek refuses such
a design; three published ones have the message (Zeus-X ZEU-X, Cudgel CDG-1B,
Cougar XR) and must save as a copy. Both comparisons with MegaMek
(`captureMechValidity`, the runtime-parity status observer) count it as a
refusal through `megaMekRefusals`. A campaign's part limits stay errors.

`packages/engine/src/utils/validation/mechValidationProjection.ts` is the React-free owner of
editor construction selections and the full `IValidatableUnit` projection.
`getMechConstructionSelections` retains configuration, FrankenMek section data,
LAM subtype, mixed-tech mode, armor identity and all component selections.
Consumers of those facts must call this owner rather than assemble a copy.
The focused validation hooks delegate their defaults and derived inputs to its
pure functions. `useMechValidationInput` only reads the store and dependencies,
memoizes and calls `projectMechValidation`; `useUnitValidation` still owns
options, debounce and UI result formatting.

`captureMechValidity` calls the same pure projection directly. The sole remaining
React render obtains `useUnitCalculations`' complete structural-weight value.
Both that render and `useWeightValidation` obtain selections
from `getMechConstructionSelections`; neither clones weight arithmetic. Registry
readiness and the equipment catalog are explicit pure-projection dependencies.
Source paths label failures, not projected identity. Capture serializes rule IDs
and messages only, so mount relabeling remains unnecessary.

The shared selections include `lamType`: pinned MegaMek `48fcb2f64`
`TestMek.java:191-200` assigns bimodal LAM conversion equipment 15% of tonnage,
rounded up (Shadow Hawk SHD-X1/X2 require 9 t conversion and 55 t total).
`getLAMConversionWeight` is the arithmetic owner.

Campaign refit reads these selections through `useWeightValidation` and only
saves an order for a design that passes; campaign part limits are separate.

## Introductory tech level legality

`BattleMechAmmoTechLevel` owns two checks on Introductory BattleMechs and
OmniMechs. It compares each mounted ammunition definition's rules level with the
unit's level through the existing enum comparison owner, and each illegal bin
produces an error naming its ammunition. On an Inner Sphere design that is not
mixed technology it also refuses Clan equipment and heat sinks, through
`utils/construction/mixedTechnology.ts`. Missing definitions and
non-Introductory units are outside this rule's scope. Source loading remains
independent of construction validity.

That file owns the refusal for vehicles and aerospace craft too. At Standard and
above MegaMek accepts the other side's equipment on a design that is not mixed,
unless the declared level fails to cover the design for another reason
(`TestEntity.java:1248-1303`); that whole tech-level check is not ported here.
A Clan engine, armor, structure, gyro or cockpit alone is accepted there too, as
in MegaMek: such a part has no Inner Sphere date and so does not raise the
design's lowest level (`CompositeTechLevel.java:237-269`; seen in 0.51.01.1).

Pinned MegaMek `48fcb2f64`: `TestMek.java:766` calls
`TestEntity.hasIllegalTechLevels`; `TestEntity.java:1271-1286` compares ammunition's
minimum rules level with the ammo rules level. The pinned Javelin JVN-10U has
Introductory rules and two SRT 6 ammo bins, which Java rejects as non-box-set
ammunition. Catalog metadata and its normalization are consumed unchanged.

## C3 networks

`c3NetworkErrors` (`packages/engine/src/utils/equipment/c3Equipment.ts`) owns
the rule that a unit mounts one C3 network, for 'Mechs (VAL-BM-019), vehicles,
fighters, fixed-wing support and battle armor. Pinned MegaMek `48fcb2f64`
`TestEntity.java:1703-1709,1773-1779,1828-1831`: all slaves count as one, each
C3i and each Nova CEWS counts, and masters count only beside one of those
without a slave. ProtoMechs, infantry, small craft, DropShips and capital craft
are exempt there.

## FrankenMeks

`frankenMekFaults` (`packages/engine/src/utils/construction/frankenMek.ts`)
owns what VAL-BM-021 refuses. Pinned MegaMek `48fcb2f64` `TestMek.java:589-644`:
an OmniMek, a part from a 'Mech over 100 tons on a center torso of 100 or less,
a leg from a 'Mech lighter than the center torso, and structure slots in a
location whose own structure type is another one or takes none. Missing slots
are not refused there, so not here either.

## Equipment of an IndustrialMech

`needsIndustrialMech` (`packages/engine/src/utils/construction/industrialEquipment.ts`)
owns which mounts only an IndustrialMech may carry (VAL-BM-020). The picker asks
`mayAddToFrame` in the same file, which also keeps the cargo container off other
'Mechs, although a design that carries one stays valid.

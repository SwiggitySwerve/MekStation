# BattleMech structure mass

`structureCalculations.ts` owns BattleMech structure-mass arithmetic. Its native rule follows MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587` `Structure.java:65-108`, `TestMek.java:118-139` and `Mek.java:1052-1060`. Consumers forward effective configuration and the existing serialized donor structure; they do not implement mass formulas.

## Native full structure mass

Every structure mass uses `nativeFullStructureWeight` in this owner. Global calls and each full donor use the following expressions, followed by the tripod factor (1.1 for Tripod, otherwise 1) and an upward half-ton ceiling. Missing configuration defaults to Biped. Superheavy means strictly more than 100 tons. For each donor, its own tonnage determines that condition.

| Material                     | Ordinary               | Superheavy            |
| ---------------------------- | ---------------------- | --------------------- |
| Standard or unknown fallback | tonnage / 10           | tonnage / 5           |
| IS or Clan Endo Steel        | tonnage / 20           | tonnage / 10          |
| Reinforced                   | tonnage / 5            | tonnage / 5           |
| Composite                    | tonnage / 20           | tonnage / 20          |
| Industrial                   | tonnage / 5            | tonnage / 2.5         |
| Endo-Composite               | (tonnage / 10) \* 0.75 | (tonnage / 10) \* 1.5 |

Preserve the division, material-factor and movement-factor order. Multiplication by an independently stored decimal factor can change floating-point ceiling results. Reinforced and Composite do not double for superheavy tonnage. Structure definitions contain identity, technology, slot, point and year metadata; they contain no mass multiplier. UI and other metadata consumers do not read or compute a separate weight factor.

## Section weighting

The presence of `typeByLocation`, including an empty map, enables native section weighting. Iterate HEAD, CENTER_TORSO, RIGHT_TORSO, LEFT_TORSO, RIGHT_ARM, LEFT_ARM, RIGHT_LEG, LEFT_LEG with fractions .05, .25, .15, .15, .10, .10, .10, .10. Use the existing configuration location list to admit locations and map native arm/leg indices to Quad/QuadVee front/rear legs. Prefer effective aliases when supplied, accepting native limb keys for older serialized donors. The Tripod center leg has zero share.

Round each full donor mass first, multiply by its fraction, accumulate in native order and round the final sum last. Do not normalize fractions, reassociate additions, use object insertion order, or add epsilon. Eight explicit 35-ton Standard donors produce 4 tons in Java because their ordered sum exceeds 3.5 by one floating-point step.

Declared types use their declared tonnages or the initialized host default. Missing types use the initialized global material and host tonnage, ignoring retained scalar-Hybrid tonnages as the native loader does. Initialized tonnage is at least 10 and the ceiling of host mass; explicit donor tonnage is at least 10. The donor identity mapper accepts canonical `ENDO_COMPOSITE_CLAN` without changing the global mapper's historical fallback for that spelling.

## Chassis tonnage edits

`syncFrankenStructureToChassis` (called by the store's `setTonnage`) follows `Mek.java:712-723` and the centre-torso clamp of `Mek.java:742-775`. Donors equal to the old centre torso move to the new default tonnage, and other donors keep theirs. Legs follow `Mek`, `QuadMek.java:265-268` and `TripodMek.java:101-103`.

## Building a FrankenMek

`frankenMek.ts` owns who may be a FrankenMek and which donor tonnage a location may state: Experimental or Unofficial rules level and never an OmniMek (`Mek.java:565-590`, `TestMek.java:617`); every configuration and structure type. Turning it on states every location at the 'Mech's tonnage and current structure type. A location takes 10 to 100 tons (200 when the center torso is over 100), a leg at least the center torso (`Mek.java:684-706`). The center torso is the 'Mech's own tonnage and follows the tonnage control. An edit brings armor down to the new limits (`BMStructureTab.java:1004-1052`). The editor states no per-location structure type, so the structure type control is off while a design is a FrankenMek (`BMChassisView.java:937`).

A FrankenMek's jump jet weighs by the tonnage of its location, never more than the center torso's; an unplaced jet weighs by the 'Mech's (`MiscType.java:856-865`).

## Compatibility and admission

Absence of the entire map never enables donor weighting, even if `locationTonnage` exists. Contextless calls use the same full-mass rule with Biped configuration. There is no second compatibility formula or multiplier table.

Admission remains with each consumer. `calculateInternalStructure` rejects unknown types and returns zero mass before calling the owner. The editor, weight-validation helpers and aggregate construction calculator fall back to Standard. Critical slots and structure points are separate from mass.

The editable-mech weight estimate in `services/construction/CalculationService.calculations.ts` is a flat percentage of tonnage (`STRUCTURE_WEIGHT_PERCENT`), a legacy residual with a different input contract.

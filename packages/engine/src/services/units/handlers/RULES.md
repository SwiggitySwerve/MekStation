# Source loading and construction diagnostics

`AbstractUnitTypeHandler` owns the parse/validate contract. VTOL and SmallCraft
handlers materialize representable BLK facts and call their existing validators
to populate `isValid` and `validationErrors`. Callers can obtain the full errors,
warnings and infos through `validate(unit)`. A successful parse says that the
source was retained; it does not certify a legal construction or numerical parity.

Construction tonnage ranges belong to
`packages/engine/src/services/construction/constructionConstants.ts`. Handler diagnostics and
aerospace tonnage validation consume those definitions. Movement, SI, armor and
personnel checks remain construction diagnostics, not loading refusals: VTOLs are
judged by `validateVehicleSourceRules`, while `validateSmallCraftSourceLimits`
refuses negative (not zero) safe thrust and SI below 1. These local rules are not
claimed to match upstream validation.

The scoped numeric source checks in `unitHandlerShared.ts` reject missing,
malformed and nonfinite tonnage/movement and negative or fractional movement.
Zero movement remains a source fact. Common parsing still requires positive
tonnage and a chassis name. No source clamp or construction minimum may replace
a value merely to make a design load.

`aerospaceUnitHandlerShared.parseAerospaceBasics` retains every explicit
heat-sink count, including zero. Only an omitted count uses the caller's legacy
fallback (fighters: 10; conventional fighters: 0). This compatibility fallback
does not establish native omitted-tag support: MegaMek 48fcb2f6
`BLKAeroSpaceFighterFile.java:91-95` and `BLKConvFighterFile.java:86-89` require
the tag and load its stated value. A zero-sink fighter remains loadable, with
the existing minimum-sink construction diagnostic; no source count is repaired.

Authority: MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`,
`megamek/src/megamek/common/loaders/BLKVTOLFile.java` lines 74–115 and
`BLKSmallCraftFile.java` lines 72–75, 149–152 load source weight/movement separately
from construction checking. Regression fixtures retain original bytes from
mm-data `50f7efef0c9f775b0258f8283525ed4f906e1985`, with source index, path, blob and
SHA-256. These fixtures establish this loading boundary, not equipment resolution,
engine/turret correctness, serialization/reload or BV parity.

## Capital ship and Small Craft crews

Escape pods and life boats cost mass (7 t each) and are not compared with the
people aboard: `TestSmallCraft.java:429-430` and `TestAdvancedAerospace.java:491-493`
weigh them, and no verifier checks a capacity. No verifier asks for a gravity deck
(`TestAdvancedAerospace.java:909-927` caps count and diameter only) or has a flat
minimum crew or a minimum WarShip tonnage.

A JumpShip, WarShip or Space Station needs `ceil((crew - bay personnel) / 6)`
officers (`TestAdvancedAerospace.java:340-342,877-880`), and every craft over 25 t
needs quarters for its crew, passengers, marines and battle armor less bay
personnel (`:879-899`; `TestSmallCraft.java:793-812`). Both are errors, checked in
`utils/construction/aerospace/sourceValidation.ts`. The minimum crew
(`TestAdvancedAerospace.java:322-333,873-876`; `TestSmallCraft.java:311-323,785-788`)
and the DropShip and Small Craft officer count (`TestSmallCraft.java:330-332,789-792`)
are not built: both need the gunners of `Compute.java:7547-7566`.

Authority: MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`, `common/verifier/`.

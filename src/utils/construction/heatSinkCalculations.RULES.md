# Engine weight-free heat sinks

`engineCalculations.ts` `getWeightFreeEngineHeatSinks` owns the number of heat sinks an engine carries weight-free. It follows MegaMek `48fcb2f64` `Engine.getWeightFreeEngineHeatSinks` (`Engine.java:480-494`) with `Engine.isFusion` (`Engine.java:352-365`). The non-fusion table is `NON_FUSION_ENGINE_TYPES` in `types/construction/EngineType.ts`. Callers pass an engine type; they do not keep their own allowance.

| Engine                                                 | Weight-free sinks |
| ------------------------------------------------------ | ----------------: |
| Fusion class (Standard, XL, Light, XXL, Compact, Clan) |                10 |
| Fission                                                |                 5 |
| Fuel cell                                              |                 1 |
| ICE, steam, battery, no engine                         |                 0 |

An engine type the table does not recognise counts as fusion, which keeps the earlier fixed 10 for it. Engine strings from loaded or serialized units go through `mapEngineType`, which maps unknown strings to standard fusion.

## BattleMech weight and minimum

`calculateHeatSinkWeight` charges each sink beyond the allowance at its type's per-sink weight and clamps at zero (`TestMek.java:276-291`). Compact sinks keep 1.5 t each (`MiscType.java:6959-6962`), so the result equals Java's compact tonnage less allowance x 1.5. Integral capacity (`calculateIntegralHeatSinks`) is a slot rule and is unchanged.

The construction minimum is the same count (`TestMek.java:749-755`): a Mek with fewer sinks than its engine's allowance is invalid. `heatSinkMinimumError` holds the message for the construction steps. `ValidationService`, `MechCategoryRules` (VAL-MECH-005), `MinimumHeatSinksRule` and `ConversionValidation` read the same allowance. The Structure tab uses it as the floor of the heat sink count.

## Other unit types

Combat vehicles use the allowance in `vehicle/weightComposition.ts` (`TestTank.java:264-270`); see `vehicle/RULES.md`. Support vehicles never get free sinks (`TestSupportVehicle.java:917-931`), and that rule stays with the support-vehicle weight owner. Aerospace fighter source weights still assume 10 free sinks (`aerospace/sourceWeight.ts`); the pinned `TestAero.java:556-562` takes the allowance from the engine.

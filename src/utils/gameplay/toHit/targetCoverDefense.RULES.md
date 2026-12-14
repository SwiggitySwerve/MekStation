# Target Cover and Hull-Down Defense Modifiers

`src/utils/gameplay/toHit/targetCoverDefense.ts` is the single owner for resolving MekStation v1 `Partial Cover` and `Hull-Down` to-hit defense modifiers across `calculateToHit` and map combat projections (`deriveTargetCoverState`).

Pinned MegaMek (`config/reference-policy/derivation.json` `goalPins.megamek`):
`48fcb2f64a1b3f2d575707ce5653dad64927b587`.

- **Eligibility owner:**
  Delegates unit-family classification to `isMekCoverUnitType` in `../terrainCover.ts` (`PartialCover.java:62-64`, `ComputeTerrainMods.java:283-291`). Any explicit non-Mech `targetUnitType`, `targetProne === true`, or `targetEligible === false` suppresses both `Partial Cover` (`+1`) and BattleMech `Hull-Down` (`+2`), returning zero applied modifiers. Omitted `targetUnitType`, `targetProne`, and `targetEligible` preserve legacy BattleMech defaults.
- **Deliberate MekStation v1 house-rule default (`CAMPAIGN-HOUSE-RULES.md:22,26`, `docs/audits/2026-12-12-mekstation-direction.md:312-314`, `openspec/specs/hull-down-position/spec.md:32-48`):**
  - Hull-down without real LOS/terrain partial cover adds `0` (matches `ComputeTerrainMods.java:287-291`).
  - Hull-down with real partial cover applies `Hull-Down` (`+2`) in place of ordinary `Partial Cover` (`+1`) for `+2` total (whereas pinned MegaMek stacks `+1` from `LosEffects.java:1142-1157` + `ComputeTerrainMods.java:155` with `+2` from `ComputeTerrainMods.java:290` for `+3`).
  - When hull-down replaces partial cover for an eligible standing BattleMech, `applyTargetCoverDefenseToCoverInfo` keeps raw `partialCover: true` intact for LOS/hit-location consumers while zeroing `targetCover.modifier` and stripping any trailing ` (+1)` suffix from `targetCover.reason`.
  - When a target is ineligible (non-Mech, prone, or `targetEligible === false`), `applyTargetCoverDefenseToCoverInfo` clears `partialCover` to `false`, `modifier` to `0`, and `reason` to `undefined`.
- **Vehicle hull-down boundary (`ComputeTerrainMods.java:294-308`):**
  Tank / QuadVee-vehicle-mode hull-down uses fortified-hex and directional-arc rules rather than BattleMech partial cover and is not granted by this BattleMech cover-defense owner.

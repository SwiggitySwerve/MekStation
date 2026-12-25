# Damageable Partial Cover Resolution

`packages/engine/src/utils/gameplay/damageableCover.ts` is the single pure gameplay owner for resolving which damageable terrain feature absorbed a covered leg hit (`resolveTargetDamageableCoverProvider`) and computing the resulting `TerrainChanged` payload (`computeDamageableCoverTerrainChange`) without mutating the caller's grid.

Pinned MegaMek (`config/reference-policy/derivation.json` `goalPins.megamek`):
`48fcb2f64a1b3f2d575707ce5653dad64927b587`.

- **Cover-grant boundary:**
  Callers must validate partial-cover eligibility and leg-hit absorption separately (`getTargetCoverInfo` / recorded attack modifiers) and must never grant partial cover solely because a provider exists (`PartialCover.java:62-64,83-93`, `ComputeTerrainMods.java:241-281`).
- **Fuel-tank elevation owner (F2):**
  `terrainCover.ts` delegates building/fuel-tank elevation to `getTerrainHeight` in `lineOfSight.terrain.ts` (`LosEffects.java:1526-1534`, `1578`, `1775`), so distinct `fuelTankElevation` values (`level: 0, fuelTankElevation: 1`) agree across LOS, cover detection, and damageable-cover resolution.
- **Target-hex short building cover (F3):**
  `findShortTargetBuildingFeature` in `terrainCover.ts` grants target-hex building cover only for Level-1 non-fuel-tank `TerrainType.Building` hexes (`WeaponAttackAction.java:783-804`, `ComputeToHit.java:699-710`, `LosEffects.java:245`). Both direct and indirect covered leg hits route damage to that target-hex building (`WeaponHandler.java:1675-1691`).
- **Cover-source precedence & indirect-fire isolation:**
  - Depth-1 water in the target hex supplies non-damageable cover (`DAMAGABLE_COVER_NONE`); adjacent buildings behind water are not damaged.
  - Pure elevation hills and height-0 structures supply non-damageable cover.
  - Indirect fire never damages adjacent intervening or spotter-side buildings (`WeaponHandler.java:1679-1683`).
  - Precomputed `directLosResult` providers are re-validated against the direct attacker-to-target LOS line, `targetDistance === 1`, `side === 'target'`, and live hex elevation/height/feature identity so stale or off-line LOS results never damage unrelated structures.
  - A fuel tank can share a building footprint and height. Match the feature kind before comparing its identifier. Removing a building leaves any tank on that footprint untouched.
- **CF preservation & unknown-strength safety (`TWGameManager.java:29027-29075`):**
  `computeDamageableCoverTerrainChange` reads the live hex feature's `constructionFactor`, preserves hex elevation, sibling terrain features, and feature metadata, and turns only the matched feature to rubble when CF reaches `0`. Buildings with missing (`undefined`) CF are never erased as zero-CF.
- **Grounded DropShip cover.** A `grounded-dropship` provider takes a
  [native ship hit](aerospace/groundedDropshipHit.RULES.md). The hit cannot
  reduce a building's construction factor. See `LosEffects.java:1536–1548,1798–1801`
  and `WeaponHandler.java:1607–1641`.

When the shooter occupies multiple hexes, check the provider against the
[selected line and endpoint height](lineOfSight.RULES.md). Reject a stale
origin outside the current footprint. An attacker higher than the target
does not grant it horizontal cover (`LosEffects.java:1770–1793`).

For a Low Profile glancing hit, `resolveLowProfileGlancingHit` determines
damage before the transfer. A five-point laser deals two. A missile count
already resolved by the cluster, Streak or AMS procedure is used once.
Each [damage group](clusterWeapons/RULES.md) has its own location, so cover
stops only the groups that would strike a covered leg. See
`WeaponHandler.java:920,1038,1403,1627–1645,1716,2345–2347,2445–2449`,
`MissileWeaponHandler.java:308–319` and `StreakHandler.java:80–89`.

## Applying successive hits

The session checks the recorded leg absorption first. It then reads
`effectiveSessionGrid`, including all earlier terrain events in the volley.
Detached callers leave the supplied board unchanged. A recorded board can
supply missing terrain unless the session requires an authoritative fog
view. A boardless legacy session cannot identify a structure to damage.

The interactive and complete engines synchronize their own boards after
resolution. Rejected commands restore the preceding board. The standalone
runner applies the same change to its private board. Recovery and replay
read the emitted terrain changes. These operations use no additional dice.

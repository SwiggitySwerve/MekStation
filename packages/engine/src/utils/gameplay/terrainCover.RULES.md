# Terrain Partial Cover Eligibility

`packages/engine/src/utils/gameplay/terrainCover.ts` is the single owner for deriving true target partial cover from target-hex terrain and LOS geometry, and for deciding which target units can receive BattleMech partial cover.

Pinned MegaMek (`config/reference-policy/derivation.json` `goalPins.megamek`):
`48fcb2f64a1b3f2d575707ce5653dad64927b587`.

- **Family gate (`PartialCover.java:44-48,62-64`, `LosEffects.java:717,1771-1780`):**
  Only Mek-family units (`BattleMech`, `OmniMech`, `IndustrialMech`, `QuadMech`, `TripodMech`, `LAM`, `QuadVee`, `SuperHeavyMech`) can receive partial cover. Non-Mech families (`Vehicle`, `Combat Vehicle`, `Tank`, `VTOL`, `Support Vehicle`, `ProtoMech`, `Infantry`, `Battle Armor`, `Aerospace`, `Conventional Fighter`, `Small Craft`, `DropShip`, `JumpShip`, `WarShip`, `Space Station`) and any unit with a non-Mech `combatState` envelope (`aero`, `vehicle`, `proto`, `platoon`, `squad`) never receive partial cover.
- **Legacy unknowns:** Omitted `unit` or omitted `unitType` without a non-Mech `combatState` or disqualifying posture/mode retains legacy BattleMech eligibility (`true`) so older fixtures and empty-hex map overlays keep working.
- **Posture, height, and conversion gates (`Mek.java:2161-2164`, `PartialCover.java:59-61,72,83-93`, `LosEffects.java:1777`, `QuadVee.java:435-440`, `LandAirMek.java:1136-1141`):**
  Prone BattleMechs (`prone === true` or `isProne === true` on tokens), airborne units (`isAirborne === true` or `lamAirMekAltitude > 0`), explicit `unitHeight <= 0`, QuadVees in vehicle mode (`conversionMode` vehicle/tracked/wheeled or numeric `1`), and LAMs in AirMek/Fighter mode have height `0` or are off the ground and cannot receive horizontal, depth-1 water, or target-hex building partial cover.
- **Target-hex building cover.** An eligible standing BattleMech can take
  cover in a level-one building. `findShortTargetBuildingFeature` excludes
  fuel tanks. The endpoint exclusion in the line trace does not remove
  this separate target-hex check. See `WeaponAttackAction.java:783–804`,
  `ComputeToHit.java:699–710` and `LosEffects.java:245,1490–1492`.
  See also the [damage rule](damageableCover.RULES.md).
- **Horizontal cover comes from the line of sight.** `getTargetCoverInfo` reads
  live `IHexGrid` hexes (including applied `terrainOverrides`). When target-hex
  water and building give none, it reports horizontal cover if `calculateLOS`
  sets `targetPartialCover`: the line is clear, the hex next to the target tops
  out exactly at the target's height, the attacker is not higher and the target
  can take cover (`LosEffects.java:1770-1793`; see
  [line of sight](lineOfSight.RULES.md)). Higher intervening elevation and
  buildings are LOS blockers handled by `lineOfSight.ts`. Target-hex woods and
  smoke remain separate `Target Terrain` modifiers, not partial cover.
- **SuperHeavy Mek height/water limitation:**
  `Mek.java:2163` (`height() == 2`) and `PartialCover.java:89` (depth-2 water covering depth) are not yet modeled in `getTargetCoverInfo` / `lineOfSight.ts` because LOS height remains standard height `1`.

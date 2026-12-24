# Grounded DropShip Hit-Location & Control-Roll Exclusion

`packages/engine/src/utils/gameplay/aerospace/groundedDropshipHit.ts` is the single pure owner for resolving incoming side and Small Craft hit-location arcs on a grounded DropShip under standard `HIT_NORMAL` weapon fire. `packages/engine/src/utils/gameplay/aerospace/damage.ts` exposes an explicit optional `groundedDropShip?: boolean` flag to suppress airborne aerospace control rolls without altering any non-DropShip caller.

Pinned MegaMek (`config/reference-policy/derivation.json` `goalPins.megamek`):
`48fcb2f64a1b3f2d575707ce5653dad64927b587`.

## Authoritative Rules

- **Incoming side (`ComputeSideTable.java:138`, `Entity.java:13419-13520`):**
  - Computed from `attackerPosition` to the DropShip's **center hex** (`targetPosition`, never a secondary 7-hex footprint hex) against `facing` (`Facing.North = 0 .. Facing.Northwest = 5`) via shared `hexMath.hexAngle` and `hexMath.facingToAngle` (MegaMek `IdealHex` / `Coords.degree` geometry).
  - **Same-hex (`Entity.java:13427-13430`):** When `attackerPosition` equals `targetPosition`, incoming side is `FRONT` for both aerodyne and spheroid DropShips.
  - **Grounded Spheroid (`Entity.java:13485-13490`):** Relative bearing `0 <= fa < 180` resolves to `SIDE_RIGHT`; `180 <= fa < 360` resolves to `SIDE_LEFT` (never `FRONT` or `REAR` before the 1d6 override; ignores divided-LOS tie-breaks).
  - **Grounded Aerodyne (`Entity.java:13491-13519`, upright `isRolled() === false`):** 60° Front (`0..30`, `330..359`), 120° Right (`31..150`), 60° Rear (`151..209`), 120° Left (`210..329`), with exact boundary tie-breaks at `fa ∈ {30, 150, 210, 330}` driven by optional `dividedLosPreference` (`'equal'` = MegaMek `leftBetter === 2` default; `'left'` = `1`; `'right'` = `0`).
- **Called shots (`ComputeSideTable.java:131-137`, `CalledShot.java` isValid):**
  Left and Right may be called on a grounded DropShip. The side is then computed
  from the ship's facing turned one hexside that way
  ([`calledFacing`](../calledShots.ts)); the dice and the chart do not change.
- **Location draw order (`Dropship.java:658-738`, `SmallCraft.java:418-440`):**
  - For `HIT_NORMAL`, `Dropship.rollHitLocation` delegates to `SmallCraft.rollHitLocation`.
  - **Draw 1 & 2 (2d6 FIRST):** Hit-location `2d6` is always drawn first (`SmallCraft.java:425`).
  - **Draw 3 (1d6 SECOND, spheroid only):** When `isSpheroid === true`, a single `1d6` is drawn second (`SmallCraft.java:430-439`): `1` redirects the effective table to `FRONT`, `6` redirects to `REAR`, and `2..5` keeps `incomingDirection`. Aerodyne DropShips draw exactly 2 dice (never a rear-wing tie-break die).
- **Small Craft hit-location chart (`SmallCraft.java:77-78,487-633`):**
  - All struck arcs use Small Craft / DropShip names (`Nose`, `LeftSide`, `RightSide`, `Aft`; never `LeftWing` / `RightWing`):
    - `FRONT`: `2, 3, 6, 7, 8, 11, 12 -> Nose`; `4, 5 -> RightSide`; `9, 10 -> LeftSide`.
    - `SIDE_LEFT`: `2, 3, 4 -> Nose`; `5..9 -> LeftSide`; `10, 11, 12 -> Aft`.
    - `SIDE_RIGHT`: `2, 3, 4 -> Nose`; `5..9 -> RightSide`; `10, 11, 12 -> Aft`.
    - `REAR`: `2, 3, 6, 7, 8, 11, 12 -> Aft`; `4, 5 -> RightSide`; `9, 10 -> LeftSide`.
- **No airborne control roll (`TWGameManager.java:17895`):**
  - Grounded DropShips (`!isAirborne()`) never make aerospace control rolls on taking damage. Passing `groundedDropShip: true` to `aerospaceResolveDamage` suppresses the control roll (zero control-roll dice drawn, no `CONTROL_ROLL` event, no `+1 SI` or `thrustPenalty` failure penalty) while preserving existing behavior for all callers that omit `groundedDropShip` or pass `false`.

## Direct and intercepted hits

The [arc check](../lineOfSight.RULES.md) accepts an occupied target hex in
arc even when the center falls outside. The side roll still needs the firing
position and the ship's center. An ordinary aircraft hit can use the
recorded incoming arc alone.

For a direct attack on a grounded ship, [the target check](../nativeDamageTarget.ts)
requires a known hull and native side armor before declaration. For a covered
leg hit, [the native resolver](../nativeAttackHitEvents.ts) charges the
intervening ship, records the shooter as the source and preserves earlier
damage in the volley. Destruction gets one credit. A legacy blocker with
incomplete hull or armor data still absorbs the hit, but the damage is
lost. No replacement location or damage is assigned to the original target.
See `WeaponHandler.java:1607–1641,1716`.

## Local limits

- **No invented hull shape / no default RNG:** `isSpheroid` (`boolean`) and `d6Roller` (`D6Roller`) are required. `resolveDropshipIsSpheroid` returns `undefined` for missing or non-hull motion strings (such as landed `'Wheeled'`); callers must resolve unit shape explicitly before calling `rollGroundedDropshipHit`.
- **Local SI and critical handling retained:** `aerospaceResolveDamage` retains MekStation's local `Math.floor(excess / 10)` SI conversion and local `isTAC || siWasExposed` critical pipeline (`damage.ts`, `criticalHits.ts`). `rollGroundedDropshipHit` reports `isTAC: roll.total === 2 || roll.total === 12` (matching `damage.ts`). MegaMek's `potCrit` / `getThresh(loc)` / `rolledBoxCars` critical system and `Math.round(damage / 2.0)` SI formula are intentionally out of scope.
- The local aerospace critical table has no equivalent of the glancing
  −2 on the absorbing ship's critical check. See `WeaponHandler.java:1758–1764`
  and `TWGameManager.java:23015–23145`.
- **Unsupported/out-of-scope hit tables:** Physical `HIT_KICK`/`HIT_PUNCH` (`Dropship.java:660-735`), `HIT_ABOVE`/`HIT_BELOW` (`SmallCraft.java:431-485`), `HIT_SPHEROID_CRASH`, airborne/rolled DropShips, and spaceborne DropShips are not handled by this grounded `HIT_NORMAL` owner.

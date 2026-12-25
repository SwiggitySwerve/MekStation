# Line of Sight: Occupied Hexes, Structures and Split Lines

`lineOfSight.ts` and its `lineOfSight.*.ts` helpers own the line of sight
(LOS) geometry. `lineOfSight.occupied.ts` owns the board-wide context of
grounded DropShips. Cover eligibility and damage stay with their callers
(`terrainCover.ts`, `damageableCover.ts`).

Pinned MegaMek (`config/reference-policy/derivation.json` `goalPins.megamek`):
`48fcb2f64a1b3f2d575707ce5653dad64927b587`.

- **Seven-hex footprint.** A grounded DropShip fills its centre hex and all six
  neighbours (`Dropship.java:581-589`, `Entity.java:2751`).
  `groundedDropShipFootprint` in [unitFootprint.ts](unitFootprint.ts)
  supplies movement, range, arcs and sight. For sight the center comes first,
  followed by on-board neighbors starting at the nose.
- **Endpoints.** The attacker and target hexes are never traced
  (`LosEffects.java:1489-1491`). A DropShip is skipped when its id is
  `options.attackerId` or `options.targetId`, even in its other footprint hexes
  (`LosEffects.java:1539-1541`). `options.occupantIdsByHex` lists every ship in
  a hex, so excluding one ship never hides another ship in the same hex.
- **Best line.** `calculateLOS` compares the occupied hexes of each endpoint.
  For each pair resolve any divided line first. Replace a blocked result
  with the next candidate. Once a line is clear, replace it only for a lower
  modifier. The selected origin and destination determine intervening terrain
  and [damageable cover](damageableCover.RULES.md). An explicit aim point
  away from the unit stays a single hex. See `LosEffects.java:497–520,560–576,624–628`.
- **Unit height.** The line runs between the tops of the two units: the hex
  level, the level the unit is held at and its height
  (`LosEffects.java:740-748`, `Entity.java:3320`). A standing 'Mech is 1 high,
  a superheavy one 2; a prone 'Mech, a vehicle, a trooper and a ProtoMech are 0. Hovercraft, boats and flyers stay on or over water, everything else
  stands on its bottom. `unitSightLevel` in
  [stacking.ts](movement/stacking.ts) answers this for both rules. The
  context looks it up by `attackerId` and `targetId`; an endpoint without
  an id counts as a standing 'Mech.
- **Water surface.** No line joins a submerged unit and one above the water.
  A hovercraft on the water is above it, a boat is not (TW p. 102,
  `LosEffects.java:1226`).
- **DropShip height.** Add 4 levels for a grounded aerodyne or 9 for a
  grounded spheroid to the elevation of the endpoint hex being traced.
  A ship between other units uses the structure rule below. See
  `Dropship.java:538–546` and `LosEffects.java:1536–1548`.
- **Range and arcs.** [weaponAttackGeometry](weaponAttackDistance.ts) uses
  the nearest pair of occupied hexes for ground range. The distance can
  differ from the length of the best line. [Mount arcs](weaponMountFiringArc.ts)
  use the shooter's center and allow any occupied target hex. The displayed
  bearing and [incoming hit side](aerospace/groundedDropshipHit.RULES.md)
  use the center. See `Compute.java:2003–2017,2114–2124`, `ComputeArc.java:162–163`,
  `UnitPosition.java:92–103` and `FacingArc.java:153–166`.
- **Structure precedence in one hex.** The structure height is the taller of
  the building and fuel-tank heights (`LosEffects.java:1526-1534`). A grounded
  DropShip counts as height 10 only when that height is below 10
  (`LosEffects.java:1536-1548`). The winner is the only obstruction and the
  only damageable cover provider in that hex (`LosEffects.java:1798-1809`).
- **TacOps LOS1 slope.** With `tacOpsLosDiagram` (the default when no
  optional-rule list is given), a hill, building, fuel tank or ship blocks when its
  top is at or above the interpolated sightline plus one level. Standard TW
  uses the endpoint rule (`LosEffects.java:1564-1587`).
- **Horizontal cover.** A clear LOS reports `targetPartialCover` when the hex
  next to the target tops out exactly at the target's height and the attacker
  is not higher. Hills count, as well as structures. `attackerPartialCover` is
  the mirror for the hex next to the attacker (`LosEffects.java:1770-1793`).
  Callers pass `targetCanTakePartialCover: false` or
  `attackerCanTakePartialCover: false` for units other than standing Meks.
- **No cover on blocked lines.** A blocked result has no damageable cover
  providers and no cover flags.
- **Divided lines.** On a bearing of 30 degrees plus a multiple of 60, both side
  lines are traced. The side with the larger to-hit modifier wins, with partial
  cover counting +1 (`LosEffects.java:1142-1157,1424-1431`). On a tie, the
  counter-clockwise side (MegaMek's left, `Coords.java:585-608`) wins only when
  it gives the attacker cover. Otherwise the clockwise side wins.

## Visibility and limits

Player previews use [the viewer's known units](../../../../../src/components/gameplay/fogVisibility.ts).
An unseen ship, including a last-known contact, contributes no live footprint.
The authoritative check uses the full board and may therefore refuse the shot.
This follows the filtering boundary in `TWGameManager.java:25996–26045`.

- Woods, smoke and fields under LOS1 compare against the sightline without
  MegaMek's one-level correction. Bare hills use the structure rule in both
  modes (`LosEffects.java:1577–1585`).
- If a legacy ship has no known hull shape, the sight calculation retains
  the default endpoint height of 1. A footprint by itself cannot establish
  eligibility for native ship damage.
- When two ships share a hex, the first listed ship provides the cover. MegaMek
  keeps the last ship in its entity vector, which has no stable order.
- TacOps partial cover (25%, vertical and 75%) is not modelled.

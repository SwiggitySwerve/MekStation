# Artillery

MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`, Total Warfare rules
(`TWRulesArtillery.java`). `artilleryWeapons.ts` owns what is artillery and what
a shell does, `artilleryToHit.ts` the target numbers, `blast.ts` the shape of a
blast and where a miss lands, `blastDamage.ts` what it does to the board,
`indirectFire.ts` reach, flight and adjusted fire. The order is `hexAttack.ts`,
the shot `hexAttackResolution.ts`, the shells in the air `artilleryFlight.ts`. The player's battle,
a hosted battle, the computer and the simulator use these same functions.

- Artillery is fired at a hex, never at a unit
  (`ComputeToHitIsImpossible.java:1113-1119`).
- A piece (Arrow IV, Long Tom, Sniper, Thumper) fires directly at 7 to 17 hexes
  (`:1183-1209`). It needs no sight of the hex. Its number is gunnery, +4 and
  the shooter's own modifiers, none for range and no bonus for the hex that
  cannot move (`ComputeToHit.java:1851-1952`). Woods and smoke in between count
  only when the shooter sees the hex.
- A cannon has ordinary ranges and modifiers, without the bonus for an immobile
  target (`ArtilleryCannonWeaponHandler.java`).
- A miss lands in one of the six directions, as far as the roll fell short; a
  target number under 2 counts as 2. Oblique Artilleryman takes 2 hexes off. A
  cannon drifts half as far, rounded up (`Scatter.java:52-68`,
  `ArtilleryCannonWeaponHandler.java:169`). Off the map it does nothing.
- The blast loses 10 points with every hex and every level upward, a cruise
  missile 25 (`AreaEffectHelper.java:760-935`, `1122-1225`). In a building or
  water it spreads up and down instead.
- Every unit in it, friend or foe, takes the damage once, in groups of 5, on the
  side that faces the impact; in the same hex the front
  (`AreaEffectHelper.java:479-740`). Every trooper of a battle armor squad takes
  all of it. A platoon takes it doubled, and doubled again in the open.
  Reflective armor takes double, as from a physical blow.
- Woods take double. A building takes triple in the hex that is hit and double
  next to it (`TWGameManager.java:32170-32195`); it shields nobody.
- All other fire of the phase goes first, so a unit shoots before it is hit.
- Firing artillery keeps the unit free to fire its other weapons. The hex is its
  target for the penalty of a second target.

## Indirect fire

- Beyond 17 hexes a piece or a cruise missile fires indirectly, up to its map
  sheets of 17 hexes; Oblique Artilleryman adds a tenth, rounded up
  (`ComputeToHitIsImpossible.java:1212-1235`, `ArtilleryRange.java`). A cruise
  missile has no direct fire.
- The number is gunnery, +7, the pilot's abilities and the unit's quirks. Heat,
  movement and damage do not count (`ComputeToHit.java:1820-1829, 1965-2031`).
- The shell flies 1 turn up to 8 map sheets, 2 up to 15, 3 up to 21, 4 up to 26,
  then 5; a cruise missile 1 and one more for each 5 sheets
  (`Compute.java:7928-7945`).
- MegaMek fires in a targeting phase before movement and lands shells after it.
  There is no such phase here: an order of a weapon phase counts as the next
  turn's targeting phase. So the shell comes down after the movement of the turn
  after next plus the longer flight. Gun, ammunition and heat are spent at once.
- Everyone learns that the gun fired and when the shell lands; only the
  shooter's side knows the hex until then
  (`ArtilleryWeaponDistantFireHandler.java:134-180`).
- A hex the unit has hit indirectly is hit again until the unit spends movement
  (`MovePathHandler.java:865-869`). A miss that an own unit saw at the shot and
  at the landing gives -1 for each later shot at that hex, and then the
  observer's gunnery, Forward Observer (-2) and comm implant (-1) count
  (`ArtilleryWeaponDistantFireHandler.java:225-330`). Aiming the gun at another
  hex leaves its shells in the air unwatched (`TWGameManager.java:10526-10561`).
- The computer gives an indirect shot a third of its worth unless the target
  cannot move. That weight is ours, not MegaMek's.

Limits. Aircraft and battle armor do not fire artillery, and a cannon needs line
of sight. Minefields are not cleared by a blast. Advanced scatter, flak and
special rounds other than the standard one do not exist here.

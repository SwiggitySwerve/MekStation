# Artillery

MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`, Total Warfare rules
(`TWRulesArtillery.java`). `artilleryWeapons.ts` owns what is artillery and what
a shell does, `artilleryToHit.ts` the target numbers, `blast.ts` the shape of a
blast and where a miss lands, `blastDamage.ts` what it does to the board. The
order is `hexAttack.ts`, the shot `hexAttackResolution.ts`. The player's battle,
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

Limits. Aircraft and battle armor do not fire artillery, and a cannon needs line
of sight. Minefields are not cleared by a blast. Advanced scatter, flak and
special rounds other than the standard one do not exist here.

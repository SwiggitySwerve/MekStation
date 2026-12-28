# Artillery

MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`, Total Warfare rules
(`TWRulesArtillery.java`). `artilleryWeapons.ts` owns what is artillery and what
a shell does, `artilleryToHit.ts` the target numbers, `../blastShape.ts` the shape of a
blast (bombs use it too), `blast.ts` where a miss lands, `blastDamage.ts` what a blast does to the board,
`indirectFire.ts` reach, flight and adjusted fire, `homing.ts` the rounds that
follow TAG. The order is `hexAttack.ts`,
the shot `hexAttackResolution.ts`, the shells in the air `artilleryFlight.ts`. The player's battle,
a hosted battle, the computer and the simulator use these same functions.

- The tube artillery of battle armor is one shell for the whole squad: 3 points
  and a falloff of 2 for each trooper, one ring of hexes, up to 2 map sheets
  (`ISBATubeArtillery.java`, `AreaEffectHelper.java:839-845`). A shell in the
  air keeps the damage it was fired with.
- The catalog ranges of a piece and a cruise missile are map sheets of 17
  hexes, as MegaMek's are (Arrow IV 1/2/8, Clan 1/2/9). Screens say map
  sheets, record sheets print the numbers as MegaMekLab does, and no range
  bracket is read from them.
- Artillery is fired at a hex, never at a unit
  (`ComputeToHitIsImpossible.java:1113-1119`).
- A piece (Arrow IV, Long Tom, Sniper, Thumper) fires directly at 7 to 17 hexes
  (`:1183-1209`). It needs no sight of the hex. Its number is gunnery, +4 and
  the shooter's own modifiers, none for range and no bonus for the hex that
  cannot move (`ComputeToHit.java:1851-1952`). Woods and smoke in between count
  only when the shooter sees the hex.
- A cannon has ordinary ranges and modifiers, without the bonus for an immobile
  target (`ArtilleryCannonWeaponHandler.java`). Without sight of the hex it
  lobs its shell where a friend sees it, at +1 and with the spotter's
  penalties, as long-range missiles do. `ComputeToHitIsImpossible.java:1731`
  waives the spotter, but line 532 still refuses the blocked shot. With sight
  MegaMek lets the player ask for the lob too, which only costs +1; that is not
  offered here.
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
- Woods and ice take double; what stood on broken ice falls in before the blast
  reaches it (`TWGameManager.java:12153-12163`). A building takes triple in the
  hex that is hit and double next to it (`TWGameManager.java:32170-32195`); it
  shields nobody.
- All other fire of the phase goes first, so a unit shoots before it is hit.
- Firing artillery keeps the unit free to fire its other weapons. The hex is its
  target for the penalty of a second target.

## Indirect fire

- Beyond 17 hexes a piece or a cruise missile fires indirectly, up to its map
  sheets of 17 hexes; Oblique Artilleryman adds a tenth, rounded up
  (`ComputeToHitIsImpossible.java:1212-1235`, `ArtilleryRange.java`). A cruise
  missile has no direct fire.
- The number is gunnery, +7, the pilot's abilities and the unit's quirks. The
  house rule `core_artillery` makes it +4 (`CoreRulesArtillery.java`); homing
  rounds and cannons keep theirs. Heat,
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

## Artillery Support

The battle modifiers Artillery Support and Enemy Artillery give one side a
Thumper off the map with gunnery 4, one shell a turn and 6 in all. MegaMek
deploys such a gun as a unit off the board; here any unit of the side that may
fire calls the shell in with an artillery order. It is an indirect shot like any
other: number 11 before adjustment, on the map after the next turn's movement,
and corrected by whoever saw the last one land. The caller spends no heat or
ammunition and its skills do not count. The number of shells is ours. Each of
the eight sides has a rule for its battery (`SUPPORT_RULES`); no screen offers
those of side 3 and up yet.

## At units in the air

- A piece may name an enemy in the air over the hex, directly and only with
  sight. Infantry may do so too. At an aircraft there is no shortest range, the
  range is at most 17 hexes and leaves the altitude out, and altitude 8 is the
  limit; at a VTOL, WiGE or the like it is 7 to 17 hexes
  (`ComputeToHitIsImpossible.java:1183-1217, 1662-1677`).
- The number is gunnery, the shooter's movement, abilities and quirks, +3 (+4
  under `core_artillery`) and -2 for flak, with +1 for an aircraft at altitude 4
  to 6 and +2 above. Heat, damage, a second target and how the target flies do
  not count (`ComputeToHit.java:1884-1922`).
- The shell bursts at the target's hex and height; a miss drifts and bursts at
  the same height. At an aircraft it hits all aircraft in that one hex at that
  altitude and nothing else. At a VTOL it has the blast of a shell, downward
  too, and hits only what flies; woods and buildings at its level take damage
  (`AreaEffectHelper.java:479-535, 1122-1225`, `TWGameManager.java:32114`).
- MegaMek's cannon can name an aircraft as an ordinary gun does. Ours cannot.
- Without a unit named, a shell hits the ground and leaves aircraft alone.

## Homing rounds

- An Arrow IV fires homing rounds, and a Long Tom, Sniper or Thumper Copperhead
  rounds, from their own bins; the order says which
  rounds it takes. The number is always 4
  (`ArtilleryWeaponDistantHomingHandler.java`, `ComputeToHit.java`).
- The round follows an enemy unit that TAG marked this turn within 8 hexes of
  the aimed hex (`Compute.java:147`). Of several, MegaMek asks the player
  as the round lands (`ArtilleryWeaponDistantHomingHandler.java:369-476`); here
  the order may name one, and otherwise it is the nearest to the aimed hex. The
  computer names none. Without a mark the round does nothing, but it is spent.
- TAG has no phase of its own here and resolves first in the weapon phase, so
  homing rounds resolve in the weapon phase too, after TAG: the direct shot in
  the phase it is fired, the indirect one in the turn it lands.
- A hit does the full damage in one group, on the side that faces the gun; a
  Copperhead does 10 less than the gun's shell (15, 10 and 5).
  Everyone else in the aimed hex takes 5, a missed target there too, and woods 10.
- Homing rounds do not count for adjusted fire.
- Cluster rounds of the Arrow IV have the damage and the blast of the standard
  round and are drawn as such; only infantry outside a building takes them as in
  the open (`AreaEffectHelper.java:553-600, 885-900`).
- The computer fires TAG beside its guns while a friend has homing rounds, or one
  comes down this turn. Units with homing rounds choose last, and count a round
  by the odds of the mark, half of that when it lands later (`AITagMarks.ts`).
  These weights are ours.

## Special rounds

- The order names the round, and the gun draws it only from the bins that hold
  it (`rounds.ts`). Number, flight, drift and adjusted fire are those of a
  standard shell. At a unit in the air and from Artillery Support there are only
  standard shells.
- A FASCAM round lays conventional mines in the one hex where it lands, as
  strong as the gun's shell: 25, 20 and 15. They add to the mines there, up to 30. It hurts nobody and clears no mines
  (`ArtilleryWeaponDistantFireHandler.java:459-468`,
  `MinefieldManager.java:190-222`). MegaMek also has Arrow IV FASCAM rounds;
  the catalog does not.
- A smoke round, of a tube or an Arrow IV, lays heavy smoke over the hex where
  it lands and the six around it. It hurts nobody and clears no mines
  (`TWGameManager.java:7164-7195`). What the smoke does then is in
  `../hexFire.RULES.md`.
- A cluster round of a tube does 5 less than the standard shell, 20, 15 and 10,
  and 10, 5 and 1 in the next hex. Infantry outside a building takes it as in
  the open, whatever the ground (`AreaEffectHelper.java:573-592, 885-897`).
- A flechette round counts dice: 4 of the Long Tom, 2 of the Sniper, 1 of the
  Thumper, less 2, 1 and 1 in the next hex. A platoon takes them doubled, and
  then as from any blast. A wheeled or hover vehicle rolls for its motive system
  and takes nothing else. A support vehicle with a BAR under 5 takes their
  number as points, only in the hex that is hit. All other units and buildings
  take nothing; woods and ice take the number doubled
  (`AreaEffectHelper.java:593-673, 899-920`, `TWGameManager.java:32141`).
- The computer fires only standard and homing rounds.

## Mines

A shell that lands on a minefield clears it on 10 or more, after its damage
(`ArtilleryWeaponDistantFireHandler.java:534-540`, `Minefield.java:62`). Only
the hex it lands in counts. Homing rounds clear nothing, and neither do our
bombs: MegaMek's fuel-air bombs do, which do not exist here.

Limits. A flechette round spares support aircraft on the ground with a BAR under 5, and patchwork armor. Aircraft do not fire artillery. Nobody can aim at mines on purpose. Advanced scatter does not exist here.

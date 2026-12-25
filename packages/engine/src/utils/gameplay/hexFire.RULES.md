# Fire and smoke

The optional rule Starting Fires (`tacops_start_fire`, off by default,
`GameOptions.java:203`). `hexFire.ts` owns what burns and what the end of a turn
does; `unitsInFire.ts` owns the harm to units that keep no heat. MegaMek
`48fcb2f64a1b3f2d575707ce5653dad64927b587`.

- Woods, jungle, standing buildings, planted fields and heavy industrial hexes
  burn (`Hex.java:706-710`). Only woods, jungle and buildings can be lit on purpose
  (`ComputeToHitIsImpossible.java:1547-1560`).
- A hit meant to light a hex does it no damage and rolls 2d6: flamer 4, PPC and
  laser 7, other weapons 9; plasma and infernos always do
  (`WeaponType.java:898-917`). Building, jungle (+1), snow and weather change the number
  (`TWGameManager.java:11980-11998`, `PlanetaryConditions.java:457-490`).
- Of the arms of infantry and battle armor only a few light anything
  (`infantry/ignition.ts`).
- Infernos do 4 a missile to woods and light what is left
  (`TWGameManager.java:7458-7490`).
- With snow or ice on the woods or the building, a flamer or plasma weapon meant
  to light it first rolls 2d6: 8 or more melts them where snow lies, 10 or more
  where there is ice alone, and then nothing is lit. Infernos always melt them.
  Ground without water turns to mud, and what stood on ice over water falls in
  (`TWGameManager.java:11992-12015`, `:31498-31525`, `hexMelting.ts`).
- An inferno bomb sets any hex on fire, bare ground too, and that fire never
  goes out for want of fuel (`TWGameManager.java:32434-32438`,
  `FireProcessor.java:165-169`). The terrain keeps it as a fire of level 3. The
  bomb also melts snow and ice, with no roll and even without the rule Starting
  Fires (`:32439-32442`).
- A shot that misses a unit on the ground may light its hex: 3 or less on 2d6,
  then the weapon's number +2; not with a building or snow there
  (`WeaponHandler.java:538-551`).
- A hit meant to clear a hex with a building in it may light it by accident: 5
  or less on 2d6, then the weapon's number +2, and it clears nothing if it
  does. A strafing run takes this roll at every building it hits. A shot at the
  building itself lights nothing (`WeaponHandler.java:1869-1903, 1223-1231`).
- End of the turn (`FireProcessor.java:103-262`): smoke drifts and thins out,
  burning buildings lose 2, a fire with nothing left goes out, fires from
  earlier turns spread, every fire makes smoke in the three hexes downwind.
- The smoke of an artillery shell needs no Starting Fires. Each hex is a cloud of
  its own. It neither drifts nor thins out in the turn it lands, then as other
  smoke does, and is gone at the end of the third turn after
  (`TWGameManager.java:7164-7195`, `FireProcessor.java:540-565`).
- A fire heats a 'Mech in it by 5 from the turn after it was lit
  (`HeatResolver.java:253-270`).
- Walking out of a burning hex heats a 'Mech by 2; a jump only leaves the hex it
  started in (`fireCrossing.ts`, `MovePathHandler.java:3954-3990`). Intact
  heat-dissipating armor halves both this and the heat of standing in a fire.
- At the end of movement a vehicle, ProtoMech or infantry unit in a fire rolls 2d6; below 8
  the vehicle takes a critical on its front at -2 and the infantry is destroyed.
  A ProtoMech loses the location it rolls.
  It rolls as well for each burning hex it walked into.
  Fire-resistant battle armor is safe (`TWGameManager.java:17570-17690`).
  Edge rerolls that check once (`:17517-17535`); the roll that lights a hex
  takes none (`checkIgnition`, `:25401-25450`).

State. A fire and the smoke clouds over a hex are features of its terrain, so
`TerrainChanged` carries all of it; the wind's direction, one die rolled for the
first fire, rides on that event into `windDirection`.

Limits. The board records no building class, so the class is read from the
construction factor. No fuel tanks or woods that burn down.
Only shots melt snow and ice: a blast, a fire or an inferno bomb does not, nor
does a hot gun that lights a building by accident. The rolls for a walk through fire come at the
end of movement, not on the way. The computer keeps out of fires (`MoveAI.scoring.ts`) but lights
none.

# Fuel tanks

`fuelTankBlast.ts` damages the building, bridge or fuel tank of a hex and lets a
tank explode. MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`.

- A tank whose construction factor reaches 0 explodes at once
  (`TWGameManager.java:29085-29115`) with the strength the board gives it
  (`fuel_tank_magn`), and 10 less for each hex, out to a tenth of that many
  hexes, its own included (`:19774-19800`).
- Buildings, bridges and other tanks in range take the damage of their hex, so
  one tank may set off the next. Woods take it too (`:19830-19890`).
- Then each unit in range takes it once, friend or foe, in groups of 5 from the
  side of the blast; a platoon or squad all at once
  (`AreaEffectHelper.java:997-1040`). Aircraft in flight are above it.
- When the next hex toward the blast is higher than the unit's top, building
  included, the unit takes nothing on 9 or more (`:20093-20125`).

Limits. Only demolition charges, suicide implants and other explosions bring a
tank to explode. Fire cannot be aimed at one, and one that falls to shots its
cover took leaves rubble. A tank without a strength, from a board imported
before it was read, does not explode. A tank over several hexes explodes in the
hex that fell, not in its first one. The log does not tell of a shelter roll.

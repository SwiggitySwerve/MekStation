# Units in a building

`buildingShelter.ts` owns how a building shields the units inside it,
`buildingCollapse.ts` what harms them. MegaMek
`48fcb2f64a1b3f2d575707ce5653dad64927b587`. Only a building the board gives a
construction factor (CF) does any of this.

- A unit is inside when it stands wholly below the top floor
  (`Compute.java:6489`): a standing 'Mech in a level 1 building, or on the floor
  below the roof, only has cover (`WeaponHandler.java:1798-1807`).
- Each hit, or group of projectiles, on a unit inside is lowered by a tenth of
  the CF, rounded up, and the building takes that much
  (`IBuilding.java:325`, `WeaponHandler.java:1812-1827`). The CF is the one the
  phase began with. A shot that stays in one building from muzzle to target is
  not lowered. Punches, kicks, charges, jump jet attacks, hand weapons and a
  ProtoMech's frenzy are lowered too (`TWGameManager.java:12514`, `:16116`,
  `:13259`). A flamer set to heat is
  not, and plasma heat still lands when the damage is stopped.
- Infantry inside, platoon or battle armor, is no target from outside: shoot at
  the building (`sightOfShot`, `LosEffects.java:1168-1205` and `:1047-1049`,
  `ComputeToHitIsImpossible.java:520-523`, `BattleArmor.java:69`). A shooter wholly
  inside the same building may, if no hex of the line leaves it. The
  infantry is still seen (`LosEffects.java:933-939`): only the shot is
  stopped, so sight, spotting distance and hidden information do not change.
- Intended difference: a line between two hexes may be fired along when the
  hexes on both sides stay inside the building. Example: shooter and platoon two
  hexes apart along such a line, in a building that fills both end hexes and the
  two between them: the shot is allowed; with either of those two in the open it
  is refused. That is what MegaMek's comment states ("Infantry inside a building
  can only be targeted by units in the same building", `LosEffects.java:1200-1204`
  for a straight line, `:1296-1304` for a divided one). Its code refuses both
  cases, because the totals of the two sides lose the building when they are
  added up (`:275-276`, `:1424-1431`); we take that for a side effect. No rulebook
  page was checked for this case.
- An indirect shot follows the spotter's line (`ComputeToHit.java:405-477`): it
  needs a spotter inside, or a Narc beacon on the target. A TAG mark from
  outside or a mortar without a spotter does not serve. Fire at the hex or the
  building, artillery and bombs never ask. An Oblique Attacker outside gets no such shot
  at all, as MegaMek gives that pilot an empty line of sight
  (`ComputeToHit.java:412-414`, `ComputeToHitIsImpossible.java:521`).
- No unit inside, 'Mechs too, can be struck in melee from outside or from another
  building: no punch, kick, push, charge, hand weapon, club, trip, grapple or
  jump jet attack (`shelterFromMelee`, `PhysicalAttackAction.java:145-158`,
  `ChargeAttackAction.java:254-262`, `PushAttackAction.java:267-274`). From inside
  the same building they may, and a unit inside may strike out. Death from above
  reaches nobody inside, wherever it comes from (`DfaAttackAction.java:310-313`).
  Here a unit is inside when it stands below the roof, even if its head is out
  (`Compute.java:6450-6490`). MegaMek does not ask this of brushing off, nor of
  attacks within one hex: thrashing, gas, a frenzy, leg attacks and swarms
  (`BrushOffAttackAction.java:123-210`, `ThrashAttackAction.java:82-180`,
  `ProtoMekPhysicalAttackAction.java:116-202`,
  `ComputeToHitIsImpossible.java:1744-1774`). A unit locked in a grapple may
  always break free (`PhysicalAttackAction.java:142-145`,
  `BreakGrappleAttackAction.java:96-99`). Striking the building itself harms
  only the infantry inside. 'Mechs and vehicles there are hurt by shots, by melee
  from inside the same building, or when it falls.
- Orders, forecasts, the computer and the automatic simulator read the same
  checks. They are made again when a shot or blow resolves, an indirect shot from
  its bound spotter (`indirectShotReachesInside`), for an order left open in a
  battle saved before the rule. A blow asks the building where both units stood
  when it was declared (`withBuildingsAsDeclared`): MegaMek takes every to-hit
  before any blow lands (`TWGameManager.java:12233-12240`), so a target that an
  earlier push sent inside is still struck.
- An attack on the building itself, by fire or in melee, also reaches each infantry unit inside: 75,
  50, 25 and 0 percent for light, medium, heavy and hardened
  (`IBuilding.java:349-371`, `BuildingOccupantDamageHandler.java:88-200`). The
  class is that of the CF the building started the battle with.
- Inferno missiles that hit the building burn everyone in its hex
  (`buildingInfernos.ts`, `InfernoBuildingHexResolver.java`): each unit rolls a
  die for each missile and is struck on a 5 or 6. For conventional infantry
  inside, the share above is taken of the missiles that struck, rounded.
- A building that is gone at the end of a phase, shot down or burned down,
  falls on everyone in its hex: CF before, times floors above the unit, divided
  by 10 and rounded up; doubled for battle armor and mechanized infantry,
  tripled for other infantry (`BuildingCollapseHandler.java:309-478`).
- A bridge that is gone at the end of a phase falls the same way
  (`structureFall.ts`). A unit on it takes a tenth of its CF, rounded up, on the
  normal table, then falls: a 'Mech by the usual rules, 1 harder for its pilot
  after 20 points or more, a vehicle or infantry with damage from two levels up,
  each trooper of a squad half the levels, a platoon that many times 1 to 3 dice.
  Water below takes what neither floats nor swims. A ship under it takes the
  tenth times the levels between. Only charges and suicide implants damage a
  bridge, and one without a CF stands forever. Whoever falls does not land on a
  unit below, and a ground-effect craft just above the bridge stays up.
  A flyer below the deck is struck but does not fall, which MegaMek has it do.
- A 'Mech or vehicle that walks or drives into a building hex breaks through its
  wall and rolls (`movement/buildingWalls.ts`, `Entity.java:9703-9885`): 0, 1, 2
  or 5 more for light, medium, heavy and hardened, and more the further it has
  come. If it fails, it takes a tenth of the CF, rounded up, and moves on.
- Failed or not, the building loses a tenth of the unit's weight in tons, rounded
  up, and the infantry inside is harmed (`gameSessionBuildingEntry.ts`,
  `TWGameManager.java:28570-28700`). A ProtoMech does 1 point and rolls nothing.
  Infantry uses the door. A building left with nothing falls on the unit at once.
- A unit shoved into a building breaks the wall the same way
  (`breakWallsOfShoves`, `TWGameManager.java:9737-9771`), and still rolls for
  the shove. If the roof is two or more levels below where it came from, it falls
  onto the roof and breaks nothing. Shoved in melee, it brings the building down
  only at the end of the phase.
- A unit that skids into a building goes through the wall without a roll
  (`gameSessionSlideWall.ts`, `TWGameManager.java:5253-5335`). The building
  takes the damage of its charge, the unit a tenth of its own weight in one blow
  on the side that hits, and the infantry inside its share of the charge. A
  building still standing ends the skid inside; one left with nothing falls at
  once and the skid goes on over the rubble. If the unit charges another in
  there and hits, that unit is shielded as in any charge, and neither building
  nor slider takes the wall's damage. A flyer that sideslips into a building
  strikes it too, harms nobody inside and crashes in front of it
  (`AirborneVehicleCrashHandler.java:192-243`).
- Infantry in that building which has already moved also takes a fifth of the
  skidding unit's weight in one blow, as MegaMek's code does
  (`TWGameManager.java:5198-5222`). The comment there says the opposite: that
  infantry inside gets no such hit, only its share through the building.
- A roof that cannot carry the 'Mech that jumps onto it gives way without a
  roll: the building falls on those inside, and the 'Mech falls through all its
  floors (`gameSessionRoofLanding.ts`, `BuildingCollapseHandler.java:200-478`).
  A unit that skids onto such a roof goes down with it and slides no further
  (`TWGameManager.java:5345-5350`), a vehicle with the damage of a fall from
  that height. A roof does not count a fully amphibious vehicle, nor one that
  drops onto it from open ground two or more levels up: MegaMek compares heights
  above each hex's own ground and leaves such a unit, shoved or skidding, on the
  ground floor (`TWGameManager.java:24848-24865`).

Limits. A unit that skids into a building can hit a unit inside. MegaMek asks its
charge rule there too (`TWGameManager.java:5127-5156`), which allows no hit while
the skidding unit does not stand inside itself.
When the computer picks a move, or weighs lying prone, it still counts blows that
a building would keep out.
The board records no building armor and no hangar, fortress or gun
emplacement, so no armor and no damage scaling (`IBuilding.java:304-321`,
`TWGameManager.java:29040`). It records no basements,
and battles record no floor a unit stands on, so everyone but a flying vehicle
or a hovering AirMek is on the ground floor and nobody falls with the building. So a unit on a roof
counts as inside, as does a squad that flies above a one-story building, and no
melee from outside reaches them; in MegaMek it does (`Compute.java:6450-6490`). The rest of a building never follows its fallen hexes. A roof
is checked only when a unit jumps or skids onto it, against its own weight:
others on the roof do not count, a roof weakened later holds, and so does one a
vehicle is forced to land on. Shoved
infantry uses the door too. A fuel tank does
none of this but explode ([fuelTankBlast.RULES.md](fuelTankBlast.RULES.md)).
Everyone in the hex counts as on the ground floor for infernos too, so one on
the roof is struck as well, and partial cover keeps none of them off a 'Mech.
The damage a forecast shows and the computer counts is what the building lets
through (`shelterAbsorption`), with ATM salvos in groups of five; the computer
does not weigh it when it moves, and neither does Princess
(`BasicPathRanker.java:595-600`). In every kind of battle the computer shoots at
the building instead when that costs the infantry inside more than its best
volley costs anyone (`aiShelterFire.ts`, `Princess.java:3952-3975`). Next door a
'Mech also strikes it ([hexTarget.RULES.md](hexTarget.RULES.md)). It turns its torso, turrets,
arms and directional mounts for that shot as for any other
(`FireControl.java:3085-3155`). Each point off the building also
counts for its part of what the collapse would cost those inside now, so
the computer wears down a hardened building that lets nothing through, too.
Princess does not count that.
The computer weighs the walls on its way when it picks where to go
(`simulation/ai/AIWalls.ts`): the chance to fail, the damage and a building it
brings down on itself. Where its MP reach the same hex and facing round the
buildings, it goes that way (`LongestPathFinder.java:160-260`). It does not
count the infantry inside, and takes a building damaged earlier for the
class it is now.

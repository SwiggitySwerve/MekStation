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
  not lowered. Punches, kicks, charges, jump jet attacks and hand weapons are
  lowered too (`TWGameManager.java:12514`, `:16116`). A flamer set to heat is
  not, and plasma heat still lands when the damage is stopped.
- An attack on the building itself, by fire or in melee, also reaches each infantry unit inside: 75,
  50, 25 and 0 percent for light, medium, heavy and hardened
  (`IBuilding.java:349-371`, `BuildingOccupantDamageHandler.java:88-200`). The
  class is that of the CF the building started the battle with.
- A building that is gone at the end of a phase, shot down or burned down,
  falls on everyone in its hex: CF before, times floors above the unit, divided
  by 10 and rounded up; doubled for battle armor and mechanized infantry,
  tripled for other infantry (`BuildingCollapseHandler.java:309-478`).

Limits. The board records no building armor and no hangar, fortress or gun
emplacement, so no armor and no damage scaling (`IBuilding.java:304-321`,
`TWGameManager.java:29040`). It records no basements,
and battles record no floor a unit stands on, so everyone but a flying vehicle
or a hovering AirMek is on the ground floor and nobody falls with the building. The rest of a building never follows its fallen hexes, and a weakened
floor is not checked against the weight on it. Fuel tanks do none of this.
Inferno rounds do not reach infantry inside. The damage a forecast shows and the
computer counts is what the building lets through (`shelterAbsorption`), with
ATM salvos in groups of five; the computer does not weigh it when it moves. In a
battle and a quick simulation the computer shoots at the building instead when
that costs the infantry inside more than its best volley costs anyone
(`aiShelterFire.ts`); it does not turn its torso for that shot, nor count a
collapse. Campaign battles and the simulation runner have no shots at a hex.

# Shooting at a hex

`hexTarget.ts` owns what of a hex can be targeted, its to-hit and what the
damage does. MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`.

- A hex with woods, jungle, ice or with a building can be targeted (`Targetable.java:48-50`).
- The target is immobile, -4 (`HexTarget.java:147-150`). Its own woods and
  smoke add nothing (`Compute.java:3184-3260`); woods and smoke in between do.
  In a heavy industrial zone the shot is 1 harder (`Compute.java:3309-3311`).
- A building next to the attacker is hit without a roll
  (`ComputeToHit.java:1100-1110`).
- Without sight of the hex a launcher that fires indirectly lobs its missiles if
  a friend sees it: 1 harder, plus the spotter's movement and attacks, and
  what lies between counts from the spotter (`ComputeToHit.java:359-477`,
  `:1661-1720`). A multi-missile launcher takes long-range missiles.
- Woods clearing, or an adjacent building: every missile and pellet lands, with
  no cluster roll (`WeaponHandler.java:1933-1939`).
- Woods: damage adds up in the terrain factor, light 50 and heavy 90;
  jungle 60, 100 and 130 (`Terrains.java:591-606`). At 90 or less they are at
  most heavy, at 50 or less light; at 0 the hex is rough
  (`TWGameManager.java:12079-12150`).
- Ice: factor 40 (`Terrains.java:618-620`), cleared the same way; infantry
  cannot (`TWGameManager.java:12154-12163`). When it is gone over water without
  a bridge, 'Mechs fall to the bottom and everything that neither floats nor
  flies is lost; a ProtoMech sinks unhurt (`TWGameManager.java:31469-31493`,
  `iceBreak.ts`).
- Plasma does twice its damage to woods and buildings: a rifle 10 + 2d6, a
  cannon 3d6, doubled (`PlasmaRifleHandler.java:224-273`,
  `PlasmaCannonHandler.java:306-368`).
- Building: the construction factor drops and the building is rubble at 0, by the
  rule of [damageable cover](damageableCover.RULES.md).
- Infantry and battle armor cannot clear woods
  (`ComputeToHitIsImpossible.java:439-445`). At a building next door every
  trooper hits (`InfantryWeaponHandler.java:112-115`, `WeaponHandler.java:578`).
- A 'Mech can strike a building next door with a punch, kick, hand weapon, tool
  or club, or with both fists (`buildingStrike.ts`). It always hits and does the attack's full
  damage; a tool adds dice (`TWGameManager.java:29626-29645`). Elevation, arcs
  and a limb whose weapons fire count as against a unit, so a standing 'Mech
  cannot punch a one-story building.
- A strike is ordered with the unit's fire at the building and lands in the
  melee phase. It is the unit's one melee attack of the turn: none can be
  ordered after an early melee attack or a dodge. MegaMek orders it
  in the melee phase; here that phase opens only for units next to an enemy.

- The weapons left may shoot at other targets; the first one shot at is the
  primary target, hex or unit (`Compute.java:2648-2785`). After that shot
  neither the torso nor a turret turns.

With Starting Fires a hex can also be lit: [hexFire.RULES.md](hexFire.RULES.md).

What the building does for the units inside it, and to them:
[buildingOccupants.RULES.md](buildingOccupants.RULES.md).

- No charge or death from above at a building: MegaMek refuses every target that
  is not a unit (`ChargeAttackAction.java:127`, `DfaAttackAction.java:241`).
- The computer strikes a building next door for the infantry in it, with its
  shots at that building or alone (`PhysicalCalculator.java:319-322`,
  `aiShelterFire.ts`), but not where its own shots should bring it down first.

Limits. The computer strikes no building while an enemy stands next door in the
open, where MegaMek takes the blow that does more. No magma clearing, building armour or
damage scaling, or fuel tanks. Ice breaks under shots, and under a unit that
moves or lands on it (`gameSessionIceStep.ts`), but not from a blast. Hot guns
melt it: [hexFire.RULES.md](hexFire.RULES.md). Ultra heavy woods do not exist here, but
ultra heavy jungle does (`foliage.ts`). A shot at a
hex has no chosen fire mode: an MML that sees the hex picks its own rounds, and
a mortar that sees it cannot lob its shells. An aircraft
shoots at a hex only in a strafing run or with bombs. A strike ends the unit's fire. Artillery at a hex has its own rules:
[artillery](artillery/RULES.md).

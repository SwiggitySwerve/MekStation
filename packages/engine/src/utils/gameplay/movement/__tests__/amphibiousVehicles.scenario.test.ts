/**
 * Vehicles built for water, from the catalog (MegaMek 48fcb2f64): which may
 * drive into it (Tank.java:811-900), and which float on it
 * (Entity.java:2883-2900).
 */
import { catalogBattle } from '@/engine/__tests__/catalogBattle';
import { weaponOptions } from '@/lib/battle-session/soloBattleWeaponForecast';
import { GameEventType, GamePhase, MovementType } from '@/types/gameplay';
import { unitSightLevel } from '@/utils/gameplay/movement/stacking';

const HUNTER = 'vehicles/Hunter Light Support Tank (Amphibious)';
const APC = 'vehicles/MHI Amphibious APC';
const SEALED = 'vehicles/Goblin Infantry Support Vehicle (Sealed)';
const LIMITED = 'vehicles/MHI Defense AA Tank';
const PLAIN = 'vehicles/Vedette Medium Tank';
/** Sealed, but it has no engine. */
const TRAILER = 'vehicles/Galaport Ground Trailer';

/** One hex straight ahead, into water. */
function drive(unit: string) {
  const scout = catalogBattle(unit, 10);
  const { q, r } =
    scout.session.getSession().currentState.units.attacker.position;
  const water = { q, r: r - 1 };
  const { session, attacker } = catalogBattle(unit, 10, undefined, [], {
    water: [water],
  });
  while (session.getSession().currentState.phase !== GamePhase.Movement)
    session.advancePhase();
  const { facing } = session.getSession().currentState.units.attacker;
  const from = session.getSession().events.length;
  session.applyMovement('attacker', water, facing, MovementType.Walk);
  const events = session.getSession().events.slice(from);
  return {
    capability: attacker.waterCapability,
    unit: session.getSession().currentState.units.attacker,
    entered: events.some(({ type }) => type === GameEventType.MovementDeclared),
    water,
  };
}

it.each([
  ['fully amphibious on tracks', HUNTER, 0],
  ['fully amphibious on wheels', APC, 0],
  ['sealed, with an engine that needs no air', SEALED, undefined],
])('a vehicle that is %s enters water', (_name, unit, level) => {
  const drove = drive(unit);
  expect(drove.entered).toBe(true);
  expect(drove.unit.position).toEqual(drove.water);
  // Amphibious ones float; the sealed one is on the bottom.
  expect(unitSightLevel(drove.unit)?.heldLevel).toBe(level);
});

it.each([
  ['without any gear for it', PLAIN],
  ['of limited amphibious build, which only pays less', LIMITED],
])('a tank %s stays out of water', (_name, unit) => {
  const drove = drive(unit);
  expect(drove.entered).toBe(false);
  expect(unitSightLevel(drove.unit)?.heldLevel).toBeUndefined();
});

it('knows which gear a unit brings', () => {
  expect(drive(LIMITED).capability).toMatchObject({ limitedAmphibious: true });
  expect(drive(SEALED).capability).toMatchObject({ sealedDrive: true });
  expect(drive(TRAILER).capability).toBeUndefined();
});

it.each([
  ['an amphibious tank', HUNTER],
  ['a hovercraft', 'vehicles/Pegasus Scout Hover Tank'],
])('%s on deep water can be shot at', (_name, target) => {
  const { position } = catalogBattle(PLAIN, 10, target).session.getSession()
    .currentState.units.target;
  const battle = catalogBattle(PLAIN, 10, target, [], {
    water: [{ ...position, depth: 2 }],
  });
  const { session, attacker } = battle;
  const gun = attacker.weapons.find(({ id }) => /ac-5|autocannon/.test(id))!;
  expect(session.getSession().currentState.units.target.position).toEqual(
    position,
  );
  expect(
    weaponOptions(
      session.getSession(),
      session.getGrid(),
      { id: 'attacker', weapons: attacker.weapons },
      'target',
    ).find(({ id }) => id === gun.id)?.available,
  ).toBe(true);
  const { events } = battle.fire([gun.id], [6, 6]);
  expect(events.map(({ type }) => type)).toContain(
    GameEventType.AttackResolved,
  );
});

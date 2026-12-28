/**
 * The unofficial guns on an aircraft in flight: each reaches as far as its
 * class says (MegaMek 48fcb2f64 ISGAC2.java:78-82, ISAC10i.java:75-78,
 * ISAC15.java:76-78, ISTHBLB20XAC.java:71-74, WeaponType.java:829-834), a
 * cluster round lands its attack value.
 */
import type {
  IAttackDeclaredPayload,
  IAttackInvalidPayload,
  IDamageAppliedPayload,
} from '@/types/gameplay';

import { Facing, GameEventType, GamePhase, GameSide } from '@/types/gameplay';

import { GameEngine } from '../GameEngine';
import { having, withUnit } from './aircraftScenario.test-helpers';
import {
  adapted,
  catalogBattle,
  pilot,
  readCatalogUnit,
} from './catalogBattle';
import { of } from './catalogSupport.test-helpers';

const STUKA = 'aerospace/Stuka STU-K5';

/** A Stuka carrying only this gun and one bin of these rounds. */
const fighter = (id: string, name: string, bin: string) =>
  ({
    ...readCatalogUnit(STUKA),
    equipment: [
      { id, name, location: 'NOSE' },
      { id: bin, name: bin, location: 'FUSELAGE' },
    ],
  }) as unknown as ReturnType<typeof readCatalogUnit>;

/**
 * The range modifier of a shot at another aircraft `range` away, or why it
 * cannot be taken. Each step of range is 16 hexes or one altitude, and half
 * the steps are altitude, as no shot may be steeper.
 */
function shotAt(range: number, attacker: ReturnType<typeof fighter>) {
  const height = (range - 1) / 2;
  const session = new GameEngine({
    seed: 5,
    mapRadius: 36,
  }).createInteractiveSession(
    [adapted(attacker, GameSide.Player, 'attacker')],
    [adapted(STUKA, GameSide.Opponent, 'target')],
    [pilot('attacker', GameSide.Player), pilot('target', GameSide.Opponent)],
  );
  while (session.getState().phase !== GamePhase.WeaponAttack)
    session.advancePhase();
  const held = session as unknown as {
    session: ReturnType<typeof session.getSession>;
  };
  for (const [id, r, facing, altitude] of [
    ['attacker', 32, Facing.North, 1],
    ['target', 32 - 16 * (height + 1), Facing.South, 1 + height],
  ] as const) {
    const position = { q: 0, r };
    const flight = {
      path: [position],
      facings: [facing],
      straightHexes: 0,
      thrust: 0,
      thrustInOneHex: 0,
      descent: 0,
    };
    const unit = held.session.currentState.units[id]!;
    held.session = withUnit(held.session, {
      ...having(unit, { altitude, offMap: false, flight }),
      position,
      facing,
    });
  }
  const [gun] = session.getUnitWeapons('attacker');
  session.applyAttack('attacker', 'target', [gun.id]);
  const { events } = session.getSession();
  const [declared] = of<IAttackDeclaredPayload>(
    events,
    GameEventType.AttackDeclared,
  );
  if (!declared)
    return of<IAttackInvalidPayload>(events, GameEventType.AttackInvalid)[0]
      .reason;
  return declared.modifiers
    .filter(({ name, source }) => /range/i.test(`${source} ${name}`))
    .reduce((sum, { value }) => sum + value, 0);
}

it.each([
  [15, 4, 'gac-2', 'GAC/2', 'IS Ammo GAC/2'],
  [15, 4, 'gac-8', 'GAC/8', 'IS Ammo GAC/8'],
  [23, 'OutOfRange', 'gac-8', 'GAC/8', 'IS Ammo GAC/8'],
  [15, 4, 'ac-10i', 'ISAutocannon10i', 'IS Ammo AC/10i'],
  [7, 2, 'ac-15', 'Autocannon/15', 'IS Ammo AC/15'],
  [15, 'OutOfRange', 'ac-15', 'Autocannon/15', 'IS Ammo AC/15'],
  [7, 'OutOfRange', 'lb-20-x-ac-thb', 'ISTHBLBXAC20', 'IS LB 20-X Ammo (THB)'],
])('at range %i a shot costs %s with a %s', (range, cost, id, name, bin) => {
  expect(shotAt(range, fighter(id, name, bin))).toBe(cost);
});

it('lands the cluster value of an LB 20-X (THB) in groups of five', () => {
  const bin = 'IS LB 20-X Cluster Ammo (THB)';
  const battle = catalogBattle(
    fighter('lb-20-x-ac-thb', 'ISTHBLBXAC20', bin),
    18,
    STUKA,
  );
  const { events } = battle.fire([battle.attacker.weapons[0].id], [6, 6, 4, 4]);
  expect(
    of<IDamageAppliedPayload>(events, GameEventType.DamageApplied).map(
      ({ damage }) => damage,
    ),
  ).toEqual([5, 5, 2]);
});

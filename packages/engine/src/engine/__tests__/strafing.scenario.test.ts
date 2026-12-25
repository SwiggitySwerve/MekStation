/**
 * A strafing run over a ground battle (MegaMek 48fcb2f64,
 * FiringDisplay.java:1480-1560, ComputeAeroAttackerToHitMods.java:253-262,
 * ComputeToHitIsImpossible.java:972-1021, WeaponHandler.java:2075-2079). The
 * fighter flies north through q 0 from r 8 to r -8, the 'Mechs stand under it.
 */
import type {
  IAttackDeclaredPayload,
  IHeatPayload,
  IHexAttackDeclaredPayload,
  IHexAttackResolvedPayload,
  IHexCoordinate,
  ITerrainChangedPayload,
} from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';
import { diceRollerFromD6 } from '@/utils/gameplay/diceTypes';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSession';
import { resolveHexAttacks } from '@/utils/gameplay/hexAttackResolution';
import { START_FIRES } from '@/utils/gameplay/hexFireId';

import type { InteractiveSession } from '../InteractiveSession';

import { planStrafe } from '../InteractiveSession.strafing';
import { fighter, overflown } from './strafing.test-helpers';

const laserIds = (aft: boolean) =>
  fighter.weapons
    .filter(
      ({ name, location }) =>
        /laser/i.test(name) && /aft/i.test(location ?? '') === aft,
    )
    .map(({ id }) => id);
const lasers = laserIds(false);
const missile = fighter.weapons.find(({ name }) => /lrm|srm/i.test(name));

const run = (from: number, to: number): IHexCoordinate[] =>
  Array.from({ length: from - to + 1 }, (_, i) => ({ q: 0, r: from - i }));

const order = (hexes: readonly IHexCoordinate[], weaponIds = lasers) => ({
  attackerId: 'fighter',
  hexes,
  weaponIds,
});

const plan = (session: InteractiveSession, given: ReturnType<typeof order>) =>
  planStrafe({
    ...given,
    session: session.getSession(),
    grid: session.getGrid(),
    weaponsByUnit: new Map([['fighter', session.getUnitWeapons('fighter')]]),
  });

const aircraft = (session: InteractiveSession) => {
  const state = session.getState().units.fighter?.combatState;
  if (state?.kind !== 'aero') throw new Error('No aircraft');
  return state.state;
};

it('fires every chosen weapon at friend and foe in the run, and at nobody else', () => {
  const session = overflown(3);
  session.strafe(order(run(1, -3)));

  const shots = session
    .getSession()
    .events.filter(({ type }) => type === GameEventType.AttackDeclared)
    .map(({ payload }) => payload as IAttackDeclaredPayload);
  expect(shots.map(({ targetId }) => targetId)).toEqual(['foe', 'friend']);
  for (const shot of shots) {
    expect(shot.weapons).toEqual(lasers);
    expect(shot.strafing).toBe(true);
    // Gunnery 4 and +4; the targets stand still and are at short range.
    expect(shot.toHitNumber).toBe(8);
  }
});

it('heats the aircraft once and costs it no altitude', () => {
  const heatOfRun = (hexes: readonly IHexCoordinate[]) => {
    const session = overflown(3);
    // One gun keeps it cool enough to stay in control.
    session.strafe(order(hexes, lasers.slice(0, 1)));
    for (let step = 0; step < 6 && session.getState().turn === 1; step++)
      session.advancePhase();
    expect(aircraft(session).altitude).toBe(3);
    const log = session.getSession();
    // The log alone gives the same aircraft back.
    const { units } = hydrateGameSessionFromEvents(
      log.id,
      log.events,
    ).currentState;
    expect(units.fighter?.combatState).toEqual(
      log.currentState.units.fighter?.combatState,
    );
    return log.events
      .filter(({ type }) => type === GameEventType.HeatGenerated)
      .map(({ payload }) => payload as IHeatPayload)
      .filter(
        ({ unitId, source }) => unitId === 'fighter' && source === 'firing',
      )
      .reduce((sum, { amount }) => sum + amount, 0);
  };
  const one = heatOfRun(run(0, 0));
  expect(one).toBeGreaterThan(0);
  expect(heatOfRun(run(1, -3))).toBe(one);
});

/** Heavy woods two hexes south of the foe, a building one hex south of it. */
function overLand(altitude: number, raised = 0) {
  const session = overflown(altitude);
  const { hexes } = session.getGrid();
  const land = (r: number, terrain: string, elevation = 0) => {
    const hex = hexes.get(`0,${r}`);
    if (!hex) throw new Error('No hex');
    (hexes as Map<string, typeof hex>).set(`0,${r}`, {
      ...hex,
      terrain,
      elevation,
    });
  };
  land(3, 'clear', raised);
  land(2, 'heavy_woods');
  land(
    1,
    JSON.stringify([
      { type: 'building', level: 1, buildingId: 'b', constructionFactor: 40 },
    ]),
  );
  return session;
}

it('fires at the woods and the building in the run', () => {
  const session = overLand(3);
  const planned = plan(session, order(run(2, 0)));
  if (!planned.ok) throw new Error(planned.reason);
  expect(planned.shots.map(({ targetId }) => targetId)).toEqual(['foe']);
  expect(planned.terrain.map(({ targetKind }) => targetKind)).toEqual([
    'woods',
    'building',
  ]);
  for (const { weaponAttacks } of planned.terrain) {
    expect(weaponAttacks.map(({ weaponId }) => weaponId)).toEqual(lasers);
    // Gunnery 4, +4 for the run and -4 for a hex, and no sure hit.
    expect(weaponAttacks[0]?.toHitNumber).toBe(4);
  }
});

it('harms them and heats the aircraft once', () => {
  const session = overLand(3);
  session.strafe(order(run(2, 1), lasers.slice(0, 1)));
  for (let step = 0; step < 6 && session.getState().turn === 1; step++)
    session.advancePhase();
  const { events, id, currentState } = session.getSession();
  const of = <Payload>(wanted: GameEventType) =>
    events
      .filter(({ type }) => type === wanted)
      .map(({ payload }) => payload as Payload);
  expect(
    of<IHexAttackDeclaredPayload>(GameEventType.HexAttackDeclared),
  ).toHaveLength(2);
  const hits = of<IHexAttackResolvedPayload>(
    GameEventType.HexAttackResolved,
  ).filter(({ hit }) => hit);
  expect(hits.length).toBeGreaterThan(0);
  expect(of<ITerrainChangedPayload>(GameEventType.TerrainChanged)).toHaveLength(
    hits.length,
  );
  const [gun] = lasers;
  const heat = fighter.weapons.find((weapon) => weapon.id === gun)?.heat;
  expect(
    of<IHeatPayload>(GameEventType.HeatGenerated)
      .filter(
        ({ unitId, source }) => unitId === 'fighter' && source === 'firing',
      )
      .map(({ amount }) => amount),
  ).toEqual([heat]);
  // A run costs no altitude, and the log alone gives the aircraft back.
  expect(aircraft(session).altitude).toBe(3);
  expect(
    hydrateGameSessionFromEvents(id, events).currentState.units.fighter
      ?.combatState,
  ).toEqual(currentState.units.fighter?.combatState);
});

it.each([
  [[], [], 'the building'],
  [[START_FIRES], [2, 3, 5, 5], 'the building, and lights its hex'],
])('with the rules %j a hit on a building', (optionalRules, dice) => {
  const session = overLand(3);
  const planned = plan(session, order(run(1, 1), lasers.slice(0, 1)));
  if (!planned.ok) throw new Error(planned.reason);
  // The laser hits; then come the accident and the ignition, 7 + 2 + 0 here.
  const queue = [6, 6, ...dice];
  const d6 = jest.fn(() => {
    const die = queue.shift();
    if (die === undefined) throw new Error('Unexpected die');
    return die;
  });
  const { events } = resolveHexAttacks(
    {
      ...planned.session,
      config: { ...planned.session.config, optionalRules },
    },
    diceRollerFromD6(d6),
    session.getGrid(),
  );
  expect(queue).toEqual([]);
  expect(
    events
      .filter(({ type }) => type === GameEventType.TerrainChanged)
      .map(({ payload }) => (payload as ITerrainChangedPayload).reason),
  ).toEqual(dice.length ? ['weapons_fire', 'fire'] : ['weapons_fire']);
});

it('misses woods behind higher ground at altitude 1', () => {
  const kinds = (raised: number) => {
    const planned = plan(overLand(1, raised), order(run(2, 1)));
    return planned.ok && planned.terrain.map(({ targetKind }) => targetKind);
  };
  expect(kinds(2)).toEqual(['woods', 'building']);
  expect(kinds(3)).toEqual(['building']);
});

it('is harder next to the ground', () => {
  const session = overflown(1);
  const planned = plan(session, order(run(0, 0)));
  // Gunnery 4, +4 for the run and +2 for altitude 1.
  expect(planned.ok && planned.shots[0]?.toHitNumber).toBe(10);
});

it.each([
  [4, run(0, 0), lasers, /altitude 3/],
  [3, run(1, -4), lasers, /up to 5 hexes/],
  [3, [{ q: 1, r: 0 }], lasers, /flew over/],
  [
    3,
    [
      { q: 0, r: 0 },
      { q: 0, r: -2 },
    ],
    lasers,
    /in a line/,
  ],
  [3, run(5, 4), lasers, /No unit/],
  [3, run(0, 0), [], /No weapon/],
  [3, run(0, 0), laserIds(true), /front arc/],
  [3, run(0, 0), missile ? [missile.id] : [], /without ammunition/],
] as const)(
  'at altitude %i refuses a run that breaks a rule',
  (altitude, hexes, weaponIds, reason) => {
    const session = overflown(altitude);
    const given = order(hexes, [...weaponIds]);
    const planned = plan(session, given);
    expect(planned.ok ? 'accepted' : planned.reason).toMatch(reason);
    expect(() => session.strafe(given)).toThrow(reason);
  },
);

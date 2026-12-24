/**
 * A strafing run over a ground battle (MegaMek 48fcb2f64,
 * FiringDisplay.java:1480-1560, ComputeAeroAttackerToHitMods.java:253-262,
 * ComputeToHitIsImpossible.java:972-1021, WeaponHandler.java:2075-2079). The
 * fighter flies north through q 0 from r 8 to r -8, the 'Mechs stand under it.
 */
import type {
  IAttackDeclaredPayload,
  IHeatPayload,
  IHexCoordinate,
} from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSession';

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

/** An aircraft drops bombs on the ground it flew over (MegaMek 48fcb2f64). */
import type {
  IBombLoad,
  IDamageAppliedPayload,
  IGameEvent,
  IGameSession,
  IHexAttackResolvedPayload,
  IHexCoordinate,
} from '@/types/gameplay';
import type { DiceRoller } from '@/utils/gameplay/diceTypes';

import { loadReplayLibraryNdjson } from '@/lib/events/replay/ReplayLibraryLoadPipeline';
import { GameEventType, GamePhase } from '@/types/gameplay';
import {
  declareBombing,
  planBombing,
  type IBombOrder,
} from '@/utils/gameplay/bombAttack';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSessionCore';
import { stampFoldRevision } from '@/utils/gameplay/gameState/foldRevision';
import { resolveHexAttacks } from '@/utils/gameplay/hexAttackResolution';

import type { InteractiveSession } from '../InteractiveSession';

import { overflown } from './strafing.test-helpers';

const FOE = { q: 0, r: 0 };
const PLACES = { foe: FOE, friend: { q: 1, r: 0 }, far: { q: 0, r: -7 } };
const LOAD = { he: 3, cluster: 2 };

const armed = (altitude: number, foe?: string) =>
  overflown(altitude, PLACES, { bombs: LOAD, foe });

const order = (
  bombing: IBombOrder['bombing'],
  ...drops: readonly (Partial<IBombLoad> & { readonly hex: IHexCoordinate })[]
): IBombOrder => ({
  attackerId: 'fighter',
  bombing,
  drops: drops.map((drop) => ({ he: 0, cluster: 0, ...drop })),
});

/** Dice in the order they are rolled; a single die takes a pair's first. */
const dice =
  (...rolls: readonly (readonly [number, number])[]): DiceRoller =>
  () => {
    const [a, b] = rolls[0] ?? [3, 4];
    rolls = rolls.slice(1);
    return {
      dice: [a, b],
      total: a + b,
      isSnakeEyes: a + b === 2,
      isBoxcars: a + b === 12,
    };
  };

const resolved = (
  battle: InteractiveSession,
  given: IBombOrder,
  ...rolls: readonly (readonly [number, number])[]
): IGameSession =>
  resolveHexAttacks(
    declareBombing(battle.getSession(), given),
    dice(...rolls),
    battle.getGrid(),
  );

const harm = (events: readonly IGameEvent[]) =>
  events
    .filter(({ type }) => type === GameEventType.DamageApplied)
    .map(({ payload }) => payload as IDamageAppliedPayload);

const harmTo = (events: readonly IGameEvent[], unitId: string) =>
  harm(events)
    .filter((each) => each.unitId === unitId)
    .reduce((sum, { damage }) => sum + damage, 0);

const drops = ({ events }: IGameSession) =>
  events
    .filter(({ type }) => type === GameEventType.HexAttackResolved)
    .map(({ payload }) => payload as IHexAttackResolvedPayload);

const aircraft = (session: IGameSession) => {
  const state = session.currentState.units.fighter?.combatState;
  if (state?.kind !== 'aero') throw new Error('No fighter');
  return state.state;
};

const refusal = (battle: InteractiveSession, given: IBombOrder) => {
  const plan = planBombing(battle.getSession(), given);
  return plan.ok ? plan.toHitNumber : plan.reason;
};

it('rolls against 2 more for a dive and the altitude from level flight', () => {
  const battle = armed(4);
  const he = { hex: FOE, he: 1 };
  expect(refusal(battle, order('dive-bomb', he))).toBe(6);
  expect(refusal(battle, order('altitude-bomb', he))).toBe(10);
});

it('refuses what the rules forbid', () => {
  const he = (r: number, count = 1) => ({ hex: { q: 0, r }, he: count });
  const low = armed(2);
  expect(refusal(low, order('dive-bomb', he(0)))).toMatch(/altitude 3 to 5/);
  expect(refusal(low, order('altitude-bomb', he(0)))).toBe(8);

  const battle = armed(4);
  expect(refusal(battle, order('dive-bomb', he(0), he(1)))).toMatch(/one hex/);
  expect(refusal(battle, order('altitude-bomb', he(0), he(1)))).toBe(10);
  expect(refusal(battle, order('altitude-bomb', he(0), he(2)))).toMatch(
    /next to each other/,
  );
  expect(refusal(battle, order('altitude-bomb', he(0), he(0)))).toMatch(
    /already/,
  );
  expect(refusal(battle, order('dive-bomb', he(0, 4)))).toMatch(/that many/);
  expect(refusal(battle, order('dive-bomb'))).toMatch(/No bomb/);
  expect(
    refusal(battle, order('dive-bomb', { hex: { q: 3, r: 0 }, he: 1 })),
  ).toMatch(/not flown over/);
  expect(refusal(overflown(4, PLACES), order('dive-bomb', he(0)))).toBe(
    'It has no bombs',
  );
});

it('deals an HE bomb to its hex and a cluster bomb around it, friends too', () => {
  const he = resolved(armed(4), order('dive-bomb', { hex: FOE, he: 1 }));
  expect(harmTo(he.events, 'foe')).toBe(10);
  expect(harmTo(he.events, 'friend')).toBe(0);

  const cluster = resolved(
    armed(4),
    order('dive-bomb', { hex: FOE, cluster: 1 }),
  );
  expect(harmTo(cluster.events, 'foe')).toBe(5);
  expect(harmTo(cluster.events, 'friend')).toBe(5);
  expect(harmTo(cluster.events, 'fighter')).toBe(0);
});

it('strikes the back of a unit on a die of 4 or more', () => {
  const given = order('dive-bomb', { hex: FOE, he: 1 });
  const places = (side: number) =>
    harm(resolved(armed(4), given, [3, 4], [side, 1]).events).map(
      ({ location }) => location,
    );
  expect(places(3)).toHaveLength(2);
  expect(places(3).filter((it) => it.endsWith('_rear'))).toEqual([]);
  expect(places(4)).toHaveLength(2);
  expect(places(4).every((it) => it.endsWith('_rear'))).toBe(true);
});

it('lets a missed bomb drift as far as its roll fell short', () => {
  const dive = resolved(
    armed(4),
    order('dive-bomb', { hex: FOE, he: 1 }),
    [2, 2],
    [2, 1],
  );
  // Two short of 6, to the northeast.
  expect(drops(dive)).toEqual([
    expect.objectContaining({ hit: false, landed: { q: 2, r: -2 } }),
  ]);
  expect(harmTo(dive.events, 'foe')).toBe(0);

  const level = resolved(
    armed(4),
    order('altitude-bomb', { hex: FOE, he: 1 }),
    [1, 2],
    [3, 1],
  );
  // Seven short of 10, straight ahead, on the unit there.
  expect(drops(level)[0]?.landed).toEqual({ q: 0, r: -7 });
  expect(harmTo(level.events, 'far')).toBe(10);
});

it('loses a bomb that drifts off the map', () => {
  const lost = resolved(
    armed(5),
    order('altitude-bomb', { hex: FOE, he: 1 }),
    [1, 1],
    [3, 1],
  );
  expect(drops(lost)[0]).toMatchObject({ hit: false, damage: 0 });
  expect(drops(lost)[0]).not.toHaveProperty('landed');
  expect(harm(lost.events)).toEqual([]);
});

it('rolls for each bomb, spends it and takes two altitude for a dive', () => {
  const battle = armed(4);
  battle.bomb(order('dive-bomb', { hex: FOE, he: 2, cluster: 1 }));
  for (let step = 0; battle.getState().phase !== GamePhase.Heat; step++) {
    if (step > 10) throw new Error('Never reached heat');
    battle.advancePhase();
  }
  const session = battle.getSession();
  expect(drops(session)).toHaveLength(3);
  expect(aircraft(session).bombs).toEqual({ he: 1, cluster: 1 });
  expect(aircraft(session).altitude).toBe(2);
  const stored = session.events.map((event) => JSON.stringify(event));
  expect(loadReplayLibraryNdjson(stored.join('\n'), 'bombs').kind).toBe(
    'loaded',
  );
  expect(
    hydrateGameSessionFromEvents(session.id, session.events).currentState.units
      .fighter?.combatState,
  ).toEqual(session.currentState.units.fighter?.combatState);
});

it('harms every trooper of a squad and twice as many of a platoon', () => {
  const he = order('dive-bomb', { hex: FOE, he: 1 });
  const squad = resolved(
    armed(4, 'battlearmor/Achileus Light Battle Armor [David](Sqd4)'),
    he,
  );
  expect(harm(squad.events).filter((it) => it.unitId === 'foe')).toHaveLength(
    4,
  );

  const platoon = resolved(
    armed(4, 'infantry/bandit-motorized-point-rifle'),
    he,
  );
  // 10 points, doubled for the blast and again on open ground.
  expect(harmTo(platoon.events, 'foe')).toBeGreaterThan(20);
});

it('goes off at the level of an enemy over a building', () => {
  // A VTOL over a building of two levels.
  const battle = armed(4, 'vehicles/Balac Strike VTOL');
  const start = declareBombing(
    battle.getSession(),
    order('dive-bomb', { hex: FOE, he: 1 }),
  );
  const { foe } = start.currentState.units;
  const grid = battle.getGrid();
  const tile = grid.hexes.get('0,0');
  if (foe?.combatState?.kind !== 'vehicle' || !tile) throw new Error('No VTOL');
  const { state } = foe.combatState;
  const drop = (altitude: number) => {
    const currentState = {
      ...start.currentState,
      units: {
        ...start.currentState.units,
        foe: {
          ...foe,
          combatState: {
            kind: 'vehicle' as const,
            state: { ...state, altitude },
          },
        },
      },
    };
    stampFoldRevision(currentState, start.events);
    const terrain = JSON.stringify([
      { type: 'building', level: 2, buildingId: 'b', constructionFactor: 40 },
    ]);
    const { events } = resolveHexAttacks({ ...start, currentState }, dice(), {
      ...grid,
      hexes: new Map(grid.hexes).set('0,0', { ...tile, terrain }),
    });
    return {
      vtol: harmTo(events, 'foe') > 0,
      building: events.some(
        ({ type }) => type === GameEventType.TerrainChanged,
      ),
    };
  };
  expect(drop(3)).toEqual({ vtol: true, building: false });
  // Too high for that: it goes off on the ground.
  expect(drop(4)).toEqual({ vtol: false, building: true });
});

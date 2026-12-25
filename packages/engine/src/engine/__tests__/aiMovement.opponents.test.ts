import { describe, expect, it } from '@jest/globals';

import type { IGameSession, IHexCoordinate } from '@/types/gameplay';

import { runMovementUnitTurn } from '@/simulation/runner/phases/movementUnitTurn';
import { FiringArc, GameSide, MovementType } from '@/types/gameplay';
import { determineArc } from '@/utils/gameplay/firingArcs';
import { hexDistance } from '@/utils/gameplay/hexMath';

import { chooseAIMovement, visibleOpponents } from '../aiMovementPlanning';
import { runMovementPhase } from '../GameEngine.phases';
import { makeMediumLaser } from './attackSessionFixtures';
import {
  battle,
  grid,
  MOVER,
  playLiveTurn,
  type Profiles,
  profiles,
  TARGET,
} from './computerTurnFixtures';

const SEEDS = Array.from({ length: 12 }, (_, seed) => seed + 1);

type Units = IGameSession['currentState']['units'];

const PATHS: Record<string, (session: IGameSession, by: Profiles) => Units> = {
  'a live battle': (session, by) =>
    playLiveTurn(session, by).currentState.units,
  // The enemy moves later here and stays put, or it would walk out of the arc.
  'auto-resolve': (session, by) =>
    runMovementPhase(
      session,
      grid,
      by.botPlayer,
      by.weaponsByUnit,
      new Map(by.movementByUnit).set(TARGET, {
        walkMP: 0,
        runMP: 0,
        jumpMP: 0,
      }),
      by.gunneryByUnit,
    ).currentState.units,
  'the simulator': ({ id, currentState }, by) =>
    runMovementUnitTurn({
      currentState,
      unitId: MOVER,
      botPlayer: by.botPlayer,
      grid,
      events: [],
      gameId: id,
      weaponsByUnit: by.weaponsByUnit,
      movementCapabilitiesByUnit: by.movementByUnit,
      d6Roller: () => 6,
    }).units,
};

function outcome({ [MOVER]: mover, [TARGET]: target }: Units) {
  const { position: coord, facing, id: unitId } = mover;
  const at = { unitId, coord, facing, prone: false };
  return {
    distance: hexDistance(coord, target.position),
    arc: determineArc(at, target.position).arc,
  };
}

describe.each(Object.entries(PATHS))('computer movement in %s', (_, play) => {
  const far = { q: 0, r: -8 };

  it('closes on the enemy and ends with its guns bearing', () => {
    for (const seed of SEEDS) {
      const { distance, arc } = outcome(play(battle(far), profiles(seed)));
      expect({ seed, closed: distance <= 10, arc }).toEqual({
        seed,
        closed: true,
        arc: FiringArc.Front,
      });
    }
  });

  it('turns its back when its only gun is mounted there', () => {
    const rearGun = makeMediumLaser('laser', {
      damage: 20,
      mountingArc: FiringArc.Rear,
    });
    for (const seed of SEEDS) {
      const start = battle({ q: 0, r: 1 });
      const { arc } = outcome(play(start, profiles(seed, rearGun)));
      expect({ seed, arc }).toEqual({ seed, arc: FiringArc.Rear });
    }
  });

  it('walks backwards on some of its turns, and never at a run', () => {
    const backward = SEEDS.map((seed) => play(battle(far), profiles(seed)))
      .map((units) => units[MOVER])
      .filter((mover) => mover.movedBackwardThisTurn);
    expect(backward.length).toBeGreaterThan(0);
    for (const mover of backward) {
      expect(mover.movementThisTurn).toBe(MovementType.Walk);
      expect(mover.hexesMovedThisTurn).toBeGreaterThan(0);
    }
  });

  it('makes the same move from the same seed', () => {
    expect(play(battle(far), profiles(7))).toEqual(
      play(battle(far), profiles(7)),
    );
  });
});

describe('computer movement under fog of war', () => {
  function choose(target: IHexCoordinate, seed: number, fogOfWar = true) {
    const session = battle(target, { fogOfWar, mover: { q: 0, r: 8 } });
    const { currentState } = session;
    return chooseAIMovement({
      session,
      grid,
      unitId: MOVER,
      unit: currentState.units[MOVER],
      capability: { walkMP: 5, runMP: 8, jumpMP: 0 },
      ...profiles(seed),
    });
  }
  // Both are beyond the ten-hex sensor range, on opposite sides of the map.
  const west = { q: -14, r: 4 };
  const east = { q: 14, r: -10 };

  it('chooses the same move wherever the hidden enemy is', () => {
    for (const seed of SEEDS)
      expect(choose(west, seed)).toEqual(choose(east, seed));
  });

  it('reacts to the same enemy once it is in plain sight', () => {
    const choices = (enemy: IHexCoordinate) =>
      SEEDS.map((seed) => choose(enemy, seed, false)?.payload.to);
    expect(choices(west)).not.toEqual(choices(east));
  });

  it('searches towards the middle of the map', () => {
    for (const seed of SEEDS) {
      const to = choose(west, seed)?.payload.to;
      expect(to && hexDistance(to, { q: 0, r: 0 })).toBeLessThan(8);
    }
  });
});

it('sees an enemy anew once its state, guns, gunnery or opening changed', () => {
  const session = battle({ q: 0, r: -8 });
  const by = profiles(1);
  const see = (
    from: IGameSession = session,
    { weaponsByUnit, gunneryByUnit } = by,
  ) =>
    visibleOpponents(
      from,
      grid,
      GameSide.Opponent,
      weaponsByUnit,
      gunneryByUnit,
    )[0];
  const { units } = session.currentState;
  const { gunnery: _, ...target } = units[TARGET];
  const withTarget = (unit: object): IGameSession => ({
    ...session,
    currentState: {
      ...session.currentState,
      units: { ...units, [TARGET]: { ...target, ...unit } },
    },
  });
  const plain = withTarget({});

  expect(see(plain)).toBe(see(plain));
  expect(see(withTarget({ prone: true }))).toMatchObject({ prone: true });
  expect(see(plain)).toMatchObject({ prone: false, gunnery: 4 });
  expect(
    see(plain, { ...by, gunneryByUnit: new Map([[TARGET, 2]]) }),
  ).toMatchObject({ gunnery: 2 });
  expect(
    see(plain, profiles(1, makeMediumLaser('other'))).weapons,
  ).toMatchObject([{ id: 'other' }]);
  expect(see({ ...plain, units: [...session.units] })).not.toBe(see(plain));
});

import { describe, expect, it } from '@jest/globals';

import type { IWeapon } from '@/simulation/ai/types';
import type { IGameSession, IHexCoordinate } from '@/types/gameplay';

import { BotPlayer } from '@/simulation/ai/BotPlayer';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { runMovementUnitTurn } from '@/simulation/runner/phases/movementUnitTurn';
import {
  Facing,
  FiringArc,
  GamePhase,
  GameSide,
  MovementType,
} from '@/types/gameplay';
import { determineArc } from '@/utils/gameplay/firingArcs';
import {
  advancePhase,
  createGameSession,
  declareMovement,
  lockMovement,
  rollInitiative,
  startGame,
} from '@/utils/gameplay/gameSession';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { hexDistance } from '@/utils/gameplay/hexMath';

import { chooseAIMovement } from '../aiMovementPlanning';
import { runMovementPhase } from '../GameEngine.phases';
import { runInteractiveSessionAITurn } from '../InteractiveSession.ai';
import { makeMediumLaser } from './attackSessionFixtures';

const TARGET = 'player-1';
const MOVER = 'opponent-1';
const RADIUS = 14;
const SEEDS = Array.from({ length: 12 }, (_, seed) => seed + 1);
const grid = createHexGrid({ radius: RADIUS });

/** The computer's movement turn, with the mover facing away from its enemy. */
function battle(
  target: IHexCoordinate,
  { fogOfWar = false, mover = { q: 0, r: 4 } } = {},
): IGameSession {
  const units = [TARGET, MOVER].map((id) => ({
    id,
    side: id === MOVER ? GameSide.Opponent : GameSide.Player,
    name: id,
    unitRef: id,
    pilotRef: id,
    gunnery: 4,
    piloting: 5,
  }));
  let session = startGame(
    createGameSession(
      {
        mapRadius: RADIUS,
        turnLimit: 30,
        victoryConditions: ['elimination'],
        optionalRules: [],
        fogOfWar,
      },
      units,
    ),
    GameSide.Player,
  );
  // The first turn puts both units in place; the second is the one tested.
  session = advancePhase(rollInitiative(session, GameSide.Opponent, () => 6));
  for (const [id, to] of [
    [TARGET, target],
    [MOVER, mover],
  ] as const) {
    const { position } = session.currentState.units[id];
    session = lockMovement(
      declareMovement(
        session,
        id,
        position,
        to,
        Facing.South,
        MovementType.Walk,
        1,
        1,
      ),
      id,
    );
  }
  while (session.currentState.phase !== GamePhase.Initiative)
    session = advancePhase(session);
  return advancePhase(rollInitiative(session, GameSide.Opponent, () => 6));
}

const FRONT_GUN = makeMediumLaser('laser', { mountingArc: FiringArc.Front });

function profiles(seed: number, weapon: IWeapon = FRONT_GUN) {
  const forBoth = <T>(value: T) =>
    new Map([
      [TARGET, value],
      [MOVER, value],
    ]);
  return {
    botPlayer: new BotPlayer(new SeededRandom(seed)),
    weaponsByUnit: forBoth<readonly IWeapon[]>([weapon]),
    movementByUnit: forBoth({ walkMP: 5, runMP: 8, jumpMP: 0 }),
    gunneryByUnit: forBoth(4),
  };
}

type Profiles = ReturnType<typeof profiles>;
type Units = IGameSession['currentState']['units'];

const PATHS: Record<string, (session: IGameSession, by: Profiles) => Units> = {
  'a live battle': (start, by) => {
    let session = start;
    runInteractiveSessionAITurn(
      {
        ...by,
        side: GameSide.Opponent,
        getSession: () => session,
        setSession: (next) => {
          session = next;
        },
        appendAndPersistEvent: () => {
          throw new Error('No extra event expected');
        },
        pilotingByUnit: new Map(),
        tonnageByUnit: new Map(),
        grid,
      },
      MOVER,
    );
    return session.currentState.units;
  },
  'auto-resolve': (session, by) =>
    runMovementPhase(
      session,
      grid,
      by.botPlayer,
      by.weaponsByUnit,
      by.movementByUnit,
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

/** Auto-resolve moves the enemy first, so read where it stands afterwards. */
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
    expect(choose(west, 1, false)?.payload.to).not.toEqual(
      choose(east, 1, false)?.payload.to,
    );
  });

  it('searches towards the middle of the map', () => {
    for (const seed of SEEDS) {
      const to = choose(west, seed)?.payload.to;
      expect(to && hexDistance(to, { q: 0, r: 0 })).toBeLessThan(8);
    }
  });
});

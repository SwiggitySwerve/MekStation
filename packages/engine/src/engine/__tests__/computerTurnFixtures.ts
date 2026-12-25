import type { IWeapon } from '@/simulation/ai/types';
import type { IGameSession, IHexCoordinate } from '@/types/gameplay';
import type { D6Roller } from '@/utils/gameplay/diceTypes';

import { BotPlayer } from '@/simulation/ai/BotPlayer';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import {
  Facing,
  FiringArc,
  GamePhase,
  GameSide,
  MovementType,
} from '@/types/gameplay';
import {
  advancePhase,
  createGameSession,
  declareMovement,
  lockMovement,
  rollInitiative,
  startGame,
} from '@/utils/gameplay/gameSession';
import { createHexGrid } from '@/utils/gameplay/hexGrid';

import { runInteractiveSessionAITurn } from '../InteractiveSession.ai';
import { makeMediumLaser } from './attackSessionFixtures';

export const TARGET = 'player-1';
export const MOVER = 'opponent-1';
const RADIUS = 14;
export const grid = createHexGrid({ radius: RADIUS });

/** The computer's movement turn, with the mover facing away from its enemy. */
export function battle(
  target: IHexCoordinate,
  {
    fogOfWar = false,
    mover = { q: 0, r: 4 },
    moverHeat = 1,
    optionalRules = [] as readonly string[],
  } = {},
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
        optionalRules: [...optionalRules],
        fogOfWar,
      },
      units,
    ),
    GameSide.Player,
  );
  // The first turn puts both units in place; the second is the one tested.
  session = advancePhase(rollInitiative(session, GameSide.Opponent, () => 6));
  for (const [id, to, heat] of [
    [TARGET, target, 1],
    [MOVER, mover, moverHeat],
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
        heat,
      ),
      id,
    );
  }
  session = advanceTo(session, GamePhase.Initiative);
  return advancePhase(rollInitiative(session, GameSide.Opponent, () => 6));
}

const FRONT_GUN = makeMediumLaser('laser', { mountingArc: FiringArc.Front });

export function profiles(seed: number, ...guns: readonly IWeapon[]) {
  const forBoth = <T>(value: T) =>
    new Map([
      [TARGET, value],
      [MOVER, value],
    ]);
  return {
    botPlayer: new BotPlayer(new SeededRandom(seed)),
    weaponsByUnit: forBoth(guns.length > 0 ? guns : [FRONT_GUN]),
    movementByUnit: forBoth({ walkMP: 5, runMP: 8, jumpMP: 0 }),
    gunneryByUnit: forBoth(4),
  };
}

export type Profiles = ReturnType<typeof profiles>;

/** Play on without orders until `phase` begins. */
export function advanceTo(
  session: IGameSession,
  phase: GamePhase,
): IGameSession {
  let next = session;
  while (next.currentState.phase !== phase) next = advancePhase(next);
  return next;
}

/** The computer's turn for the mover in a live battle. */
export function playLiveTurn(
  start: IGameSession,
  by: Profiles & { readonly d6Roller?: D6Roller },
  board = grid,
): IGameSession {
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
      grid: board,
    },
    MOVER,
  );
  return session;
}

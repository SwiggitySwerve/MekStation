import { type ICombatOutcome } from '@/types/combat/CombatOutcome';
import {
  GameSide,
  type IGameConfig,
  type IGameEvent,
  type IGameSession,
  type IGameUnit,
} from '@/types/gameplay/GameSessionInterfaces';
import {
  createUnitEjectedEvent,
  createUnitRetreatedEvent,
} from '@/utils/gameplay/gameEvents';
import { createGameSession, startGame } from '@/utils/gameplay/gameSession';
import { appendEvent, endGame } from '@/utils/gameplay/gameSessionCore';

import { deriveCombatOutcome } from '../combatOutcome';

export const config: IGameConfig = {
  mapRadius: 10,
  turnLimit: 10,
  victoryConditions: ['destruction'],
  optionalRules: [],
};

export const PLAYER = 'player-1';
export const ENEMY = 'enemy-1';
export const STAYER = 'enemy-2';

export const units: IGameUnit[] = [
  {
    id: PLAYER,
    name: 'Hunchback',
    side: GameSide.Player,
    unitRef: 'hbk-4g',
    pilotRef: 'p1',
    gunnery: 4,
    piloting: 5,
  },
  {
    id: ENEMY,
    name: 'Marauder',
    side: GameSide.Opponent,
    unitRef: 'mad-3r',
    pilotRef: 'p2',
    gunnery: 4,
    piloting: 5,
  },
  {
    id: STAYER,
    name: 'Wasp',
    side: GameSide.Opponent,
    unitRef: 'wsp-1a',
    pilotRef: 'p3',
    gunnery: 4,
    piloting: 5,
  },
];

export type Step = (session: IGameSession) => IGameEvent;
export const at = (s: IGameSession) =>
  [s.id, s.events.length, s.currentState.turn, s.currentState.phase] as const;

export const eject =
  (unitId: string): Step =>
  (s) =>
    createUnitEjectedEvent(...at(s), unitId, 'player_declared');
export const retreat =
  (unitId: string): Step =>
  (s) =>
    createUnitRetreatedEvent(...at(s), unitId, 'north');

export function outcomeAfter(...steps: Step[]): ICombatOutcome {
  return outcomeWonBy(GameSide.Player, ...steps);
}

export function outcomeWonBy(
  winner: GameSide | 'draw',
  ...steps: Step[]
): ICombatOutcome {
  let session = startGame(createGameSession(config, units), GameSide.Player);
  for (const step of steps) session = appendEvent(session, step(session));
  session = endGame(session, winner, 'destruction');
  return deriveCombatOutcome(session, { capturedAt: '3025-01-01T00:00:00Z' });
}

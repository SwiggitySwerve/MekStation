import { seededHit } from '@/engine/__tests__/seededHit.test-helpers';
import {
  GameEventType,
  GameSide,
  type IGameConfig,
  type IGameEvent,
  type IGameSession,
  type IGameUnit,
  type IUnitDestroyedPayload,
} from '@/types/gameplay/GameSessionInterfaces';
import { createGameSession, startGame } from '@/utils/gameplay/gameSession';
import { endGame } from '@/utils/gameplay/gameSessionCore';
import { deriveState } from '@/utils/gameplay/gameState';

export const config: IGameConfig = {
  mapRadius: 10,
  turnLimit: 10,
  victoryConditions: ['destruction'],
  optionalRules: [],
};

export const units: IGameUnit[] = [
  {
    id: 'attacker',
    name: 'Hunchback',
    side: GameSide.Player,
    unitRef: 'hbk-4g',
    pilotRef: 'p1',
    gunnery: 4,
    piloting: 5,
  },
  {
    id: 'target',
    name: 'Marauder',
    side: GameSide.Opponent,
    unitRef: 'mad-3r',
    pilotRef: 'p2',
    gunnery: 4,
    piloting: 5,
  },
];

/**
 * Build a fresh, finished session for assertion convenience.
 * Player wins by destruction (the most common Phase 1 path).
 */
export function buildCompletedSession(): IGameSession {
  let session = createGameSession(config, units);
  session = startGame(session, GameSide.Player);
  session = endGame(session, GameSide.Player, 'destruction');
  return session;
}

/**
 * Inject an `AttackResolved` → `DamageApplied` → optional `UnitDestroyed`
 * event triple onto a session, so the kill-attribution assertion exercises
 * the same code path the engine uses in production.
 */
export function injectKillEvents(
  session: IGameSession,
  attackerId: string,
  targetId: string,
  damage: number,
  destroyTarget: boolean,
): IGameSession {
  const baseSeq = session.events.length;
  const turn = session.currentState.turn;
  const phase = session.currentState.phase;
  const newEvents: IGameEvent[] = [
    ...session.events,
    ...seededHit(session, attackerId, targetId, damage, {
      armorRemaining: 0,
      structureRemaining: 0,
      locationDestroyed: destroyTarget,
    }),
  ];

  if (destroyTarget) {
    const destroyedEvent: IGameEvent = {
      id: `seed-destroyed-${baseSeq + 2}`,
      gameId: session.id,
      sequence: baseSeq + 2,
      timestamp: new Date().toISOString(),
      type: GameEventType.UnitDestroyed,
      turn,
      phase,
      actorId: targetId,
      payload: {
        unitId: targetId,
        cause: 'damage',
        killerUnitId: attackerId,
      } as IUnitDestroyedPayload,
    };
    newEvents.push(destroyedEvent);
  }

  return {
    ...session,
    events: newEvents,
    currentState: deriveState(session.id, newEvents),
  };
}

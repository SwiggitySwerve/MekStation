/** Shared fake session for the movement-intent commit suites. */

import type { InteractiveSession } from '@/engine/GameEngine';

import {
  Facing,
  GameEventType,
  GamePhase,
  GameStatus,
  MovementType,
  type IGameSession,
} from '@/types/gameplay';

export interface RecordedMovement {
  unitId: string;
  to: { q: number; r: number };
  facing: Facing;
  type: MovementType;
  path?: readonly { q: number; r: number }[];
}

/**
 * Fake interactive session with a single unit at {0,0} facing North, plus any
 * `unit` fields, that records `applyMovement` calls and emits a MovementDeclared event so the
 * store's commit path runs to completion.
 */
export function buildFakeSessionWithUnit(unit: { isProne?: boolean } = {}): {
  session: InteractiveSession;
  movements: RecordedMovement[];
} {
  const movements: RecordedMovement[] = [];
  let snapshot: IGameSession = {
    id: 'fake-movement-session',
    createdAt: '',
    updatedAt: '',
    config: {
      mapRadius: 5,
      turnLimit: 0,
      victoryConditions: [],
      optionalRules: [],
    },
    units: [],
    events: [],
    currentState: {
      gameId: 'fake-movement-session',
      status: GameStatus.Active,
      turn: 1,
      phase: GamePhase.Movement,
      activationIndex: 0,
      units: {
        'unit-a': {
          id: 'unit-a',
          position: { q: 0, r: 0 },
          facing: Facing.North,
          ...unit,
        },
      } as unknown as IGameSession['currentState']['units'],
      turnEvents: [],
    },
  };

  const fake = {
    applyMovement: (
      unitId: string,
      to: { q: number; r: number },
      facing: Facing,
      type: MovementType,
      path?: readonly { q: number; r: number }[],
    ) => {
      movements.push({
        unitId,
        to,
        facing,
        type,
        ...(path !== undefined ? { path } : {}),
      });
      snapshot = {
        ...snapshot,
        events: [
          ...snapshot.events,
          {
            id: `movement-event-${snapshot.events.length}`,
            gameId: snapshot.id,
            sequence: snapshot.events.length,
            timestamp: '2026-07-01T00:00:00.000Z',
            type: GameEventType.MovementDeclared,
            turn: 1,
            phase: GamePhase.Movement,
            actorId: unitId,
            payload: {
              unitId,
              from: { q: 0, r: 0 },
              to,
              facing,
              movementType: type,
              path,
              mpUsed: path?.length ?? 0,
              heatGenerated: 0,
            },
          },
        ],
      };
    },
    getSession: () => snapshot,
    getState: () => snapshot.currentState,
    isGameOver: () => false,
    getResult: () => null,
    advancePhase: () => undefined,
    runAITurn: () => undefined,
    getAvailableActions: () => ({ validTargets: [] }),
    concede: () => undefined,
  };

  return { session: fake as unknown as InteractiveSession, movements };
}

import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  GameStatus,
  LockState,
  MovementType,
  type IGameCreatedPayload,
  type IGameEvent,
  type IGameState,
  type IUnitGameState,
} from '@/types/gameplay';

import { applyEvent, createInitialGameState } from '../gameState';
import { createTestConfig, createTestUnit } from './game.test-helpers';

interface TestUnitOverrides {
  id: string;
  side?: GameSide;
  destroyed?: boolean;
  pilotConscious?: boolean;
  lockState?: LockState;
}

export function createStateWithUnits(
  units: TestUnitOverrides[],
  stateOverrides: Partial<IGameState> = {},
): IGameState {
  const unitsMap: Record<string, IUnitGameState> = {};

  for (const unit of units) {
    unitsMap[unit.id] = {
      id: unit.id,
      side: unit.side ?? GameSide.Player,
      position: { q: 0, r: 0 },
      facing: Facing.North,
      heat: 0,
      movementThisTurn: MovementType.Stationary,
      hexesMovedThisTurn: 0,
      armor: {},
      structure: {},
      destroyedLocations: [],
      destroyedEquipment: [],
      ammo: {},
      pilotWounds: 0,
      pilotConscious: unit.pilotConscious ?? true,
      destroyed: unit.destroyed ?? false,
      lockState: unit.lockState ?? LockState.Pending,
    };
  }

  return {
    gameId: 'game-1',
    status: GameStatus.Active,
    turn: 1,
    phase: GamePhase.Movement,
    activationIndex: 0,
    units: unitsMap,
    turnEvents: [],
    ...stateOverrides,
  };
}

export function createTestEvent(
  overrides: Partial<IGameEvent> = {},
): IGameEvent {
  return {
    id: 'event-1',
    gameId: 'game-1',
    sequence: 1,
    timestamp: '2024-01-01T00:00:00Z',
    type: GameEventType.GameCreated,
    turn: 0,
    phase: GamePhase.Initiative,
    payload: {},
    ...overrides,
  } as IGameEvent;
}

/** A fresh fold of the GameCreated event for one unit, `unit-1`. */
export function createOneUnitState(): IGameState {
  return applyEvent(
    createInitialGameState('game-1'),
    createTestEvent({
      type: GameEventType.GameCreated,
      payload: {
        config: createTestConfig(),
        units: [createTestUnit()],
      } as IGameCreatedPayload,
    }),
  );
}

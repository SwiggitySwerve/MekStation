/**
 * Unit, marker and state builders shared by the objective tests.
 */

import type { IGameState, IUnitGameState } from '@/types/gameplay';
import type { IObjectiveMarker } from '@/types/scenario/ScenarioInterfaces';

import {
  Facing,
  GamePhase,
  GameSide,
  GameStatus,
  LockState,
  MovementType,
} from '@/types/gameplay';

export function unit(
  id: string,
  side: GameSide,
  q: number,
  r: number,
  overrides: Partial<IUnitGameState> = {},
): IUnitGameState {
  return {
    id,
    side,
    position: { q, r },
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
    pilotConscious: true,
    destroyed: false,
    lockState: LockState.Pending,
    ...overrides,
  };
}

export function marker(
  overrides: Partial<IObjectiveMarker> = {},
): IObjectiveMarker {
  return {
    id: 'objective-1',
    hexKey: '0,0',
    objectiveType: 'capture',
    owningSide: 'neutral',
    controlSide: 'neutral',
    controlRule: 'sole-occupancy',
    holdTurnsRequired: 1,
    holdProgress: 0,
    ...overrides,
  };
}

export function state(
  units: IUnitGameState[],
  objectives?: Record<string, IObjectiveMarker>,
  turn = 1,
): IGameState {
  return {
    gameId: 'test-game',
    status: GameStatus.Active,
    turn,
    phase: GamePhase.End,
    activationIndex: 0,
    units: Object.fromEntries(units.map((u) => [u.id, u])),
    turnEvents: [],
    ...(objectives !== undefined ? { objectives } : {}),
  };
}

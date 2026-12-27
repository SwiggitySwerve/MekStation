import type { IAIUnitState, IWeapon } from '@/simulation/ai/types';

import {
  Facing,
  GamePhase,
  GameSide,
  GameStatus,
  LockState,
  MovementType,
  type IGameSession,
  type IUnitGameState,
} from '@/types/gameplay';

export const FULL_STRUCTURE = {
  head: 3,
  ct: 8,
  lt: 6,
  rt: 6,
  la: 4,
  ra: 4,
  ll: 6,
  rl: 6,
};

export function makeAIUnit(
  unitId: string,
  position: { q: number; r: number },
  weapons: IWeapon[] = [],
  overrides: Partial<IAIUnitState> = {},
): IAIUnitState {
  return {
    unitId,
    position,
    facing: Facing.North,
    heat: 0,
    weapons,
    ammo: {},
    destroyed: false,
    gunnery: 4,
    movementType: MovementType.Stationary,
    hexesMoved: 0,
    ...overrides,
  };
}

export function makeUnitGameState(
  id: string,
  side: GameSide,
  position: { q: number; r: number },
  overrides: Partial<IUnitGameState> = {},
): IUnitGameState {
  return {
    id,
    side,
    position,
    facing: Facing.North,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    armor: { head: 9, ct: 12, lt: 10, rt: 10, la: 8, ra: 8, ll: 10, rl: 10 },
    structure: { ...FULL_STRUCTURE },
    startingInternalStructure: { ...FULL_STRUCTURE },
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

export function makeMockSession(
  units: IUnitGameState[],
  overrides: Partial<IGameSession> = {},
): IGameSession {
  const unitsRecord: Record<string, IUnitGameState> = {};
  for (const u of units) unitsRecord[u.id] = u;
  const config = {
    mapRadius: 5,
    turnLimit: 20,
    victoryConditions: ['elimination'],
    optionalRules: [],
  };
  return {
    id: 'test-session',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    config,
    units: units.map((u) => ({
      id: u.id,
      name: u.id,
      side: u.side,
      unitRef: u.id,
      pilotRef: 'default',
      gunnery: 4,
      piloting: 5,
    })),
    events: [],
    currentState: {
      gameId: 'test-session',
      status: GameStatus.Active,
      phase: GamePhase.Movement,
      turn: 1,
      activationIndex: 0,
      units: unitsRecord,
      turnEvents: [],
    },
    ...overrides,
  } as IGameSession;
}

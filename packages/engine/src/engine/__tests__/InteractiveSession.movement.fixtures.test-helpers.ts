import type {
  IHex,
  IHexGrid,
  IMovementCapability,
} from '@/types/gameplay/HexGridInterfaces';

import { withUnitState } from '@/__tests__/helpers/sessionState';
import {
  Facing,
  GameSide,
  type IGameSession,
  type IGameUnit,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import {
  advancePhase,
  createGameSession,
  startGame,
} from '@/utils/gameplay/gameSession';

export function makeHex(
  q: number,
  r: number,
  terrain: string = TerrainType.Clear,
  elevation: number = 0,
): IHex {
  return { coord: { q, r }, occupantId: null, terrain, elevation };
}

export function makeGrid(): IHexGrid {
  const hexes = new Map<string, IHex>();
  for (let q = -6; q <= 6; q++) {
    for (let r = -6; r <= 6; r++) {
      hexes.set(`${q},${r}`, makeHex(q, r));
    }
  }
  return { config: { radius: 6 }, hexes };
}

export function makeUnit(
  id: string,
  side: GameSide,
  overrides: Partial<IGameUnit> = {},
): IGameUnit {
  return {
    id,
    name: id,
    side,
    unitRef: id,
    pilotRef: `${id}-pilot`,
    gunnery: 4,
    piloting: 5,
    ...overrides,
  };
}

export type MovementSessionUnitOverrides = Partial<IGameUnit> & {
  facing?: Facing;
};

export function setupSessionAtMovement(
  m1Overrides: MovementSessionUnitOverrides = {},
): IGameSession {
  const { facing: initialFacing = Facing.North, ...unitOverrides } =
    m1Overrides;
  let session = createGameSession(
    {
      mapRadius: 6,
      turnLimit: 0,
      victoryConditions: ['elimination'],
      optionalRules: [],
    } as never,
    [
      makeUnit('m1', GameSide.Player, unitOverrides),
      makeUnit('blocker', GameSide.Opponent),
    ],
  );
  session = startGame(session, GameSide.Player);
  session = advancePhase(session);
  session = withUnitState(session, 'm1', {
    ...session.currentState.units.m1,
    position: { q: 0, r: 0 },
    facing: initialFacing,
    heat: 0,
  });
  session = withUnitState(session, 'blocker', {
    ...session.currentState.units.blocker,
    position: { q: 1, r: 0 },
    facing: Facing.South,
  });
  return session;
}

export function capability(overrides: Partial<IMovementCapability> = {}) {
  return new Map<string, IMovementCapability>([
    ['m1', { walkMP: 2, runMP: 3, jumpMP: 0, ...overrides }],
  ]);
}

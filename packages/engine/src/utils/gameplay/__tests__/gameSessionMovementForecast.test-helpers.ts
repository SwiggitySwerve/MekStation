import {
  AXIAL_DIRECTION_DELTAS,
  type Facing,
  GameSide,
  MovementType,
  type IGameSession,
  type IGameUnit,
  type IHex,
  type IHexCoordinate,
  type IHexGrid,
  type IMovementCapability,
  type IMovementDeclaredPayload,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import {
  advancePhase,
  createGameSession,
  startGame,
} from '@/utils/gameplay/gameSession';
import { type IInteractiveMovementTerrainInput } from '@/utils/gameplay/gameSessionMovementTerrain';
import { coordToKey } from '@/utils/gameplay/hexMath';

export const CAPABILITY: IMovementCapability = {
  walkMP: 6,
  runMP: 9,
  jumpMP: 4,
};

export function makeGrid(
  terrain: Readonly<Record<string, string>> = {},
): IHexGrid {
  const hexes = new Map<string, IHex>();
  for (let q = -8; q <= 8; q++) {
    for (let r = -8; r <= 8; r++) {
      const key = `${q},${r}`;
      hexes.set(key, {
        coord: { q, r },
        occupantId: null,
        terrain: terrain[key] ?? TerrainType.Clear,
        elevation: 0,
      });
    }
  }
  return { config: { radius: 8 }, hexes };
}

/** The same grid with pavement on the given hexes. */
export function makePavedGrid(paved: readonly IHexCoordinate[]): IHexGrid {
  return makeGrid(
    Object.fromEntries(
      paved.map((hex) => [coordToKey(hex), TerrainType.Pavement]),
    ),
  );
}

export function step(
  origin: IHexCoordinate,
  direction: Facing,
): IHexCoordinate {
  const delta = AXIAL_DIRECTION_DELTAS[direction];
  return { q: origin.q + delta.q, r: origin.r + delta.r };
}

export function rotate(facing: Facing, by: number): Facing {
  return (((facing + by) % 6) + 6) % 6;
}

export function makeUnit(id: string, side: GameSide): IGameUnit {
  return {
    id,
    name: id,
    side,
    unitRef: id,
    pilotRef: `${id}-pilot`,
    gunnery: 4,
    piloting: 5,
  };
}

export function sessionAtMovement(sequencedTurns: boolean): IGameSession {
  let session = createGameSession(
    {
      mapRadius: 8,
      turnLimit: 0,
      victoryConditions: ['elimination'],
      optionalRules: [],
    },
    [makeUnit('m1', GameSide.Player), makeUnit('opp', GameSide.Opponent)],
  );
  session = startGame(session, GameSide.Player);
  session = advancePhase(session);
  // Producer 4 is recorded at launch; the planners read only this flag.
  return sequencedTurns
    ? {
        ...session,
        currentState: { ...session.currentState, sequencedTurns: true },
      }
    : session;
}

export function movement(
  session: IGameSession,
  grid: IHexGrid,
  declared: Omit<
    IMovementDeclaredPayload,
    'unitId' | 'movementType' | 'heatGenerated'
  >,
): IInteractiveMovementTerrainInput {
  const mover = session.currentState.units.m1;
  return {
    grid,
    declared: {
      unitId: 'm1',
      movementType: MovementType.Run,
      heatGenerated: 2,
      ...declared,
    },
    fromFacing: mover.facing,
    mover: { ...mover, position: declared.to, facing: declared.facing },
    capability: CAPABILITY,
  };
}

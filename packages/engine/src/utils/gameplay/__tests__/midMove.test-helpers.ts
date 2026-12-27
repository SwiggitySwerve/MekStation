/** Units, boards, dice and orders shared by the mid-move suites. */
import type { IAIPlayer, IMovementEvent } from '@/simulation/ai/IAIPlayer';
import type { IHex, IHexGrid } from '@/types/gameplay/HexGridInterfaces';

import { StandStillAIPlayer } from '@/simulation/ai/StandStillAIPlayer';
import {
  AXIAL_DIRECTION_DELTAS,
  GameEventType,
  GameSide,
  MovementType,
  type Facing,
  type IGameSession,
  type IGameUnit,
  type IHexCoordinate,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { diceRollerFromD6 } from '@/utils/gameplay/diceTypes';
import {
  advancePhase,
  createGameSession,
  declareMovement,
  startGame,
} from '@/utils/gameplay/gameSession';
import { appendInteractiveMovementTerrainEffects } from '@/utils/gameplay/gameSessionMovementTerrain';

/** A 50-ton 4/5 'Mech, flown by `<id>-pilot` unless told otherwise. */
export function walkingUnit(
  id: string,
  side: GameSide,
  pilotRef = `${id}-pilot`,
): IGameUnit {
  return {
    id,
    name: id,
    side,
    unitRef: id,
    pilotRef,
    gunnery: 4,
    piloting: 5,
    unitType: UnitType.BATTLEMECH,
    tonnage: 50,
  };
}

/** `walkingUnit` with its own id as the pilot's. */
export const plainUnit = (id: string, side: GameSide): IGameUnit =>
  walkingUnit(id, side, id);

/** d6 results in order, then sixes. */
export function dice(first: readonly number[]) {
  const queue = [...first];
  return diceRollerFromD6(() => queue.shift() ?? 6);
}

/** `m1` and `opp` as `plainUnit`s, `m1`'s side moving first. */
export function movementPhase(optionalRules: readonly string[]): IGameSession {
  const session = createGameSession(
    {
      mapRadius: 8,
      turnLimit: 0,
      victoryConditions: ['elimination'],
      optionalRules,
    },
    [plainUnit('m1', GameSide.Player), plainUnit('opp', GameSide.Opponent)],
  );
  return advancePhase(startGame(session, GameSide.Player));
}

export interface IRouteBoard {
  readonly facing: Facing;
  /** `m1`'s hex and those straight ahead of it. */
  readonly route: IHexCoordinate[];
  readonly grid: IHexGrid;
}

/** A level board with `steps` route hexes ahead of `m1`; `terrain` is keyed by route index. */
export function routeBoard(
  session: IGameSession,
  steps: number,
  terrain: Readonly<Record<number, string>>,
): IRouteBoard {
  const { position, facing } = session.currentState.units.m1!;
  const delta = AXIAL_DIRECTION_DELTAS[facing];
  const route = Array.from({ length: steps + 1 }, (_, i) => ({
    q: position.q + delta.q * i,
    r: position.r + delta.r * i,
  }));
  const hexes = new Map<string, IHex>();
  for (let q = -12; q <= 12; q++) {
    for (let r = -12; r <= 12; r++) {
      const at = route.findIndex((hex) => hex.q === q && hex.r === r);
      hexes.set(`${q},${r}`, {
        coord: { q, r },
        occupantId: null,
        terrain: terrain[at] ?? TerrainType.Clear,
        elevation: 0,
      });
    }
  }
  return { facing, route, grid: { config: { radius: 12 }, hexes } };
}

/**
 * `m1` walks the first three hexes of the route and meets its terrain;
 * `dice` are drawn first, then fours.
 */
export function walkThreeHexes(
  session: IGameSession,
  { facing, route, grid }: IRouteBoard,
  dice: readonly number[],
  backwardHexes?: readonly number[],
): IGameSession {
  const declared = declareMovement(
    session,
    'm1',
    route[0]!,
    route[3]!,
    facing,
    MovementType.Walk,
    3,
    1,
    route,
    { hexesMoved: 3, backwardHexes },
  );
  const queue = [...dice];
  return appendInteractiveMovementTerrainEffects(declared, {
    grid,
    unitId: 'm1',
    fromFacing: facing,
    capability: { walkMP: 6, runMP: 9, jumpMP: 0 },
    d6Roller: () => queue.shift() ?? 4,
  });
}

/** A computer that gives `order` as its first move and none once MP is spent. */
export function orderingPlayer(order: IMovementEvent['payload']): IAIPlayer {
  const player = new StandStillAIPlayer();
  player.playMovementPhase = (unit) =>
    unit.mpSpent
      ? null
      : { type: GameEventType.MovementDeclared, payload: { ...order } };
  return player;
}

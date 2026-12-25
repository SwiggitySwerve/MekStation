import type {
  IHexCoordinate,
  IHexGrid,
  IMovementCapability,
  IUnitPosition,
} from '@/types/gameplay';

import { getHeatMovementPenalty } from '@/constants/heat';
import { type Facing, MovementType, TerrainType } from '@/types/gameplay';
import { isInBounds } from '@/utils/gameplay/hexGrid';
import { coordToKey, hexDistance, hexEquals } from '@/utils/gameplay/hexMath';
import {
  prepareGroundPathMpCost,
  calculateMovementHeat,
  getEnvironmentalMaxMP,
  resolveGroundTurnRules,
  type IGroundTurnOptions,
  type IMovementCostContext,
  movementModeForPath,
} from '@/utils/gameplay/movement';
import {
  backwardCapability,
  backwardMover,
  mayMoveBackward,
  oppositeFacing,
} from '@/utils/gameplay/movement/backwardMove';
import { resolveMovementCostContextForCapability } from '@/utils/gameplay/movement/costContext';
import { groundTurnMpCost } from '@/utils/gameplay/movement/eventPath';
import {
  canEndMovementAt,
  canLeaveMovementHex,
} from '@/utils/gameplay/movement/movementAccess';
import {
  createPathSearchSpace,
  findRouteInSearchSpace,
  floodSearchSpace,
} from '@/utils/gameplay/movement/pathfinding';
import { TurnAwareGroundSearch } from '@/utils/gameplay/movement/turnAwareGroundSearch';
import { itemAt } from '@/utils/indexed';

import type { IBotBehavior, IMove } from './types';

import { findAllPaths } from './AITerrainPathfinder';
import { resolveTierParameters } from './AITierRegistry';
import { RangeEstimates } from './MoveAI.range';
import { type IScoreMoveContext, weaponBearingShares } from './MoveAI.scoring';

export interface IAIMoveTurnOptions extends IGroundTurnOptions {
  /**
   * MP reserved for standing up from prone or exiting Mek-style hull-down
   * before ground locomotion (MegaMek `48fcb2f64` `GetUpStep.java:62`,
   * `CarefulStandStep.java:61-67`), and MP used before the move was cut
   * short. Added to each ground candidate's `mpCost`
   * and subtracted from the remaining path/turn budget `maxMP - standingCost`.
   */
  readonly standingCost?: number;
}

export function getValidMoveCandidates(
  grid: IHexGrid,
  position: IUnitPosition,
  movementType: MovementType,
  capability: IMovementCapability,
  movementContext?: IMovementCostContext,
  turnOptions?: IAIMoveTurnOptions,
  currentHeat = 0,
): readonly IMove[] {
  const maxMP = getEnvironmentalMaxMP(
    capability,
    movementType,
    getHeatMovementPenalty(currentHeat),
    movementContext?.environmentalConditions,
  );
  const isGroundMove =
    movementType !== MovementType.Jump &&
    movementType !== MovementType.Stationary;
  const standingCost =
    isGroundMove && turnOptions?.standingCost && turnOptions.standingCost > 0
      ? turnOptions.standingCost
      : 0;
  const remainingMP = maxMP - standingCost;
  if (remainingMP < 0) {
    return [];
  }
  const destinations = enumerateMovementCandidateDestinations(
    position.coord,
    remainingMP,
  );
  const moves: IMove[] = [];
  const turnRules = resolveGroundTurnRules(capability, turnOptions?.turnRules);
  const startsAfterStanding =
    isGroundMove && turnOptions?.startsAfterStanding === true;
  const effectiveTurnOptions: IGroundTurnOptions | undefined =
    turnRules !== undefined || startsAfterStanding
      ? {
          ...(turnRules !== undefined ? { turnRules } : {}),
          ...(startsAfterStanding ? { startsAfterStanding: true } : {}),
        }
      : undefined;
  // One search space and one flood bounded at remainingMP per call. Every finite
  // step costs at least 1 MP (`getHexMovementCost`), and a ground move costs
  // standingCost plus its path's step costs and non-negative turning MP, so a
  // destination the flood does not reach yields no move and its search is
  // skipped. Ground search uses `movementModeForPath(movementType, capability)`
  // and `movementCostContextForCapability` so non-Mech motive modes and
  // capability cost context match authoritative `planMovement` (MegaMek
  // 48fcb2f64: `Hex.java:677-683`, `Terrain.java:404-465`, `Tank.java:780`,
  // `MoveStep.java:1745,3410`). Default standing bipeds stay unchanged.
  const groundMovementType =
    movementType !== MovementType.Jump
      ? movementModeForPath(movementType, capability)
      : null;
  const effectiveMovementContext =
    movementType !== MovementType.Jump
      ? resolveMovementCostContextForCapability(
          movementType,
          capability,
          movementContext,
        )
      : movementContext;
  const groundSearch =
    groundMovementType !== null
      ? createPathSearchSpace(
          grid,
          position.coord,
          groundMovementType,
          effectiveMovementContext ?? {},
        )
      : null;
  const withinMaxMP = groundSearch
    ? floodSearchSpace(groundSearch, remainingMP)
    : null;
  const usesNonMechMotiveMode =
    capability.movementMode !== undefined && capability.movementMode !== 'walk';
  const turnAwareSearch =
    groundSearch &&
    (startsAfterStanding ||
      turnRules?.onlyFirstOfConsecutiveTurnsCosts === true ||
      usesNonMechMotiveMode)
      ? new TurnAwareGroundSearch({
          space: groundSearch,
          fromFacing: position.facing,
          maxCost: remainingMP,
          ...(turnRules !== undefined ? { turnRules } : {}),
          ...(startsAfterStanding ? { startsAfterStanding: true } : {}),
        })
      : null;

  const canLeave = canLeaveMovementHex(
    grid,
    position.coord,
    movementType,
    grid.movementOccupancy ? position.unitId : undefined,
  );
  for (const destination of destinations) {
    const distance = hexDistance(position.coord, destination);
    // Every hex entered costs at least 1 MP, jumps included.
    if (distance > remainingMP) continue;
    if (!isInBounds(grid, destination)) continue;
    if (
      distance > 0 &&
      (!canLeave ||
        !canEndMovementAt(
          grid,
          destination,
          movementType,
          grid.movementOccupancy ? position.unitId : undefined,
        ))
    )
      continue;
    if (
      withinMaxMP &&
      distance > 0 &&
      !withinMaxMP.has(coordToKey(destination))
    ) {
      continue;
    }

    const route =
      groundSearch && distance > 0
        ? findRouteInSearchSpace(groundSearch, destination)
        : null;
    if (movementType !== MovementType.Jump && distance > 0 && !route) {
      continue;
    }

    const groundPathPrice =
      route && groundMovementType !== null
        ? prepareGroundPathMpCost(
            grid,
            route.path,
            groundMovementType,
            position.facing,
            effectiveMovementContext,
            effectiveTurnOptions,
            route.cost,
          )
        : undefined;
    // Forward full capability heat state so motive-mode adjustments apply.
    const heatGenerated = calculateMovementHeat(movementType, distance, {
      movementMode: capability.movementMode,
      movementHeatProfile: capability.movementHeatProfile,
      partialWingJumpBonus: capability.partialWingJumpBonus,
    });

    const routePastHazard = pastHazard(grid, route?.path);

    for (let facing = 0; facing < 6; facing++) {
      const typedFacing = facing as Facing;
      let path = routePastHazard;
      let moveMpCost =
        distance === 0
          ? startsAfterStanding
            ? 0
            : groundTurnMpCost(position.facing, typedFacing, turnRules)
          : movementType === MovementType.Jump
            ? distance
            : groundPathPrice
              ? groundPathPrice(typedFacing)
              : Infinity;

      if (distance > 0 && turnAwareSearch) {
        const turnAware = turnAwareSearch.routeTo(destination, typedFacing);
        if (turnAware && turnAware.mpCost < moveMpCost) {
          moveMpCost = turnAware.mpCost;
          path = pastHazard(grid, turnAware.path);
        }
      }

      const mpCost = standingCost + moveMpCost;
      if (mpCost > maxMP) continue;

      moves.push({
        destination,
        facing: typedFacing,
        movementType,
        mpCost,
        heatGenerated,
        ...(path ? { path } : {}),
      });
    }
  }

  return moves;
}

/** The path if it enters a hex with a building or ice, else nothing. */
function pastHazard(
  grid: IHexGrid,
  path: readonly IHexCoordinate[] | undefined,
): readonly IHexCoordinate[] | undefined {
  return path?.some((hex, index) => {
    if (index === 0) return false;
    const terrain = grid.hexes.get(coordToKey(hex))?.terrain;
    return (
      terrain?.includes(TerrainType.Building) ||
      terrain?.includes(TerrainType.Ice)
    );
  })
    ? path
    : undefined;
}

/**
 * The moves plus those only a backward move makes: the same hex with
 * another facing within the MP. A hex and facing a forward walk also reaches
 * is offered once, forwards, so the unit can still charge.
 */
export function withBackwardWalks(
  forward: readonly IMove[],
  ...[grid, position, movementType, capability, ...rest]: Parameters<
    typeof getValidMoveCandidates
  >
): readonly IMove[] {
  const backwards = backwardCapability(capability, rest[0]?.optionalRules);
  if (!mayMoveBackward(backwards, movementType)) return forward;
  const key = ({ destination, facing }: IMove): string =>
    `${coordToKey(destination)}:${facing}`;
  const offered = new Set(forward.map(key));
  const backward = getValidMoveCandidates(
    grid,
    backwardMover(position),
    movementType,
    backwards,
    ...rest,
  )
    .filter(({ destination }) => !hexEquals(destination, position.coord))
    .map(
      (move): IMove => ({
        ...move,
        facing: oppositeFacing(move.facing),
        backward: true,
      }),
    )
    .filter((move) => !offered.has(key(move)));
  return backward.length > 0 ? [...forward, ...backward] : forward;
}

export function enrichScoreContext(
  behavior: IBotBehavior,
  ctx: IScoreMoveContext,
  moves: readonly IMove[],
): IScoreMoveContext {
  const tierParams = resolveTierParameters(behavior.tier);
  const scored: IScoreMoveContext = {
    ...ctx,
    bearingShares: weaponBearingShares(ctx.attacker),
    rangeEstimates: new RangeEstimates(ctx.attacker, ctx.grid),
    tierMovement: tierParams.movement,
    tierCoordination: tierParams.coordination,
    tierObjective: tierParams.objective,
    tierAdvanced: tierParams.advanced,
  };
  if (!tierParams.movement.pathfinderEnabled) return scored;

  const movementType = itemAt(moves, 0).movementType;
  const capability = ctx.capability ?? deriveCapability(moves, movementType);
  const pathByDestination = findAllPaths(
    ctx.grid,
    ctx.attacker.position,
    movementType,
    capability,
  );

  return { ...scored, pathByDestination };
}

function deriveCapability(
  moves: readonly IMove[],
  movementType: MovementType,
): IMovementCapability {
  let maxMp = 0;
  for (const move of moves) {
    if (move.mpCost > maxMp) maxMp = move.mpCost;
  }
  return {
    walkMP: movementType === MovementType.Walk ? maxMp : 0,
    runMP: movementModeForPath(movementType) === 'run' ? maxMp : 0,
    jumpMP: movementType === MovementType.Jump ? maxMp : 0,
  };
}

export function enumerateMovementCandidateDestinations(
  origin: IHexCoordinate,
  maxMP: number,
): readonly IHexCoordinate[] {
  const destinations: IHexCoordinate[] = [];

  for (let dq = -maxMP; dq <= maxMP; dq++) {
    for (let dr = -maxMP; dr <= maxMP; dr++) {
      destinations.push({
        q: origin.q + dq,
        r: origin.r + dr,
      });
    }
  }

  return destinations;
}

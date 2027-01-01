/**
 * The ice on its way that may break under a computer's unit. MegaMek's bot
 * holds a hex of ice over water for the loss of the unit, "an absolute last
 * resort" (BasicPathRanker.java:2864-2925), and spares only what hovers and
 * infantry. This reads the rule the battle plays instead
 * (`gameSessionIceStep.ts`), and a unit crosses ice that it cannot do without:
 * the bot would stay on its side of a frozen river for the whole battle.
 */
import type {
  IHexCoordinate,
  IHexGrid,
  IMovementCapability,
} from '@/types/gameplay';

import { MovementType } from '@/types/gameplay';
import { sizeOfGrid } from '@/utils/gameplay/boardShape';
import { coordToKey, hexDistance, hexEquals } from '@/utils/gameplay/hexMath';
import { sinksUnder } from '@/utils/gameplay/iceBreak';
import { hasReachedEdge } from '@/utils/gameplay/mapEdge';
import { strainsIce } from '@/utils/gameplay/movement/iceStep';
import {
  terrainAt,
  terrainFeaturesFromTag,
} from '@/utils/gameplay/movement/terrainFeatureQueries';
import { CONTROL_RADIUS } from '@/utils/gameplay/objectives/battleMission';
import { waterDepthAtPosition } from '@/utils/gameplay/waterDepth';

import type { IAIUnitState, IMove } from './types';

import { longestWeaponRange } from './AILoadedWeapon';
import { missionGoalScore } from './AIMissionGoal';
import { lookingFor } from './MoveAI.scoring';
import { distanceToEdge, RETREAT_STEP } from './RetreatAI';

type InHex = (at: IHexCoordinate) => boolean;

/** Movement points a unit goes further to miss one hex of ice. */
export const ICE_DETOUR = 6;
/** A point of the way, as in `missionGoalScore`; the detour outweighs any shot. */
const POINT = 1500;
/** A landing breaks the ice on 4 or more, a step on a 6. */
const LANDING = 3;

/** Whether ice in the hex breaks over water under what walks or lands on it. */
function breaksIn(
  grid: IHexGrid,
  at: IHexCoordinate,
  kind: 'forward' | 'jump',
  mover?: Parameters<typeof strainsIce>[2],
  movementMode?: string,
): boolean {
  return (
    strainsIce(
      kind,
      terrainFeaturesFromTag(terrainAt(grid, at)),
      mover,
      movementMode,
    ) && waterDepthAtPosition(grid, at) > 0
  );
}

/** The hexes where a step may drop the unit through the ice, if there are any. */
export function thinIceFor(
  unit: IAIUnitState,
  grid: IHexGrid,
  { movementMode }: IMovementCapability,
): InHex | undefined {
  const recorded = unit.estimatedShotContext?.unit;
  if (!recorded || !sinksUnder(recorded)) return undefined;
  const thin = new Set<string>();
  for (const [key, { coord }] of grid.hexes)
    if (breaksIn(grid, coord, 'forward', recorded, movementMode)) thin.add(key);
  return thin.size > 0 ? (at) => thin.has(coordToKey(at)) : undefined;
}

/** The board with every hex of thin ice but the one at `from` closed. */
export function withoutThinIce(grid: IHexGrid, from: IHexCoordinate): IHexGrid {
  return {
    ...grid,
    hexes: new Map(
      [...grid.hexes].filter(
        ([, { coord }]) =>
          hexEquals(coord, from) || !breaksIn(grid, coord, 'forward'),
      ),
    ),
  };
}

/** Where the unit wants to be: at its goal, or on land in range of an enemy. */
function aimOf(
  unit: IAIUnitState,
  grid: IHexGrid,
  enemies: readonly IAIUnitState[],
  isThin: InHex,
): InHex {
  const { missionGoal, retreatTargetEdge } = unit;
  const edge = unit.isRetreating
    ? retreatTargetEdge
    : missionGoal && 'edge' in missionGoal
      ? missionGoal.edge
      : undefined;
  if (edge) {
    const size = sizeOfGrid(grid);
    return (at) => hasReachedEdge(at, edge, size);
  }
  if (missionGoal && 'hex' in missionGoal)
    return (at) => hexDistance(at, missionGoal.hex) <= CONTROL_RADIUS;
  const targets =
    enemies.length > 0
      ? enemies.map(({ position }) => position)
      : [lookingFor(unit)];
  const range = Math.max(1, longestWeaponRange(unit));
  return (at) =>
    !isThin(at) && targets.some((target) => hexDistance(at, target) <= range);
}

/** What the unit scores for a hex by the straight distance to its goal. */
function straightScore(
  { isRetreating, missionGoal, retreatTargetEdge }: IAIUnitState,
  at: IHexCoordinate,
  grid: IHexGrid,
): number {
  return isRetreating && retreatTargetEdge
    ? -RETREAT_STEP * distanceToEdge(at, retreatTargetEdge, sizeOfGrid(grid))
    : missionGoalScore(missionGoal, at);
}

/** What a move costs for the ice on this board. */
export interface IIceCost {
  readonly cost: number;
  /** It enters ice that may break. */
  readonly onIce: boolean;
}

/**
 * What each move costs on a board with thin ice: how much further it leaves the
 * unit from where it wants to be, a hex of ice counting as the detour it is
 * worth. `waysTo` measures that for every hex. Less than nothing for a move
 * that leads there, so a unit follows the shore to the land round the ice. One
 * that no way leads there keeps to the land; one without any moves freely.
 *
 * For a unit on its way out over a map edge, `missionGoalScore` counts that
 * same way already, so only the ice a move enters is added. A retreat and a
 * point score the straight distance, which the way takes the place of.
 */
export function iceCosts(
  unit: IAIUnitState,
  grid: IHexGrid,
  enemies: readonly IAIUnitState[],
  isThin: InHex,
  waysTo: (goal: InHex) => ReadonlyMap<string, { readonly cost: number }>,
): (move: IMove) => IIceCost {
  const start = coordToKey(unit.position);
  const { isRetreating, missionGoal } = unit;
  const wayIsScored =
    !isRetreating &&
    missionGoal !== undefined &&
    'edge' in missionGoal &&
    missionGoal.way?.has(start) === true;
  let ways = waysTo(aimOf(unit, grid, enemies, isThin));
  const leadsThere = ways.has(start);
  if (!leadsThere) ways = waysTo((at) => !isThin(at));
  const ahead = ways.get(start)?.cost;
  return ({ destination, movementType, path }) => {
    const entered =
      movementType === MovementType.Jump
        ? breaksIn(grid, destination, 'jump', unit.estimatedShotContext?.unit)
          ? LANDING
          : 0
        : (path?.slice(1).filter(isThin).length ?? 0);
    if (ahead === undefined) return { cost: 0, onIce: false };
    const left = wayIsScored
      ? ahead
      : (ways.get(coordToKey(destination))?.cost ?? ahead);
    const straight =
      leadsThere && !wayIsScored
        ? straightScore(unit, destination, grid) -
          straightScore(unit, unit.position, grid)
        : 0;
    return {
      cost: POINT * (ICE_DETOUR * entered + left - ahead) + straight,
      onIce: entered > 0,
    };
  };
}

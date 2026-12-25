/**
 * What the walls on its way cost the computer player. MegaMek's bot counts the
 * chance to fail the roll times a tenth of the building's factor
 * (BasicPathRanker.java:2823-2848). This reads the rules the battle plays
 * instead (`gameSessionBuildingEntry.ts`): the class and the distance count in
 * the roll, a vehicle that fails may lose movement, and a building the unit
 * brings down falls on it. The bot also holds a failed roll for a fall and
 * keeps off floors too weak for its weight; here neither happens.
 */
import type { IHexCoordinate, IHexGrid } from '@/types/gameplay';

import { MovementType } from '@/types/gameplay';
import { collapseDamage } from '@/utils/gameplay/buildingCollapse';
import { standingBuildingOf } from '@/utils/gameplay/buildingShelter';
import { coordToKey, hexEquals } from '@/utils/gameplay/hexMath';
import {
  damageToWall,
  harmOfWall,
  wallOf,
} from '@/utils/gameplay/movement/buildingWalls';
import { forecastPsrTargetNumber } from '@/utils/gameplay/movement/movementCheckForecast';
import { terrainAt } from '@/utils/gameplay/movement/terrainFeatureQueries';
import { hasPilotingAptitude } from '@/utils/gameplay/naturalAptitude';
import { getProbability } from '@/utils/gameplay/toHit/aggregation';
import { unitMass } from '@/utils/gameplay/unitFall';

import type { IAIUnitState, IMove } from './types';

/** A point of damage taken: about what `RangeEstimates` gives for one dealt. */
const POINT_TAKEN = 15;
/** A roll on the motive table, which may slow a vehicle down or stop it. */
const MOTIVE_ROLL = 100;
const DEFAULT_PILOTING = 5;

/**
 * The cost of the walls on `move`, in points of `scoreMove`. A building damaged
 * earlier counts as the class it is now: the bot does not read the log.
 */
function wallCost(move: IMove, unit: IAIUnitState, grid: IHexGrid): number {
  const recorded = unit.estimatedShotContext?.unit;
  const { path } = move;
  if (!recorded || !path) return 0;
  const state =
    move.movementType === MovementType.Sprint
      ? { ...recorded, sprintedThisTurn: true }
      : recorded;
  const steps = path.slice(1).map((to, index) => ({
    kind: 'forward',
    index,
    from: path[index],
    to,
  }));
  let cost = 0;
  for (const step of steps) {
    const wall = wallOf({
      grid,
      unitId: unit.unitId,
      unit: state,
      step,
      steps,
    });
    const building = wall && standingBuildingOf(terrainAt(grid, step.to));
    if (!building) continue;
    if (wall !== 'brush') {
      const target = forecastPsrTargetNumber(wall, {
        state,
        unit: { piloting: state.piloting ?? DEFAULT_PILOTING },
        optionalRules: undefined,
        ground: null,
      });
      const fails =
        target === undefined
          ? 1
          : 1 - getProbability(target, hasPilotingAptitude(state.abilities));
      cost +=
        fails *
        (POINT_TAKEN * harmOfWall(building.constructionFactor) +
          (state.combatState?.kind === 'vehicle' ? MOTIVE_ROLL : 0));
    }
    const blow = damageToWall(state, unitMass(state), wall === 'brush');
    if (blow >= building.constructionFactor) {
      cost +=
        POINT_TAKEN *
        collapseDamage(state, {
          constructionFactor: building.constructionFactor,
          floors: building.level,
        });
    }
  }
  return cost;
}

/** The board with every building but the one at `from` closed. */
export function withoutBuildings(
  grid: IHexGrid,
  from: IHexCoordinate,
): IHexGrid {
  return {
    ...grid,
    hexes: new Map(
      [...grid.hexes].filter(
        ([, { coord, terrain }]) =>
          hexEquals(coord, from) || !standingBuildingOf(terrain),
      ),
    ),
  };
}

const placeOf = ({ destination, facing }: IMove): string =>
  `${coordToKey(destination)}/${facing}`;

/**
 * The moves, each with what the walls on its way cost the unit. One that has
 * to pay goes round the buildings instead where its MP reach the same hex and
 * facing that way; MegaMek's bot weighs longer ways too
 * (LongestPathFinder.java:160-260). `movesOn` finds the moves on a board.
 */
export function priceWalls(
  moves: readonly IMove[],
  unit: IAIUnitState,
  grid: IHexGrid,
  movesOn: (grid: IHexGrid) => readonly IMove[] = () => [],
): readonly IMove[] {
  const priced = moves.map((move) => {
    const cost = wallCost(move, unit, grid);
    return cost > 0 ? { ...move, wallCost: cost } : move;
  });
  if (!priced.some((move) => move.wallCost)) return priced;
  const round = new Map(
    movesOn(withoutBuildings(grid, unit.position)).map((move) => [
      placeOf(move),
      { ...move, avoidsBuildings: true as const },
    ]),
  );
  return priced.map((move) =>
    move.wallCost ? (round.get(placeOf(move)) ?? move) : move,
  );
}

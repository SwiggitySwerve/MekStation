/**
 * What is measured on a battle's opening, with the units where they stand, and
 * shown beside the map. Unlike `figures.ts` it reads the units chosen, and it
 * changes no map.
 */
import type { IBattlefield, MapSide } from '@/types/battlefield/Battlefield';
import type { IGameCreatedPayload } from '@/types/gameplay';

import { GameSide } from '@/types/gameplay';
import { battleSides, isFreeForAll } from '@/utils/gameplay/battleSides';
import { createInitialGameState } from '@/utils/gameplay/gameState/initialization';
import { applyGameCreated } from '@/utils/gameplay/gameState/lifecycle';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { topLevel } from '@/utils/gameplay/lineOfSight';
import {
  calculateOccupiedLOS,
  resolveOccupiedLineOfSightContext,
} from '@/utils/gameplay/lineOfSight.occupied';
import { unitSightLevel } from '@/utils/gameplay/movement/stacking';
import { openingGrid } from '@/utils/gameplay/sessionTerrain';

import { isClimb } from './pairs';

/** A gap in mean height of more than this many levels is warned about. */
export const OPENING_HEIGHT_LIMIT = 2;

export interface IOpeningFigures {
  /** Levels between the mean heights of the two sides. */
  readonly heightGap: number;
  /** The side that stands lower; absent when both stand as high. */
  readonly lower?: MapSide;
  /** Opposing pairs with a line of sight between them, out of `pairs`. */
  readonly seen: number;
  readonly pairs: number;
}

/**
 * The height gap and the opposing pairs in sight of one another, over the units
 * that stand on the board when the battle opens: not those carried, arriving
 * later or in the air. A unit's height is the level it is seen from, so the
 * bottom of its water and the ground under a building. Sight is the battle's own
 * occupied line, at any range. The player is `south`. Nothing for a
 * free-for-all, or when a side has no such unit.
 */
export function openingFigures(
  payload: IGameCreatedPayload,
): IOpeningFigures | undefined {
  if (isFreeForAll(battleSides(payload.units))) return undefined;
  const { units } = applyGameCreated(createInitialGameState(''), payload);
  const grid = openingGrid(payload);
  const sides = [GameSide.Player, GameSide.Opponent].map((side) =>
    payload.units.flatMap(({ id }) => {
      // The battle keeps a carried unit and one still to come off the board.
      const unit = units[id];
      if (unit?.side !== side) return [];
      const sight = unitSightLevel(unit);
      // Absent for an aircraft in flight.
      if (!sight) return [];
      const hex = grid.hexes.get(coordToKey(unit.position));
      const level = topLevel({ ...sight, height: 0 }, grid, unit.position, hex);
      return [{ unit, level }];
    }),
  );
  const [south, north] = sides as [(typeof sides)[0], (typeof sides)[0]];
  if (south.length === 0 || north.length === 0) return undefined;

  const context = resolveOccupiedLineOfSightContext({
    grid,
    units,
    rosterUnits: payload.units,
    optionalRules: payload.config.optionalRules,
  });
  let seen = 0;
  for (const { unit: from } of south)
    for (const { unit: to } of north)
      if (
        calculateOccupiedLOS(
          context,
          from.position,
          to.position,
          from.id,
          to.id,
          units,
        ).hasLOS
      )
        seen += 1;

  const sum = (side: typeof south) =>
    side.reduce((total, { level }) => total + level, 0);
  // Whole numbers until the one division, so a gap of the limit reads as it.
  const gap =
    (sum(south) * north.length - sum(north) * south.length) /
    (south.length * north.length);
  return {
    heightGap: Math.abs(gap),
    ...(gap !== 0 && { lower: gap < 0 ? 'south' : 'north' }),
    seen,
    pairs: south.length * north.length,
  };
}

/**
 * Whether one side starts so much lower that the player is warned. Not on a
 * climb, where that is the point of the map.
 */
export const isHeightWarned = (
  opening: IOpeningFigures | undefined,
  battlefield: Pick<IBattlefield, 'recipe'> | undefined,
): opening is IOpeningFigures & { readonly lower: MapSide } =>
  opening?.lower !== undefined &&
  opening.heightGap > OPENING_HEIGHT_LIMIT &&
  !(battlefield && isClimb(battlefield.recipe.site));

/**
 * The grid of a battle from its map and what the battle needs, so that the map
 * in the picture is the map fought on.
 */
import type {
  IBattlefieldNeeds,
  IBattlefieldRecipe,
  IGuaranteeFault,
  IPreparedBattlefield,
} from '@/types/battlefield/Battlefield';
import type { SandboxMap } from '@/types/battlefield/SandboxSetup';
import type { IHexTerrain } from '@/types/gameplay/TerrainTypes';

import {
  type IBoardSize,
  sizeOf,
  storedSize,
} from '@/utils/gameplay/boardShape';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { strainsIce } from '@/utils/gameplay/movement/iceStep';
import {
  createEncounterGrid,
  hexTerrainFromGrid,
  layHexTerrain,
} from '@/utils/gameplay/sessionTerrain';

import { rowOfSide } from './crossing';
import { battlefieldOf, GENERATOR_VERSION } from './generate';
import { guaranteeFaults, SIDE } from './guarantees';

/** What to say of a recipe the generator has no map for. */
export const noMapText = ({ seed }: IBattlefieldRecipe): string =>
  `Map ${seed} could not be made. Try another map number.`;

/** A size in the words of an error. */
const sizeText = ({ radius, halfWidth }: IBoardSize): string =>
  halfWidth === undefined
    ? `radius ${radius}`
    : `radius ${radius} and half width ${halfWidth}`;

/** The hexes of a recipe's map for a battle. Throws when there is none. */
function generatedHexes(
  recipe: IBattlefieldRecipe,
  { mission, rows, ...size }: IBattlefieldNeeds,
): readonly IHexTerrain[] {
  if (recipe.radius !== size.radius || recipe.halfWidth !== size.halfWidth)
    throw new Error(
      `A map of ${sizeText(sizeOf(recipe))} cannot be used for a battle of ${sizeText(sizeOf(size))}.`,
    );
  if (recipe.generatorVersion !== GENERATOR_VERSION)
    throw new Error(
      `Map ${recipe.seed} was made by another version of the map generator. Choose a new map.`,
    );
  const made = battlefieldOf(recipe, {
    rows,
    ...(mission?.kind === 'convoy' && { convoy: mission.attacker }),
  });
  if (!made.ok) throw new Error(noMapText(recipe));
  return made.battlefield.hexes;
}

/** The start rows where ice over water may break under a vehicle. */
function thinIceFaults(
  hexes: readonly IHexTerrain[],
  { rows }: IBattlefieldNeeds,
): IGuaranteeFault[] {
  return (['north', 'south'] as const).flatMap((side) => {
    const iced = hexes.filter(
      ({ coordinate, features }) =>
        coordinate.r === rows[side] &&
        strainsIce('forward', features, undefined, 'wheeled'),
    ).length;
    if (iced === 0) return [];
    return {
      guarantee: 'start_room' as const,
      text: `${SIDE[side]} has thin ice on ${iced} ${iced === 1 ? 'hex' : 'hexes'} of its start row, where vehicles can break through.`,
    };
  });
}

/**
 * The hexes a battle on this map opens with. A generated map is made for the
 * rows and the convoy of the battle and has no faults; a recipe of another
 * size or generator version is refused. A preset and a loaded board are as
 * `createEncounterGrid` builds them; a loaded board is never
 * refused, its faults are returned as warnings. Only a generated map can be a
 * rectangle.
 */
export function prepareBattlefield(
  map: SandboxMap,
  needs: IBattlefieldNeeds,
): IPreparedBattlefield {
  const { radius, mission, rows } = needs;
  const size = sizeOf(needs);
  if (map.kind !== 'generated' && size.halfWidth !== undefined)
    throw new Error('Only a generated map can be long or wide.');
  const attacker = mission?.kind === 'convoy' ? mission.attacker : undefined;
  const grid =
    map.kind === 'generated'
      ? layHexTerrain(createHexGrid(size), generatedHexes(map.recipe, needs))
      : createEncounterGrid({
          radius,
          mission,
          // The road of a convoy runs on the row its trucks start on.
          ...(attacker && {
            deployRow: Math.abs(rowOfSide(rows, attacker)),
          }),
          ...(map.kind === 'board'
            ? { board: map.board }
            : { terrain: map.terrain, mapNumber: map.mapNumber }),
        });
  const hexes = hexTerrainFromGrid(grid);
  const faults =
    map.kind === 'board'
      ? [...thinIceFaults(hexes, needs), ...guaranteeFaults(hexes, size, rows)]
      : [];
  return { ...storedSize(needs), hexes, faults };
}

/**
 * The grid of a battle from its map and what the battle needs, so that the map
 * in the picture is the map fought on.
 */
import type {
  IBattlefieldNeeds,
  IBattlefieldRecipe,
  IGeneratorNeeds,
  IGuaranteeFault,
  IPreparedBattlefield,
} from '@/types/battlefield/Battlefield';
import type { SandboxMap } from '@/types/battlefield/SandboxSetup';
import type { IHexTerrain } from '@/types/gameplay/TerrainTypes';
import type { EncounterMission } from '@/types/scenario/BattleMission';

import {
  type IBoardSize,
  sizeOf,
  storedSize,
} from '@/utils/gameplay/boardShape';
import { convoyDeployRow } from '@/utils/gameplay/convoy/convoy';
import { hiddenDeployRow } from '@/utils/gameplay/hiddenDeployRow';
import { strainsIce } from '@/utils/gameplay/movement/iceStep';
import {
  createEncounterGrid,
  hexTerrainFromGrid,
  createGridWithTerrain,
} from '@/utils/gameplay/sessionTerrain';

import { rowOfSide, startRowsOf } from './crossing';
import { battlefieldOf, GENERATOR_VERSION } from './generate';
import { guaranteeFaults, SIDE } from './guarantees';
import { WORKS_ELSEWHERE } from './recipe';

/** What to say of a recipe the generator has no map for. */
export const noMapText = ({ seed }: IBattlefieldRecipe): string =>
  `Map ${seed} could not be made. Try another map number.`;

/** A size in the words of an error. */
const sizeText = ({ radius, halfWidth }: IBoardSize): string =>
  halfWidth === undefined
    ? `radius ${radius}`
    : `radius ${radius} and half width ${halfWidth}`;

/** What the generator has to know of a battle. */
export const generatorNeeds = ({
  mission,
  rows,
}: Pick<IBattlefieldNeeds, 'mission' | 'rows'>): IGeneratorNeeds => ({
  rows,
  ...(mission?.kind === 'convoy' && { convoy: mission.attacker }),
});

/**
 * What the generator has to know of an encounter's battle: a convoy has a road,
 * and it or hidden sides start on rows of their own.
 */
export const encounterNeeds = (
  size: IBoardSize,
  {
    mission,
    hidden = false,
  }: {
    readonly mission?: EncounterMission;
    /** The sides may not see each other, and so start further apart. */
    readonly hidden?: boolean;
  },
): IGeneratorNeeds =>
  generatorNeeds({
    mission,
    rows: startRowsOf(
      size,
      hidden
        ? hiddenDeployRow(size.radius)
        : convoyDeployRow(mission, size.radius),
    ),
  });

/** The hexes of a recipe's map for a battle. Throws when there is none. */
function generatedHexes(
  recipe: IBattlefieldRecipe,
  needs: IBattlefieldNeeds,
): readonly IHexTerrain[] {
  const size = sizeOf(needs);
  if (recipe.radius !== size.radius || recipe.halfWidth !== size.halfWidth)
    throw new Error(
      `A map of ${sizeText(sizeOf(recipe))} cannot be used for a battle of ${sizeText(size)}.`,
    );
  if (recipe.generatorVersion !== GENERATOR_VERSION)
    throw new Error(
      `Map ${recipe.seed} was made by another version of the map generator. Choose a new map.`,
    );
  if (recipe.works) throw new Error(WORKS_ELSEWHERE);
  const made = battlefieldOf(recipe, generatorNeeds(needs));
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
      ? createGridWithTerrain(size, generatedHexes(map.recipe, needs))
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

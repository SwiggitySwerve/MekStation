/** The climate of a battle, as its opening tells it to every player alike.
 * Nothing records a climate. The conditions tell the air, the ground at the
 * start the rest, so a host and a guest come to the same answer.
 */
import type { SiteClimate } from '@/types/battlefield/SiteProfile';
import type {
  IGameCreatedPayload,
  IHexTerrain,
  TerrainType,
} from '@/types/gameplay';

import { isAirless } from '@/types/unit/CombatUnitFamily';
import { boardHexes, boardOfBattle } from '@/utils/gameplay/boardShape';

/** Reads the ground that the generator lays in each climate (`climateTable.ts`).
 * Bad air leaves no mark on it, so airless and toxic are never an answer. */
export function groundClimate(
  terrain: readonly IHexTerrain[],
  hexes: number,
): SiteClimate {
  const count: Partial<Record<TerrainType, number>> = {};
  for (const { features } of terrain)
    for (const { type } of features) count[type] = (count[type] ?? 0) + 1;
  const dry = Math.max(1, hexes - (count.water ?? 0));
  /** How many percent of the dry ground have it. */
  const share = (type: `${TerrainType}`): number =>
    ((count[type as TerrainType] ?? 0) * 100) / dry;
  const sand = share('sand');
  const rough = share('rough');
  const woods = share('light_woods') + share('heavy_woods');

  if (share('jungle') >= 5) return 'tropical';
  if (share('snow') >= 30) return 'frozen';
  if (share('snow') >= 8) return 'cold';
  if (share('swamp') >= 3) return 'wet';
  if (rough >= 11 && share('rubble') >= 1.5) return 'volcanic';
  // Every coast has sand, and an island much of it. The woods tell them apart.
  if (woods >= 10) return 'temperate';
  if (rough >= 15 && sand >= 10 && woods < 0.1) return 'scorched';
  if (sand >= 30 || (sand >= 8 && woods < 2)) return 'desert';
  if (sand >= 3 && rough >= 5) return 'dry';
  return 'temperate';
}

type Opening = Pick<IGameCreatedPayload, 'hexTerrain'> & {
  readonly config: Pick<
    IGameCreatedPayload['config'],
    'mapRadius' | 'mapHalfWidth' | 'environmentalConditions'
  >;
};

/** `made` is the climate a sandbox map was made for. */
export function battleClimate(
  opening: Opening | undefined,
  made?: SiteClimate,
): SiteClimate {
  const conditions = opening?.config.environmentalConditions;
  if (isAirless(conditions?.atmosphere)) return 'airless';
  if (made) return made;
  if (conditions?.taint === 'toxic') return 'toxic';
  return opening?.hexTerrain
    ? groundClimate(
        opening.hexTerrain,
        boardHexes(boardOfBattle(opening.config)).length,
      )
    : 'temperate';
}

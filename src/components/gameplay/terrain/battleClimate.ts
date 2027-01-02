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
  /** Whether so many percent of the dry ground has it. */
  const has = (type: `${TerrainType}`, percent: number): boolean =>
    (count[type as TerrainType] ?? 0) * 100 >= percent * dry;
  const bare = !has('light_woods', 0.1) && !has('heavy_woods', 0.1);

  if (has('jungle', 5)) return 'tropical';
  if (has('snow', 30)) return 'frozen';
  if (has('snow', 8)) return 'cold';
  if (has('swamp', 3)) return 'wet';
  if (has('rough', 15) && has('sand', 10) && bare) return 'scorched';
  if (has('sand', 18)) return 'desert';
  if (has('sand', 4) && has('rough', 6)) return 'dry';
  if (has('rough', 12) && has('rubble', 1.5)) return 'volcanic';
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

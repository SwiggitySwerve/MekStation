/** What a bunker is, for the generator that builds it and every picture of it. */
import {
  type ITerrainFeature,
  TerrainType,
} from '@/types/gameplay/TerrainTypes';

const ID_PREFIX = 'bunker-';

/** A bunker as the generator builds it. */
export const bunkerAt = (q: number, r: number): ITerrainFeature => ({
  type: TerrainType.Building,
  level: 1,
  constructionFactor: 120,
  buildingId: `${ID_PREFIX}${q}-${r}`,
});

/**
 * A building of level 1 that is stronger than any heavy one (90), or one the
 * generator built as a bunker, which stays a bunker when shots weaken it.
 * Recorded battles with tunnels are refused unless this finds a bunker at each
 * entrance, so what is a bunker today must stay one.
 */
export const isBunker = ({
  type,
  level,
  constructionFactor = 0,
  buildingId,
}: ITerrainFeature): boolean =>
  type === TerrainType.Building &&
  level === 1 &&
  (constructionFactor > 90 || !!buildingId?.startsWith(ID_PREFIX));

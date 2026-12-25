/**
 * Woods and jungle, which most rules treat alike (`Hex.hasVegetation`, MegaMek
 * 48fcb2f64 Hex.java:558). Woods are two terrain types, light and heavy; jungle
 * is one type with a level: 1 light, 2 heavy, 3 ultra heavy.
 */
import {
  TerrainType,
  type ITerrainFeature,
} from '@/types/gameplay/TerrainTypes';

const ULTRA_HEAVY = 3;

/** Whether this terrain type is woods or jungle. */
export function isFoliageType(type: string): boolean {
  return (
    type === TerrainType.LightWoods ||
    type === TerrainType.HeavyWoods ||
    type === TerrainType.Jungle
  );
}

export function isFoliage({ type }: Pick<ITerrainFeature, 'type'>): boolean {
  return isFoliageType(type);
}

/** 1 light, 2 heavy, 3 ultra heavy; 0 for any other terrain. */
export function foliageLevel({ type, level }: ITerrainFeature): number {
  switch (type) {
    case TerrainType.LightWoods:
      return 1;
    case TerrainType.HeavyWoods:
      return 2;
    case TerrainType.Jungle:
      return Math.min(ULTRA_HEAVY, Math.max(1, level));
    default:
      return 0;
  }
}

/**
 * How many levels the trees of a hex stand high: 3 when ultra heavy, else 2, and
 * 0 without any (Board.java:594). The map does not record low foliage.
 */
export function foliageHeight(features: readonly ITerrainFeature[]): number {
  const level = Math.max(0, ...features.map(foliageLevel));
  return level === 0 ? 0 : level === ULTRA_HEAVY ? 3 : 2;
}

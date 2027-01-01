/** Small hand-made maps for the tests of this folder. */
import {
  type IHexTerrain,
  type ITerrainFeature,
  TerrainType,
} from '@/types/gameplay/TerrainTypes';
import { hexesInRange } from '@/utils/gameplay/hexMath';

export type Ground = Partial<Pick<IHexTerrain, 'elevation' | 'features'>>;

/** Every hex of the radius, flat and clear except where `ground` says. */
export const mapOf = (
  radius: number,
  ground: (q: number, r: number) => Ground | undefined = () => undefined,
): IHexTerrain[] =>
  hexesInRange({ q: 0, r: 0 }, radius).map((coordinate) => ({
    coordinate,
    elevation: 0,
    features: [{ type: TerrainType.Clear, level: 0 }],
    ...ground(coordinate.q, coordinate.r),
  }));

export const water = (
  depth: number,
  ...on: readonly ITerrainFeature[]
): Ground => ({
  features: [{ type: TerrainType.Water, level: depth }, ...on],
});
export const ICE: ITerrainFeature = { type: TerrainType.Ice, level: 1 };
export const BRIDGE: ITerrainFeature = { type: TerrainType.Bridge, level: 1 };
export const WOODS: Ground = {
  features: [{ type: TerrainType.LightWoods, level: 1 }],
};
export const ROUGH: Ground = {
  features: [{ type: TerrainType.Rough, level: 1 }],
};

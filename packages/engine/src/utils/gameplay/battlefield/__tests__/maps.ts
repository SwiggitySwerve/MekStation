/** Small hand-made maps for the tests of this folder. */
import {
  type IHexTerrain,
  type ITerrainFeature,
  TerrainType,
} from '@/types/gameplay/TerrainTypes';
import {
  type IBoardSize,
  boardHexes,
  hexagonOf,
} from '@/utils/gameplay/boardShape';

export type Ground = Partial<Pick<IHexTerrain, 'elevation' | 'features'>>;

type GroundAt = (q: number, r: number) => Ground | undefined;

/** Every hex of a board, flat and clear except where `ground` says. */
export const hexesOn = (
  size: IBoardSize,
  ground: GroundAt = () => undefined,
): IHexTerrain[] =>
  boardHexes(size).map((coordinate) => ({
    coordinate,
    elevation: 0,
    features: [{ type: TerrainType.Clear, level: 0 }],
    ...ground(coordinate.q, coordinate.r),
  }));

/** The same for the hexagon of a radius. */
export const mapOf = (radius: number, ground?: GroundAt): IHexTerrain[] =>
  hexesOn(hexagonOf(radius), ground);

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

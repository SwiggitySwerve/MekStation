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

/** The places at which a line turns back by `least` hexes or more. */
export function bends(
  line: readonly { readonly r: number; readonly u: number }[],
  least: number,
) {
  const found: (typeof line)[number][] = [];
  let farthest = line[0]!;
  let to = 0;
  for (const at of line) {
    const gone = at.u - farthest.u;
    if (to === 0 && Math.abs(gone) >= least) to = Math.sign(gone);
    if (to !== 0 && gone * to >= 0) farthest = at;
    else if (to !== 0 && Math.abs(gone) >= least) {
      found.push(farthest);
      to = -to;
      farthest = at;
    }
  }
  return found;
}

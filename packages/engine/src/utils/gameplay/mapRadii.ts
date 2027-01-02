/**
 * The sizes of the boards on offer. In a file of its own, so that a page can read
 * a board or a draft without loading the battle engine: it imports types only.
 */
import type { IBoardSize } from './boardShape';

/** The hexagons, for what can only be a hexagon: skirmishes and imported boards. */
export const SUPPORTED_MAP_RADII = [5, 8, 12, 17] as const;

/** The hexagon on offer nearest to a radius; of two as near the smaller. */
export const nearestHexagon = (
  radius: number,
): (typeof SUPPORTED_MAP_RADII)[number] =>
  SUPPORTED_MAP_RADII.reduce((best, one) =>
    Math.abs(one - radius) < Math.abs(best - radius) ? one : best,
  );

/**
 * The rectangles: Long has the forces far apart, Wide gives them a broad front.
 * Each has a great size too, which a player reads as its hexes and not as a
 * shape of its own. Of each shape the smaller stands first.
 */
export const RECTANGLE_SIZES = {
  long: { radius: 19, halfWidth: 11 },
  wide: { radius: 10, halfWidth: 20 },
  greatLong: { radius: 23, halfWidth: 16 },
  greatWide: { radius: 12, halfWidth: 30 },
} as const satisfies Record<string, IBoardSize>;
type RectangleSize = (typeof RECTANGLE_SIZES)[keyof typeof RECTANGLE_SIZES];

/** What a player calls the shape of a board on offer. */
export type MapShape = 'hexagon' | 'long' | 'wide';
export const shapeOf = ({
  radius,
  halfWidth,
}: {
  readonly radius: number;
  readonly halfWidth?: number;
}): MapShape =>
  halfWidth === undefined ? 'hexagon' : radius > halfWidth ? 'long' : 'wide';

type RectangleShape = Exclude<MapShape, 'hexagon'>;

/** The sizes of a shape, the smaller first. */
export const rectanglesOf = (shape: RectangleShape): readonly RectangleSize[] =>
  Object.values(RECTANGLE_SIZES).filter((size) => shapeOf(size) === shape);

/** Whether a size is the larger one of its shape. */
export const isGreatSize = (size: Parameters<typeof shapeOf>[0]): boolean => {
  const shape = shapeOf(size);
  return shape !== 'hexagon' && rectanglesOf(shape)[1]!.radius === size.radius;
};

/** The size of a shape that is as large for it as `from` is for its own. */
export const rectangleOf = (
  shape: RectangleShape,
  from: Parameters<typeof shapeOf>[0],
): RectangleSize => rectanglesOf(shape)[isGreatSize(from) ? 1 : 0]!;

const OFFERED_SIZES: readonly IBoardSize[] = [
  ...SUPPORTED_MAP_RADII.map((radius) => ({ radius, halfWidth: undefined })),
  ...Object.values(RECTANGLE_SIZES),
];

/** Whether a board of exactly this size is on offer. */
export const isOfferedSize = ({ radius, halfWidth }: IBoardSize): boolean =>
  OFFERED_SIZES.some(
    (size) => size.radius === radius && size.halfWidth === halfWidth,
  );

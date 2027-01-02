/**
 * The sizes of the boards on offer. In a file of its own, so that a page can read
 * a board or a draft without loading the battle engine: it imports types only.
 */
import type { IBoardSize } from './boardShape';

/** The hexagons, for what can only be a hexagon: skirmishes and imported boards. */
export const SUPPORTED_MAP_RADII = [5, 8, 12, 17] as const;

/** The rectangles: Long has the forces far apart, Wide gives them a broad front. */
export const RECTANGLE_SIZES = {
  long: { radius: 19, halfWidth: 11 },
  wide: { radius: 10, halfWidth: 20 },
} as const satisfies Record<string, IBoardSize>;

/** What a player calls the shape of a board on offer. */
export type MapShape = 'hexagon' | keyof typeof RECTANGLE_SIZES;
export const shapeOf = ({
  radius,
  halfWidth,
}: {
  readonly radius: number;
  readonly halfWidth?: number;
}): MapShape =>
  halfWidth === undefined ? 'hexagon' : radius > halfWidth ? 'long' : 'wide';

const OFFERED_SIZES: readonly IBoardSize[] = [
  ...SUPPORTED_MAP_RADII.map((radius) => ({ radius, halfWidth: undefined })),
  ...Object.values(RECTANGLE_SIZES),
];

/** Whether a board of exactly this size is on offer. */
export const isOfferedSize = ({ radius, halfWidth }: IBoardSize): boolean =>
  OFFERED_SIZES.some(
    (size) => size.radius === radius && size.halfWidth === halfWidth,
  );

/**
 * The order of a finished sheet of maps: warned maps first, the one farthest
 * over a limit ahead; every other map stays in the order of the numbers.
 */
import type { IOpeningFigures } from '@/utils/gameplay/battlefield/opening';

import {
  FIGURE_WARNINGS,
  type IBattlefield,
} from '@/types/battlefield/Battlefield';
import {
  isHeightWarned,
  OPENING_HEIGHT_LIMIT,
} from '@/utils/gameplay/battlefield/opening';

/**
 * How far a map is over the limit it is farthest over, as a multiple of that
 * limit: of its warned figures and of the height between the units. 0 where
 * none is over, as for a warning without a measure.
 */
export function excessOf(
  battlefield: Pick<IBattlefield, 'warnings' | 'figures' | 'recipe'>,
  opening?: IOpeningFigures,
): number {
  const { warnings, figures } = battlefield;
  const height = isHeightWarned(opening, battlefield)
    ? opening.heightGap / OPENING_HEIGHT_LIMIT
    : 0;
  return Math.max(
    height,
    ...warnings.map((name) => figures[name] / FIGURE_WARNINGS[name]),
  );
}

interface IRanked {
  readonly seed: number;
  /** Every warning shown of the map. */
  readonly warnings: readonly string[];
  /** `excessOf` the map. */
  readonly excess: number;
}

/** A new list; the one given stays as it is. */
export function warnedFirst<T extends IRanked>(maps: readonly T[]): T[] {
  const warned = (map: T) => Number(map.warnings.length > 0);
  return [...maps].sort(
    (a, b) => warned(b) - warned(a) || b.excess - a.excess || a.seed - b.seed,
  );
}

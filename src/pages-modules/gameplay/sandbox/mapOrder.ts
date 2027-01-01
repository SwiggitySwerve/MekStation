/**
 * The order of a finished sheet of maps: warned maps first, those with more
 * warnings ahead, then the one whose difference is nearest its warning; every
 * other map stays in the order of the numbers.
 */
import {
  type BattlefieldResult,
  FIGURE_WARNINGS,
  type FigureWarning,
} from '@/types/battlefield/Battlefield';

interface IRanked {
  readonly seed: number;
  readonly result: BattlefieldResult;
  /** Every warning shown of the map. */
  readonly warnings: readonly string[];
}

/** How far from even a warned map is; nothing for one without a warning. */
function unevennessOf({ result, warnings }: IRanked): number {
  if (!result.ok || warnings.length === 0) return 0;
  const { figures } = result.battlefield;
  return Math.max(
    ...(Object.keys(FIGURE_WARNINGS) as FigureWarning[]).map(
      (name) => figures[name] / FIGURE_WARNINGS[name],
    ),
  );
}

/** A new list; the one given stays as it is. */
export function warnedFirst<T extends IRanked>(maps: readonly T[]): T[] {
  return [...maps].sort(
    (a, b) =>
      b.warnings.length - a.warnings.length ||
      unevennessOf(b) - unevennessOf(a) ||
      a.seed - b.seed,
  );
}

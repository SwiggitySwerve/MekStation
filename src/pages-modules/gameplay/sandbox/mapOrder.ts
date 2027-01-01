/**
 * The order of a sheet of maps, worst first: failed maps, then maps by their
 * number of warnings, then by the largest of the three differences divided by
 * its warning, then by seed.
 */
import {
  type BattlefieldResult,
  FIGURE_WARNINGS,
  type FigureWarning,
} from '@/types/battlefield/Battlefield';

import { warningsOf } from './MapReport';

/** What a map is ranked by, the first part first; more is worse. */
function rankOf(result: BattlefieldResult): readonly [number, number, number] {
  if (!result.ok) return [1, 0, 0];
  const { battlefield } = result;
  const unevenness = (Object.keys(FIGURE_WARNINGS) as FigureWarning[]).map(
    (name) => battlefield.figures[name] / FIGURE_WARNINGS[name],
  );
  return [0, warningsOf(battlefield).length, Math.max(...unevenness)];
}

/** A new list, worst first; the one given stays as it is. */
export function worstFirst<
  T extends { readonly seed: number; readonly result: BattlefieldResult },
>(maps: readonly T[]): T[] {
  return maps
    .map((map) => ({ map, rank: rankOf(map.result) }))
    .sort(
      (a, b) =>
        b.rank[0] - a.rank[0] ||
        b.rank[1] - a.rank[1] ||
        b.rank[2] - a.rank[2] ||
        a.map.seed - b.map.seed,
    )
    .map(({ map }) => map);
}

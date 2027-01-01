/**
 * What the computer battles on a map came to, in words. It loads no engine, so
 * the setup page can hold it.
 */
import type { IBoardSize } from '@/utils/gameplay/boardShape';

import { edgeName } from '@/components/gameplay/HexMapDisplay/projection';
import { titleWords } from '@/utils/formatting/titleWords';

import type { IMapBattles } from './mapBattles';

/** Fewer decided battles than this name no end. */
const DECIDED_NEEDED = 60;
/** The share of them from which an end is named. */
const SHARE_NAMED = 0.6;

/**
 * The lines of a result: the ends, the forces where they differ, the battles
 * that broke, and whether one end may be better. `size` is that of the map,
 * whose ends are called as it lies on the screen. A share goes with its number
 * of battles, and about `100 / √battles` points of it are chance.
 */
export function battleWords(
  result: IMapBattles,
  forcesDiffer: boolean,
  size?: IBoardSize,
): readonly string[] {
  const { battles, southWins, northWins, draws, stopped } = result;
  const decided = southWins + northWins;
  const better = Math.max(southWins, northWins);
  const named = decided >= DECIDED_NEEDED && better / decided >= SHARE_NAMED;
  const south = edgeName('south', size);
  const north = edgeName('north', size);
  return [
    `${titleWords(south)} won ${southWins}, ${north} ${northWins}, ${draws} drawn. Median ${result.medianTurns} turns.`,
    ...(forcesDiffer
      ? [`Your units won ${result.yourWins}, enemy units ${result.enemyWins}.`]
      : []),
    ...(stopped
      ? [`${stopped} of ${battles} battles stopped with an error.`]
      : []),
    named
      ? `${titleWords(southWins > northWins ? south : north)} may have the better end (${Math.round((better / decided) * 100)}%). With ${battles} battles about ${Math.round(100 / Math.sqrt(battles))} points are chance.`
      : 'No clear side.',
  ];
}

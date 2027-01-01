/**
 * The code behind the start screen, one import per stage of a game. They stand
 * together in a file the page loads first: imported from inside each other,
 * the build packs more of the battle's code twice.
 */

import { loadGameSession } from '@/pages-modules/gameplay/games/GameSessionLoader';
import { loadBattle } from '@/stores/useQuickGameStore.loadBattle';

export const loadScreens = () => import('./QuickGameScreens');
export const loadResults = () =>
  import('@/components/quickgame/QuickGameResults');
export const loadPlay = () => import('./QuickGamePlay');

/**
 * Fetches every later stage, so their steps do not wait. On a slow link the
 * order counts, because files asked for together share it: first the setup
 * alone, which a player who starts at once is waiting for, then the engine, the
 * results and last the battle screen, the largest, which an auto-resolved
 * battle only passes through. A failed fetch is tried again when its stage
 * opens. A player who left during the setup's fetch gets nothing after it:
 * the rest would hold up the page they went to.
 */
export async function preloadQuickGame(left?: AbortSignal): Promise<void> {
  await Promise.allSettled([loadScreens()]);
  if (left?.aborted) return;
  await Promise.allSettled([
    loadBattle(),
    loadResults(),
    loadPlay(),
    loadGameSession(),
  ]);
}

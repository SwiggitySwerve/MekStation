/**
 * The code behind the start screen, one import per stage of a game. They stand
 * together in a file the page loads first: imported from inside each other,
 * the build packs more of the battle's code twice.
 */

import { loadBattle } from '@/stores/useQuickGameStore.loadBattle';

export const loadScreens = () => import('./QuickGameScreens');
export const loadResults = () =>
  import('@/components/quickgame/QuickGameResults');
export const loadPlay = () => import('./QuickGamePlay');

/**
 * Fetches every later stage, so their steps do not wait. The setup comes
 * first and alone: a player who starts at once is waiting for it. A failed
 * fetch is tried again when its stage opens.
 */
export async function preloadQuickGame(): Promise<void> {
  await Promise.allSettled([loadScreens()]);
  await Promise.allSettled([loadBattle(), loadPlay(), loadResults()]);
}

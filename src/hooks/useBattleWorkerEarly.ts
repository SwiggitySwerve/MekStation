import { useEffect } from 'react';

import { loadWorkerEarly } from '@/lib/encounters/battleWorker';

/**
 * Loads the battle engine in a worker while the page offers an automatic
 * battle, so the player does not wait for it after choosing one. The worker
 * goes when the offer ends, unless a battle took it.
 */
export function useBattleWorkerEarly(offered: boolean): void {
  useEffect(() => (offered ? loadWorkerEarly() : undefined), [offered]);
}

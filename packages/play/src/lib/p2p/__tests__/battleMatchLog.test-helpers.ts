import type { IWeapon } from '@/simulation/ai/types';

/**
 * Gives battles the browser match log, as the web app's `localBattleHost.ts`
 * does, without its error toast. Import it for that effect in a test that reads
 * what a battle saved. Also the weapon those battles mount.
 */
import { setInteractiveSessionHost } from '@/engine/InteractiveSession.host';
import { matchLogStorage } from '@/lib/p2p/matchLogStorage';

export function makeWeapon(id: string): IWeapon {
  return {
    id,
    name: 'Medium Laser',
    shortRange: 3,
    mediumRange: 6,
    longRange: 9,
    damage: 5,
    heat: 3,
    minRange: 0,
    ammoPerTon: -1,
    destroyed: false,
  };
}

setInteractiveSessionHost({
  matchLog: matchLogStorage,
  showError: () => {},
});

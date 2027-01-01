/**
 * What the server does at start when no shared game has to be settled first.
 * The match server holds a second copy of the engine and the catalog, so it is
 * loaded only when somebody plays online or a running battle waits. Hydration prebuilds this file into
 * the image; keep what it imports small.
 */
import { matchHostRegistrySlot } from '@/lib/multiplayer/server/matchHostRegistrySlot';
import { readMatchServerWork } from '@/lib/multiplayer/server/matchServerWork';
import { restorePlayerNames } from '@/lib/multiplayer/server/restorePlayerNames';
import { getSQLiteService } from '@/services/persistence/SQLiteService';

export { watchTurnedOff } from './homeDoorRegistry';
export { attachLateHomeDoor } from './lateHomeDoor';
export {
  battlesBeforeApiRequest,
  battlesNamed,
  battlesPutOff,
} from './putOffBattles';

/**
 * Opens the main database, migrations included, and says whether the match
 * server can wait. If so, the start-up sweep is recorded as done: there was
 * nothing to sweep, and a later one would take the matches being played by then
 * for leftovers of the last run. Either way the running battles that can be
 * recovered later are noted, and the sweep leaves them alone.
 */
export async function startWithoutMatchServer(): Promise<boolean> {
  const sqlite = getSQLiteService();
  sqlite.initialize();
  const work = readMatchServerWork(sqlite.getDatabase());
  const slot = matchHostRegistrySlot();
  slot.putOff = work.later;
  if (work.first) return false;
  await restorePlayerNames();
  slot.recoveryRan = true;
  return true;
}

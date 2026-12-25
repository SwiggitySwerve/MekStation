/**
 * What the server does at start when nobody has a shared game to go on with.
 * The match server holds a second copy of the engine and the catalog, so it is
 * loaded only when somebody plays online. Hydration prebuilds this file into
 * the image; keep what it imports small.
 */
import { matchHostRegistrySlot } from '@/lib/multiplayer/server/matchHostRegistrySlot';
import { matchServerHasWork } from '@/lib/multiplayer/server/matchServerWork';
import { restorePlayerNames } from '@/lib/multiplayer/server/restorePlayerNames';
import { getSQLiteService } from '@/services/persistence/SQLiteService';

export { attachLateHomeDoor } from './lateHomeDoor';

/**
 * Opens the main database, migrations included, and says whether the match
 * server can wait. If so, the start-up sweep is recorded as done: there was
 * nothing to sweep, and a later one would take the matches being played by then
 * for leftovers of the last run.
 */
export async function startWithoutMatchServer(): Promise<boolean> {
  const sqlite = getSQLiteService();
  sqlite.initialize();
  if (matchServerHasWork(sqlite.getDatabase())) return false;
  await restorePlayerNames();
  matchHostRegistrySlot().recoveryRan = true;
  return true;
}

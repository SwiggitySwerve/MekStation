import Database from 'better-sqlite3';
import fs from 'node:fs';

import { listUnfinishedHostedEncounterMatchIds } from '@/services/encounter/hostedEncounterLinkTable';

import { UNCHECKED_SQL } from './DurableMatchStore.replays';
import {
  defaultDbPath,
  MATCH_STORE_USER_VERSION,
  shouldUseDurableStore,
  STALE_LOBBY_AGE_MS,
  STALE_LOBBY_SQL,
} from './matchDatabaseFile';
import { listUnrecordedMissions } from './unrecordedMissions';

/**
 * Whether `bootstrapMultiplayerServer` would find anything to do: a running
 * match to recover, a stale lobby to remove, a hosted encounter to finish, a
 * co-op battle to put on its campaign or a replay to save. Asks for exactly what those steps read, and changes nothing.
 * A database of another version, or one that cannot be read, counts as work:
 * the store then opens it at start, and migrates or refuses it as always.
 */
export function matchServerHasWork(mainDatabase: Database.Database): boolean {
  if (!shouldUseDurableStore()) return false;
  const file = defaultDbPath();
  if (!fs.existsSync(file)) return false;
  let matches: Database.Database | undefined;
  try {
    matches = new Database(file, { readonly: true });
    if (
      matches.pragma('user_version', { simple: true }) !==
      MATCH_STORE_USER_VERSION
    )
      return true;
    const cutoff = new Date(Date.now() - STALE_LOBBY_AGE_MS).toISOString();
    return (
      matches
        .prepare("SELECT 1 FROM mp_matches WHERE status = 'active' LIMIT 1")
        .get() !== undefined ||
      matches.prepare(STALE_LOBBY_SQL).get(cutoff) !== undefined ||
      matches.prepare(UNCHECKED_SQL).get() !== undefined ||
      listUnfinishedHostedEncounterMatchIds(mainDatabase).length > 0 ||
      listUnrecordedMissions(matches, mainDatabase).length > 0
    );
  } catch {
    return true;
  } finally {
    matches?.close();
  }
}

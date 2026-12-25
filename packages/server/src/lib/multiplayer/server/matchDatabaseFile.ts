/**
 * Where the match database is, whether this process uses it, and what the
 * server's start asks it. Apart from the store, so that a start with nothing to
 * recover (`soloStart.ts`) reads it without loading the engine.
 */
import { GameEventType } from '@/types/gameplay/GameSessionInterfaces';

/**
 * True when the running process should use the durable SQLite store.
 *
 * Resolution order:
 *   1. `MULTIPLAYER_STORE` env var — explicit override
 *      (`durable` | `memory`). Lets a deploy or a stress test force a
 *      backend regardless of `NODE_ENV`.
 *   2. `NODE_ENV === 'production'` → durable; anything else → memory.
 *
 * Test runs (`NODE_ENV === 'test'`) always get the in-memory store
 * unless `MULTIPLAYER_STORE=durable` is set explicitly — the durable
 * store's own contract suite sets it per-test via direct construction.
 */
export function shouldUseDurableStore(): boolean {
  const override = process.env.MULTIPLAYER_STORE?.toLowerCase();
  if (override === 'durable') return true;
  if (override === 'memory') return false;
  return process.env.NODE_ENV === 'production';
}

/**
 * Default on-disk location for the multiplayer match database.
 * Resolved lazily (not at module-eval time) so a test or deploy can
 * set `MULTIPLAYER_DB_PATH` before the first store is constructed.
 */
export function defaultDbPath(): string {
  return process.env.MULTIPLAYER_DB_PATH || './data/multiplayer-matches.db';
}

/**
 * The match database's version, stamped on every open. A schema change that an
 * older build must not open raises it; such a build then refuses the file.
 * 2: entries are signed. A version 1 build would add unsigned entries to a
 * signed match.
 */
export const MATCH_STORE_USER_VERSION = 2;

export const EVENTS_SUPERSEDED_TABLE = 'mp_match_events_superseded';

/**
 * How long a lobby that never started stays after its last change before
 * `removeStaleLobbies` removes it. Finished and running matches have no age
 * limit.
 */
export const STALE_LOBBY_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/** The lobbies `removeStaleLobbies` may remove; `?` is the age cutoff. */
export const STALE_LOBBY_SQL = `
  SELECT match_id FROM mp_matches AS m
  WHERE status = 'lobby' AND updated_at < ?
    AND json_extract(meta_json, '$.coopCampaign') IS NULL
    AND json_extract(meta_json, '$.coopMission') IS NULL
    AND NOT EXISTS (
      SELECT 1 FROM mp_match_events AS e
      WHERE e.match_id = m.match_id
        AND COALESCE(json_extract(e.event_json, '$.type'), '')
          NOT IN ('${GameEventType.GameCreated}', '${GameEventType.GameStarted}')
    )
    AND NOT EXISTS (
      SELECT 1 FROM ${EVENTS_SUPERSEDED_TABLE} AS s WHERE s.match_id = m.match_id
    )
    AND NOT EXISTS (
      SELECT 1 FROM mp_combat_outcome_outbox AS o WHERE o.match_id = m.match_id
    )
`;

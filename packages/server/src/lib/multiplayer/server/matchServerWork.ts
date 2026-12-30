import Database from 'better-sqlite3';
import fs from 'node:fs';

import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';

import { isAutoReleasableSpectatorSeat } from '@/lib/multiplayer/server/lobby/spectatorSeats';
import { listUnfinishedHostedEncounterMatchIds } from '@/services/encounter/hostedEncounterLinkTable';
import { GameEventType } from '@/types/gameplay/GameSessionInterfaces';

import type { IPutOffBattle } from './matchHostRegistrySlot';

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
 * Every running match, and whether it may have ended: an ending may be stored
 * although the server stopped before it closed the match. Looks for the ending's
 * name anywhere in an event, which is quicker than reading the event and never
 * misses one.
 */
const RUNNING_SQL = `
  SELECT m.match_id AS matchId, m.meta_json AS meta,
    EXISTS (
      SELECT 1 FROM mp_match_events AS e
      WHERE e.match_id = m.match_id
        AND instr(e.event_json, '${GameEventType.GameEnded}') > 0
    ) OR EXISTS (
      SELECT 1 FROM mp_combat_outcome_outbox AS o WHERE o.match_id = m.match_id
    ) AS mayHaveEnded
  FROM mp_matches AS m
  WHERE m.status = 'active'
  ORDER BY m.created_at
`;

/** What the start-up sweep has to do, and what of it can wait. */
export interface IMatchServerWork {
  /** Something must be done before anybody is answered. */
  readonly first: boolean;
  /**
   * The running battles that can be recovered once the server listens.
   * Recovering one closes no match, finishes no encounter, settles no mission,
   * saves no replay and changes no seat, so only a request about the battle,
   * its co-op session or its campaign has to wait for it.
   */
  readonly later: ReadonlyMap<string, IPutOffBattle>;
}

const NOTHING: IMatchServerWork = { first: false, later: new Map() };
const EVERYTHING: IMatchServerWork = { first: true, later: new Map() };

/**
 * What `bootstrapMultiplayerServer` would find to do: running matches to
 * recover, a stale lobby to remove, a hosted encounter to finish, a co-op
 * battle to put on its campaign or a replay to save. Asks for exactly what those
 * steps read, and changes nothing. With a database of another version, or one
 * that cannot be read, nothing can wait: the store then opens it at start, and
 * migrates or refuses it as always.
 */
export function readMatchServerWork(
  mainDatabase: Database.Database,
): IMatchServerWork {
  if (!shouldUseDurableStore()) return NOTHING;
  const file = defaultDbPath();
  if (!fs.existsSync(file)) return NOTHING;
  let matches: Database.Database | undefined;
  try {
    matches = new Database(file, { readonly: true });
    if (
      matches.pragma('user_version', { simple: true }) !==
      MATCH_STORE_USER_VERSION
    )
      return EVERYTHING;
    const running = matches.prepare(RUNNING_SQL).all() as readonly {
      readonly matchId: string;
      readonly meta: string;
      readonly mayHaveEnded: number;
    }[];
    const later = new Map<string, IPutOffBattle>();
    for (const { matchId, meta: json, mayHaveEnded } of running) {
      const meta = JSON.parse(json) as IMatchMeta;
      // The sweep releases these seats, and the list of battles counts them.
      const leftSeats = (meta.seats ?? []).some((seat) =>
        isAutoReleasableSpectatorSeat(seat, meta),
      );
      if (mayHaveEnded || leftSeats) continue;
      const { sessionId, campaignId } = meta.coopMission ?? {};
      later.set(matchId, {
        names: [
          matchId,
          sessionId,
          campaignId ?? meta.coopCampaign?.campaignId,
        ].filter((name) => name !== undefined),
      });
    }
    const cutoff = new Date(Date.now() - STALE_LOBBY_AGE_MS).toISOString();
    const first =
      later.size < running.length ||
      matches.prepare(STALE_LOBBY_SQL).get(cutoff) !== undefined ||
      matches.prepare(UNCHECKED_SQL).get() !== undefined ||
      // The encounter of a battle that goes on is not finished yet.
      listUnfinishedHostedEncounterMatchIds(mainDatabase).some(
        (matchId) => !later.has(matchId),
      ) ||
      listUnrecordedMissions(matches, mainDatabase).length > 0;
    return { first, later };
  } catch {
    return EVERYTHING;
  } finally {
    matches?.close();
  }
}

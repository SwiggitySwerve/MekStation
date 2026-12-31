import Database from 'better-sqlite3';
import fs from 'node:fs';

import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';

import { listUnfinishedHostedEncounterMatchIds } from '@/services/encounter/hostedEncounterLinkTable';
import { GameEventType } from '@/types/gameplay/GameSessionInterfaces';

import type { IPutOffBattle } from './matchHostRegistrySlot';

import { UNCHECKED_SQL } from './DurableMatchStore.replays';
import { leftoverSpectatorCount } from './lobby/spectatorBootSweep';
import {
  defaultDbPath,
  MATCH_STORE_USER_VERSION,
  shouldUseDurableStore,
  STALE_LOBBY_AGE_MS,
  STALE_LOBBY_SQL,
} from './matchDatabaseFile';
import { listUnrecordedMissions } from './unrecordedMissions';

/**
 * Every running match, and whether its own rows say that it has to be recovered
 * before anybody is answered; `readMatchServerWork` adds the reasons outside
 * them. One is a move that was stored but not sent when the server died. The
 * other is an ending that may be stored although the match was not closed. That
 * looks for the ending's name anywhere in an event, which is quicker than
 * reading the event and never misses one. In the order they were stored, like
 * the sweep: the clock may have been set back.
 */
const RUNNING_SQL = `
  SELECT m.match_id AS matchId, m.meta_json AS meta,
    EXISTS (
      SELECT 1 FROM mp_match_events AS e
      WHERE e.match_id = m.match_id
        AND instr(e.event_json, '${GameEventType.GameEnded}') > 0
    ) OR EXISTS (
      SELECT 1 FROM mp_combat_outcome_outbox AS o WHERE o.match_id = m.match_id
    ) OR EXISTS (
      SELECT 1 FROM mp_match_outbox AS p
      WHERE p.match_id = m.match_id AND p.published_at IS NULL
    ) AS cannotWait
  FROM mp_matches AS m
  WHERE m.status = 'active'
  ORDER BY m.rowid
`;

/**
 * The co-op sessions of a campaign, and its missions, which open their session.
 * The first session opened after a start answers for the campaign, so none may
 * open before the one its battle belongs to. Closed ones count: some can still
 * be opened.
 */
const CAMPAIGN_MATCHES_SQL = `
  SELECT match_id FROM mp_matches
  WHERE ? IN (
    json_extract(meta_json, '$.coopCampaign.campaignId'),
    json_extract(meta_json, '$.coopMission.campaignId')
  )
`;

/** What the start-up sweep has to do, and what of it can wait. */
export interface IMatchServerWork {
  /** Something must be done before anybody is answered. */
  readonly first: boolean;
  /**
   * The running battles that can be recovered once the server listens.
   * Recovering one closes no match, finishes no encounter, settles no mission,
   * saves no replay, changes no seat and sends no move, so only a request about
   * the battle, its campaign or another match of that has to wait for it.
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
      readonly cannotWait: number;
    }[];
    const matchesOf = matches.prepare(CAMPAIGN_MATCHES_SQL).pluck();
    const battles = running.map(({ matchId, meta: json, cannotWait }) => {
      const meta = JSON.parse(json) as IMatchMeta;
      const { sessionId, campaignId = meta.coopCampaign?.campaignId } =
        meta.coopMission ?? {};
      // The sweep releases these seats, and the list of battles counts them.
      const now = !!cannotWait || leftoverSpectatorCount(meta) > 0;
      return { matchId, sessionId, campaignId, now };
    });
    // The battles of a campaign stay in order: the first one recovered opens
    // the session that answers for it.
    const campaignsNow = new Set(
      battles.filter(({ now }) => now).map(({ campaignId }) => campaignId),
    );
    const later = new Map<string, IPutOffBattle>();
    for (const { matchId, sessionId, campaignId, now } of battles) {
      if (now || (campaignId !== undefined && campaignsNow.has(campaignId)))
        continue;
      const names = [matchId, sessionId, campaignId].filter(
        (name) => name !== undefined,
      );
      if (campaignId !== undefined)
        names.push(...(matchesOf.all(campaignId) as string[]));
      later.set(matchId, { names: Array.from(new Set(names)) });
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

/**
 * The finished co-op missions a campaign still waits for: the server stopped
 * between the battle's end and its record, or could not save it then. Read
 * straight from both databases, because a start asks before it loads the match
 * server (`matchServerWork.ts`), and the start-up sweep settles this same list.
 */
import type Database from 'better-sqlite3';

import { campaignStreamRef } from '@/lib/campaign/sync/campaignBranchRule';
import { readDurableCampaignArtifactUse } from '@/lib/interventions/GmCampaignArtifactUseDurable';
import { readCampaignMigrationMarker } from '@/services/campaignPersistence/CampaignMigrationMarkerStore';
import { hasCampaignRecord } from '@/services/campaignPersistence/campaignTraces';

import { hasGameEndedSql } from './DurableMatchStore.replays';

/** Closed missions of sessions that can still be opened to settle them. */
const CLOSED_MISSIONS_SQL = `
  SELECT m.match_id AS matchId,
    json_extract(m.meta_json, '$.coopMission.campaignId') AS campaignId,
    s.match_id AS sessionId
  FROM mp_matches AS m
  JOIN mp_matches AS s
    ON s.match_id = json_extract(m.meta_json, '$.coopMission.sessionId')
  WHERE m.status = 'completed'
    AND json_extract(s.meta_json, '$.coopSessionEndedAt') IS NULL
    AND (@sessionId IS NULL OR s.match_id = @sessionId)
`;

const HAS_ENDING_SQL = `
  SELECT 1 FROM mp_matches AS m WHERE m.match_id = ? AND ${hasGameEndedSql('m')}
`;

// Leave unreadable rows for the authority check. A damaged save can be
// repaired after End, while one written by a newer version must still wait.
const COUNTED_BATTLES_SQL = `
  SELECT value FROM campaigns, json_each(
    CASE WHEN json_valid(campaigns.payload) THEN campaigns.payload END,
    '$.body.processedBattleIds'
  )
  WHERE campaigns.id = ?
`;

export interface IUnrecordedMission {
  readonly matchId: string;
  readonly campaignId: string;
  readonly sessionId: string;
}

/**
 * Missions with a stored ending that are not on their campaign. Left out are
 * those the server never records: of a campaign that is deleted or has no
 * shared log, of a session its host ended, and results the game master
 * withdrew. Reads each campaign once, and events only of missions that are not
 * counted.
 */
export function listUnrecordedMissions(
  matches: Database.Database,
  main: Database.Database,
  sessionId: string | null = null,
): readonly IUnrecordedMission[] {
  // A session may close even when another campaign's save is unreadable.
  const missions = matches
    .prepare(CLOSED_MISSIONS_SQL)
    .all({ sessionId }) as readonly IUnrecordedMission[];
  const countedBattles = new Map<string, ReadonlySet<unknown> | null>();
  /** Null for a campaign the server cannot record on. */
  const countedOn = (campaignId: string): ReadonlySet<unknown> | null => {
    const known = countedBattles.get(campaignId);
    if (known !== undefined) return known;
    const read = readCampaignMigrationMarker(campaignId, main);
    const counted =
      read.kind === 'ok' &&
      read.marker.state === 'journal' &&
      // A deleted campaign leaves its marker behind.
      hasCampaignRecord(main, campaignId)
        ? new Set(main.prepare(COUNTED_BATTLES_SQL).pluck().all(campaignId))
        : null;
    countedBattles.set(campaignId, counted);
    return counted;
  };
  return missions.filter(({ matchId, campaignId }) => {
    const counted = countedOn(campaignId);
    return (
      counted !== null &&
      !counted.has(matchId) &&
      matches.prepare(HAS_ENDING_SQL).get(matchId) !== undefined &&
      readDurableCampaignArtifactUse(campaignStreamRef(campaignId), {
        artifactKind: 'salvage',
        artifactId: matchId,
      }) === null
    );
  });
}

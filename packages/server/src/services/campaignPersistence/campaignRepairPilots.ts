/**
 * Repair shares pilots. A pilot keeps the one career record for each match,
 * along with anything earned elsewhere. The damaged campaign's XP receipts
 * are immutable. Only a first repair takes back experience since the save.
 *
 * Like the receipts, a journal marker survives deleting the playable row.
 * A second repair inherits the previous copy's paid total, capped at the
 * recount so later battles on that copy do not swallow new earnings.
 */
import type Database from 'better-sqlite3';

import type { ICampaignRepairOrigin } from '@/lib/campaign/authority/campaignCutoverMarker';
import type { IRepairSave } from '@/types/campaign/CampaignRepair';
import type {
  SerializedCampaign,
  SerializedCampaignBody,
} from '@/types/campaign/SerializedCampaign';

import { pilotHeldBySoloWorkspace } from '@/api-routes/legacySoloWorkspaceGuard';

import {
  latestCampaignRepair,
  readCampaignMigrationMarker,
  writeCampaignMigrationMarker,
} from './CampaignMigrationMarkerStore';

const earnedByPilot = (body: SerializedCampaignBody) =>
  Object.fromEntries(
    (body.rosterProjection?.pilots ?? []).map((p) => [
      p.pilotId,
      p.campaignXpEarned ?? 0,
    ]),
  );

export function repairOrigin(
  { campaignId, version }: SerializedCampaign,
  body: SerializedCampaignBody,
): ICampaignRepairOrigin {
  const again = body.battleCorrections?.at(-1)?.lost.recountedBattleIds ?? [];
  return {
    campaignId,
    version,
    ...(!again.length && { earned: earnedByPilot(body) }),
  };
}

/** Close the shared part of a repair at the save that counts its last result. */
export function recordRepairRecount(
  db: Database.Database,
  { campaignId, body }: SerializedCampaign,
  battles: readonly string[],
): void {
  const repair = body.battleCorrections?.findLast(
    (change) => 'repairOf' in change && !!change.repairOf,
  );
  const again = repair?.lost.recountedBattleIds;
  if (
    !again?.some((id) => battles.includes(id)) ||
    !again.every((id) => body.processedBattleIds?.includes(id))
  )
    return;
  const read = readCampaignMigrationMarker(campaignId, db);
  if (
    read.kind !== 'ok' ||
    !read.marker.repairOf ||
    read.marker.repairOf.earned
  )
    return;
  writeCampaignMigrationMarker(
    {
      ...read.marker,
      repairOf: { ...read.marker.repairOf, earned: earnedByPilot(body) },
    },
    db,
  );
}

export function creditRepairPilots(
  db: Database.Database,
  origin: ICampaignRepairOrigin,
  body: SerializedCampaignBody,
  source: IRepairSave['source'],
): void {
  const previous = latestCampaignRepair(
    db,
    origin.campaignId,
    origin.version,
  )?.campaignId;
  const prior = previous && readCampaignMigrationMarker(previous, db);
  const cap =
    prior && prior.kind === 'ok' ? prior.marker.repairOf?.earned : undefined;
  const credits = db
    .prepare(
      `SELECT pilot_id AS pilotId, credited FROM pilot_campaign_xp WHERE campaign_id=?`,
    )
    .all(previous ?? origin.campaignId) as {
    pilotId: string;
    credited: number;
  }[];
  const roster = earnedByPilot(body);
  const debit = db.prepare(
    'UPDATE pilots SET xp=max(0,xp-?), total_xp_earned=max(0,total_xp_earned-?) WHERE id=?',
  );
  const carry = db.prepare(
    'INSERT INTO pilot_campaign_xp (pilot_id,campaign_id,credited) VALUES (?,?,?)',
  );
  const loss = body.battleCorrections?.at(-1)?.lost;
  const lost = JSON.stringify(loss?.battleIds ?? []);
  const lostBattle = db.prepare(`
    SELECT 1 FROM pilots, json_each(battle_records) AS battle
     WHERE pilots.id = ? AND json_extract(battle.value, '$.campaignId') = ?
       AND json_extract(battle.value, '$.matchId') IN (SELECT value FROM json_each(?))
     LIMIT 1`);
  for (const { pilotId, credited } of credits) {
    if (pilotHeldBySoloWorkspace(db, pilotId)) continue;
    let kept = credited;
    if (previous) {
      if (cap) kept = Math.min(credited, cap[pilotId] ?? 0);
    } else if (source !== 'record') {
      // A pilot hired after the fallback is absent from its roster. Only a
      // battle actually lost here can take credit from an absent pilot.
      if (
        !Object.hasOwn(roster, pilotId) &&
        !lostBattle.get(pilotId, origin.campaignId, lost)
      )
        continue;
      kept = Math.min(credited, roster[pilotId] ?? 0);
      const gained = credited - kept;
      if (gained) debit.run(gained, gained, pilotId);
    }
    if (Object.hasOwn(roster, pilotId)) carry.run(pilotId, body.id, kept);
  }
}

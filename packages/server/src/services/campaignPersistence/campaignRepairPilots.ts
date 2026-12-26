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

import type { ICampaignBattleSave } from './CampaignBattleSaves';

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
  salvage: readonly string[],
): ICampaignRepairOrigin {
  // A result waiting in a backup may be counted for the first time on
  // this copy. Its receipt must survive deleting the copy too.
  const waiting = body.pendingBattleOutcomes?.map(({ matchId }) => matchId);
  return {
    campaignId,
    version,
    ...(salvage.length && { salvage }),
    ...(waiting?.length ? { waiting } : { earned: earnedByPilot(body) }),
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
  if (!repair) return;
  const read = readCampaignMigrationMarker(campaignId, db);
  if (read.kind !== 'ok' || !read.marker.repairOf) return;
  const inherited =
    read.marker.repairOf.waiting ?? repair.lost.recountedBattleIds;
  if (
    !inherited.some((id) => battles.includes(id)) ||
    !inherited.every((id) => body.processedBattleIds?.includes(id))
  )
    return;
  const earned = earnedByPilot(body);
  // Spent credit may include later battles the fallback lost altogether.
  // Once the recount is complete, only its own earnings can offset future XP.
  if (repair.lost.battleIds.length || read.marker.repairOf.prepaid) {
    const cap = db.prepare(
      'UPDATE pilot_campaign_xp SET credited = ? WHERE campaign_id = ? AND pilot_id = ? AND credited > ?',
    );
    for (const [pilotId, amount] of Object.entries(earned)) {
      cap.run(amount, campaignId, pilotId, amount);
    }
  }
  // Later corrections can lower the actual award. Release the excess
  // receipt, but keep the initial paid limit in case the result changes back.
  if (read.marker.repairOf.earned) return;
  writeCampaignMigrationMarker(
    {
      ...read.marker,
      repairOf: { ...read.marker.repairOf, earned },
    },
    db,
  );
}

/** Only unspent credit from this campaign can be taken back. A purchase
 * can exhaust the balance before an outside award arrives. */
export function reclaimablePilotXp(
  xp: number,
  total: number,
  credited: number,
  retained: number,
  saved?: ICampaignBattleSave['pilots'][number],
): number {
  const outsideAtSave = saved
    ? Number(saved.pilot.total_xp_earned) - (saved.credited ?? 0)
    : 0;
  const outsideGains = Math.max(0, total - credited - outsideAtSave);
  return Math.min(
    Math.max(0, credited - retained),
    Math.max(0, xp - outsideGains),
  );
}

export function creditRepairPilots(
  db: Database.Database,
  origin: ICampaignRepairOrigin,
  body: SerializedCampaignBody,
  source: IRepairSave['source'],
  savedPilots: ICampaignBattleSave['pilots'],
): ICampaignRepairOrigin {
  const prepaid = new Map<string, number>();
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
      `SELECT pilot_id AS pilotId, credited, pilots.xp, pilots.total_xp_earned AS total
         FROM pilot_campaign_xp JOIN pilots ON pilots.id = pilot_id
        WHERE campaign_id = ?`,
    )
    .all(previous ?? origin.campaignId) as {
    pilotId: string;
    credited: number;
    xp: number;
    total: number;
  }[];
  const roster = earnedByPilot(body);
  // Use the vault receipt here. A browser may send the pilot credit
  // before the campaign save, while its saved roster still trails by one.
  const pilotsAtSave = new Map(
    savedPilots.map((saved) => [saved.pilot.id, saved]),
  );
  const debit = db.prepare(
    'UPDATE pilots SET xp=xp-?, total_xp_earned=max(0,total_xp_earned-?) WHERE id=?',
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
  for (const { pilotId, credited, xp, total } of credits) {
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
      // The vault keeps purchased skills. Only experience actually taken
      // back may be paid again when a pending battle is recounted.
      const retained = Math.min(credited, roster[pilotId] ?? 0);
      const reclaimed = reclaimablePilotXp(
        xp,
        total,
        credited,
        retained,
        pilotsAtSave.get(pilotId),
      );
      if (reclaimed > 0) debit.run(reclaimed, reclaimed, pilotId);
      // The pilot receipt can also arrive before the battle record or
      // campaign save. Carry paid credit across that interruption, without
      // holding back the next battle when the credited result was lost.
      const inherited =
        loss?.recountedBattleIds.length ||
        (origin.waiting?.length && !loss?.battleIds.length);
      kept = inherited ? credited - reclaimed : retained;
    }
    if (Object.hasOwn(roster, pilotId)) {
      carry.run(pilotId, body.id, kept);
      if (kept > (roster[pilotId] ?? 0)) prepaid.set(pilotId, kept);
    }
  }
  return prepaid.size
    ? { ...origin, prepaid: Object.fromEntries(prepaid) }
    : origin;
}

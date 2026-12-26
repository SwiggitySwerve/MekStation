/**
 * Repair shares pilots. A pilot keeps the one career record for each match,
 * along with anything earned elsewhere. The damaged campaign's XP receipts
 * are immutable. Reopen only unspent credit from the inherited results.
 *
 * Like the receipts, a journal marker survives deleting the playable row.
 * The last recount separates the inherited award from later play. A purchase
 * survives even a correction that temporarily removes the award.
 */
import type Database from 'better-sqlite3';

import type { ICampaignRepairOrigin } from '@/lib/campaign/authority/campaignCutoverMarker';
import type { IRepairSave } from '@/types/campaign/CampaignRepair';
import type {
  SerializedCampaign,
  SerializedCampaignBody,
} from '@/types/campaign/SerializedCampaign';

import { pilotHeldBySoloWorkspace } from '@/api-routes/legacySoloWorkspaceGuard';
import { BattleCorrectionError } from '@/lib/campaign/battle/battleCorrection';

import type { ICampaignBattleSave } from './CampaignBattleSaves';

import {
  campaignRepairLine,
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

/** Older markers held only the original receipt and its first recount. */
export function repairSpending(
  origin?: ICampaignRepairOrigin,
): Readonly<Record<string, number>> {
  if (origin?.spent) return origin.spent;
  const earned = origin?.earned;
  if (!earned) return {};
  return Object.fromEntries(
    Object.entries(origin.prepaid ?? {}).map(([pilotId, amount]) => [
      pilotId,
      Math.min(amount, earned[pilotId] ?? 0),
    ]),
  );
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
  const origin = read.marker.repairOf;
  const earned = earnedByPilot(body);
  const spent = { ...repairSpending(origin) };
  const cap = db.prepare(
    'UPDATE pilot_campaign_xp SET credited = ? WHERE campaign_id = ? AND pilot_id = ? AND credited > ?',
  );
  for (const [pilotId, amount] of Object.entries(earned)) {
    // The original receipt can include lost battles. Confirm only the part
    // of it that the inherited results actually earned on their first count.
    if (!origin.earned && origin.prepaid?.[pilotId]) {
      spent[pilotId] = Math.max(
        spent[pilotId] ?? 0,
        Math.min(origin.prepaid[pilotId], amount),
      );
    }
    // A later correction may release the receipt for fresh battles without
    // undoing a purchase that relied on the previous result.
    cap.run(amount, campaignId, pilotId, amount);
  }
  writeCampaignMigrationMarker(
    {
      ...read.marker,
      repairOf: { ...origin, earned, spent },
    },
    db,
  );
}

export class UncertainPilotCredit extends BattleCorrectionError {
  constructor() {
    super(
      'The records cannot show how much of a pilot’s experience came from these battles.',
    );
  }
}

/**
 * Remove only the excess campaign award still in the pilot's balance.
 * Protect lifetime earnings outside this campaign since the saved baseline.
 * A late hire's first receipt supplies that baseline. For an older receipt
 * without one, proceed only if every possible baseline gives the same debit.
 */
export function reclaimablePilotXp(
  xp: number,
  total: number,
  credited: number,
  retained: number,
  saved?: ICampaignBattleSave['pilots'][number],
  beforeCredit?: number,
): number {
  const outside = total - credited;
  const reversible = (baseline: number) =>
    Math.min(
      Math.max(0, credited - retained),
      Math.max(0, xp - Math.max(0, outside - baseline)),
    );
  const baseline = saved
    ? Number(saved.pilot.total_xp_earned) - (saved.credited ?? 0)
    : beforeCredit;
  if (baseline !== undefined && Number.isSafeInteger(baseline))
    return reversible(baseline);
  if (reversible(0) !== reversible(outside)) throw new UncertainPilotCredit();
  return reversible(0);
}

/** A receipt covers one complete group of waiting results. It cannot
 * establish how much a subset paid. A disjoint group is a later battle. */
function sameRecount(
  waiting: readonly string[] = [],
  prior: readonly string[] = [],
): boolean {
  if (
    !Array.isArray(prior) ||
    !prior.every((id) => typeof id === 'string' && id.trim())
  )
    throw new UncertainPilotCredit();
  const shared = new Set(prior.filter((id) => waiting.includes(id)));
  if (!shared.size) return false;
  if (shared.size !== waiting.length || shared.size !== prior.length)
    throw new UncertainPilotCredit();
  return true;
}

/** Follow corrections through deleted copies, stopping before later play. */
function previousRecount(db: Database.Database, origin: ICampaignRepairOrigin) {
  let previous: string | undefined;
  for (const copy of campaignRepairLine(
    db,
    origin.campaignId,
    origin.version,
  )) {
    if (!sameRecount(origin.waiting, copy.waiting)) {
      if (previous) break;
      if (origin.waiting?.length || copy.waiting?.length)
        throw new UncertainPilotCredit();
    }
    previous = copy.campaignId;
  }
  return previous;
}

/** Reading the plan is safe during preview. Commit only in the journal transaction. */
export function planRepairPilots(
  db: Database.Database,
  origin: ICampaignRepairOrigin,
  body: SerializedCampaignBody,
  source: IRepairSave['source'],
  savedPilots: ICampaignBattleSave['pilots'],
) {
  const prepaid = new Map<string, number>();
  const previous = previousRecount(db, origin);
  const prior = readCampaignMigrationMarker(previous ?? origin.campaignId, db);
  const priorOrigin = prior.kind === 'ok' ? prior.marker.repairOf : undefined;
  // A damaged copy can itself be the source. Its purchase survives a
  // zero-point correction only for the result that is being reopened.
  const shared = previous || sameRecount(origin.waiting, priorOrigin?.waiting);
  const spent = { ...repairSpending(shared ? priorOrigin : undefined) };
  const counted = previous ? priorOrigin?.earned : undefined;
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
  const changes: { pilotId: string; reclaimed: number; kept?: number }[] = [];
  const loss = body.battleCorrections?.at(-1)?.lost;
  const lost = JSON.stringify(loss?.battleIds ?? []);
  const lostBattle = db.prepare(`
    SELECT 1 FROM pilots, json_each(battle_records) AS battle
     WHERE pilots.id = ? AND json_extract(battle.value, '$.campaignId') = ?
       AND json_extract(battle.value, '$.matchId') IN (SELECT value FROM json_each(?))
     LIMIT 1`);
  for (const { pilotId, credited, xp, total } of credits) {
    if (pilotHeldBySoloWorkspace(db, pilotId)) continue;
    // A deleted copy may have played on. Only its inherited results
    // belong to this repair, even when the latest award dropped to zero.
    const award = counted
      ? Math.min(credited, counted[pilotId] ?? 0)
      : credited;
    const paid = spent[pilotId] ?? 0;
    let kept = Math.max(paid, award);
    let reclaimed = 0;
    if (previous ? counted && origin.waiting?.length : source !== 'record') {
      // A pilot hired after the fallback is absent from its roster. Only a
      // battle actually lost here can take credit from an absent pilot.
      if (
        !Object.hasOwn(roster, pilotId) &&
        (previous || !lostBattle.get(pilotId, origin.campaignId, lost))
      )
        continue;
      const retained = Math.max(paid, roster[pilotId] ?? 0);
      reclaimed = reclaimablePilotXp(
        xp,
        total,
        award,
        retained,
        pilotsAtSave.get(pilotId),
        prior.kind === 'ok'
          ? prior.marker.pilotXpBeforeCredit?.[pilotId]
          : undefined,
      );
      // A receipt can precede both the battle record and the campaign
      // save. Keep it for a waiting result, never for a lost battle.
      const inherited =
        previous ||
        loss?.recountedBattleIds.length ||
        (origin.waiting?.length && !loss?.battleIds.length);
      kept = inherited
        ? Math.max(paid, award - reclaimed)
        : Math.min(award, retained);
      // A purchase may have been made just before deletion. This award
      // was already confirmed by a recount on the previous copy.
      if (counted && kept > retained) spent[pilotId] = kept;
    }
    if (Object.hasOwn(roster, pilotId)) {
      changes.push({ pilotId, reclaimed, kept });
      if (kept > (roster[pilotId] ?? 0)) prepaid.set(pilotId, kept);
    } else if (reclaimed) changes.push({ pilotId, reclaimed });
  }
  return (): ICampaignRepairOrigin => {
    const debit = db.prepare(
      'UPDATE pilots SET xp=xp-?, total_xp_earned=max(0,total_xp_earned-?) WHERE id=?',
    );
    const carry = db.prepare(
      'INSERT INTO pilot_campaign_xp (pilot_id,campaign_id,credited) VALUES (?,?,?)',
    );
    for (const { pilotId, reclaimed, kept } of changes) {
      if (reclaimed) debit.run(reclaimed, reclaimed, pilotId);
      if (kept !== undefined) carry.run(pilotId, body.id, kept);
    }
    return {
      ...origin,
      ...(Object.keys(spent).length && { spent }),
      ...(prepaid.size && { prepaid: Object.fromEntries(prepaid) }),
    };
  };
}

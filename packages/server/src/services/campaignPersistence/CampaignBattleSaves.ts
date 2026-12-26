/**
 * Keeps the campaign as it was before a battle counted, and brings back what
 * a campaign's record does not hold: its pilots' own records and the designs
 * assigned to its units. `campaignBattleCorrection.ts` decides when.
 *
 * A save is kept in the transaction that counts the battle, so a counted
 * battle has one or was counted before this existed.
 */
import type Database from 'better-sqlite3';

import { gunzipSync, gzipSync } from 'node:zlib';

import type { IPilotAward } from '@/types/award/AwardInterfaces';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';
import type { IAppliedCombatOutcome } from '@/types/combat/CombatOutcome';
import type { IPilotBattleRecord } from '@/types/pilot';

import { pilotHeldBySoloWorkspace } from '@/api-routes/legacySoloWorkspaceGuard';
import { newlyCountedBattles } from '@/lib/campaign/battle/battleCorrection';
import {
  planPilotXpReversal,
  reversedXp,
} from '@/services/pilots/campaignPilotXp';
import {
  pilotReversals,
  recordPilotReversal,
} from '@/services/pilots/pilotExperienceJournal';

import {
  readCampaignMigrationMarker,
  writeCampaignMigrationMarker,
} from './CampaignMigrationMarkerStore';
import { recordRepairRecount, repairSpending } from './campaignRepairPilots';
import { deleteCampaignUnitConstructions } from './CampaignUnitConstructionStore';
import { findSoloWorkspace } from './SoloWorkspaceStore';

/** Older saves are dropped: going back further loses too much to be of use. */
const KEPT_SAVES = 10;

const DESIGN_TABLES = [
  'campaign_unit_assignment',
  'campaign_unit_construction',
] as const;

type Row = Readonly<Record<string, string | number | null>>;

interface IPilotSave {
  readonly pilot: Row;
  readonly abilities: readonly Row[];
  /** `pilot_campaign_xp.credited` of this campaign, null without a row. */
  readonly credited: number | null;
}

export interface ICampaignBattleSave {
  readonly record: SerializedCampaign;
  /** The results the next save counted, in their order. */
  readonly outcomes: readonly IAppliedCombatOutcome[];
  readonly pilots: readonly IPilotSave[];
  readonly designs: Readonly<Record<string, readonly Row[]>>;
  /** Head of the campaign's log on the root branch; 0 without one. */
  readonly journalRevision: number;
}

function insert(db: Database.Database, table: string, row: Row): void {
  const columns = Object.keys(row);
  db.prepare(
    `INSERT INTO ${table} (${columns.map((name) => `"${name}"`).join(', ')})
     VALUES (${columns.map(() => '?').join(', ')})`,
  ).run(...Object.values(row));
}

function readPilot(
  db: Database.Database,
  campaignId: string,
  pilotId: string,
): IPilotSave | null {
  const pilot = db.prepare('SELECT * FROM pilots WHERE id = ?').get(pilotId) as
    | Row
    | undefined;
  if (!pilot) return null;
  const credited = db
    .prepare(
      'SELECT credited FROM pilot_campaign_xp WHERE pilot_id = ? AND campaign_id = ?',
    )
    .pluck()
    .get(pilotId, campaignId) as number | undefined;
  return {
    pilot,
    abilities: db
      .prepare('SELECT * FROM pilot_abilities WHERE pilot_id = ?')
      .all(pilotId) as Row[],
    credited: credited ?? null,
  };
}

/** The stored campaign `payload` with what its record does not hold. */
function saveOf(
  db: Database.Database,
  payload: string,
  outcomes: ICampaignBattleSave['outcomes'],
): ICampaignBattleSave {
  const record = JSON.parse(payload) as SerializedCampaign;
  const { campaignId } = record;
  return {
    record,
    outcomes,
    pilots: (record.body.rosterProjection?.pilots ?? []).flatMap(
      ({ pilotId }) => readPilot(db, campaignId, pilotId) ?? [],
    ),
    designs: Object.fromEntries(
      DESIGN_TABLES.map((table) => [
        table,
        db
          .prepare(`SELECT * FROM ${table} WHERE campaign_id = ?`)
          .all(campaignId) as Row[],
      ]),
    ),
    journalRevision:
      (db
        .prepare(
          `SELECT stream_revision FROM event_journal_stream_heads
            WHERE stream_type = 'campaign' AND stream_id = ? AND branch_id = 'root'`,
        )
        .pluck()
        .get(campaignId) as number | undefined) ?? 0,
  };
}

/** The campaign as it is stored now; null without a readable row. */
export function campaignSaveNow(
  db: Database.Database,
  campaignId: string,
): ICampaignBattleSave | null {
  const payload = db
    .prepare(
      'SELECT payload FROM campaigns WHERE id = ? AND json_valid(payload)',
    )
    .pluck()
    .get(campaignId) as string | undefined;
  return payload === undefined ? null : saveOf(db, payload, []);
}

/**
 * Called before `next` replaces the campaign's row, in the same transaction:
 * keeps the row when `next` counts a battle it did not. A Solo workspace
 * settles its battles by itself and keeps none.
 */
export function keepSaveBeforeBattle(
  db: Database.Database,
  next: SerializedCampaign,
): void {
  const { campaignId } = next;
  if (!next.body.processedBattleIds?.length) return;
  const row = db
    .prepare(
      `SELECT version, payload,
              json_extract(payload, '$.body.processedBattleIds') AS counted
         FROM campaigns WHERE id = ? AND json_valid(payload)`,
    )
    .get(campaignId) as
    | { version: number; payload: string; counted: string | null }
    | undefined;
  if (!row) return;
  const battles = newlyCountedBattles(
    { processedBattleIds: JSON.parse(row.counted ?? '[]') as string[] },
    next.body,
  );
  const outcomes = battles.flatMap(
    (id) =>
      next.body.recentlyAppliedOutcomes?.find(
        ({ matchId }) => matchId === id,
      ) ?? [],
  );
  if (outcomes.length === 0 || findSoloWorkspace(db, campaignId)) return;
  // The saved receipt must match the live one after a fallback recount.
  // Otherwise a correction charges the pilot again for a lost battle.
  recordRepairRecount(db, next, battles);
  const save = saveOf(db, row.payload, outcomes);
  db.prepare(
    `INSERT OR REPLACE INTO campaign_battle_saves
       (campaign_id, version, battle_ids, save) VALUES (?, ?, ?, ?)`,
  ).run(
    campaignId,
    row.version,
    JSON.stringify(outcomes.map(({ matchId }) => matchId)),
    gzipSync(JSON.stringify(save)),
  );
  db.prepare(
    `DELETE FROM campaign_battle_saves WHERE campaign_id = ? AND version NOT IN (
       SELECT version FROM campaign_battle_saves WHERE campaign_id = ?
        ORDER BY version DESC LIMIT ${KEPT_SAVES})`,
  ).run(campaignId, campaignId);
}

/** The battles that can be corrected, the newest first. */
export function listCorrectableBattles(
  db: Database.Database,
  campaignId: string,
): readonly string[] {
  return db
    .prepare(
      `SELECT battle.value FROM campaign_battle_saves, json_each(battle_ids) AS battle
        WHERE campaign_id = ? ORDER BY version DESC, battle.key DESC`,
    )
    .pluck()
    .all(campaignId) as string[];
}

interface IKeptBattleRow {
  readonly version: number;
  readonly save: Buffer;
  readonly battle_ids: string;
}

/** The payload and index can tear independently. Only a matching pair can be restored. */
function readKeptBattle(campaignId: string, row: IKeptBattleRow) {
  let ids: string[] | null = null;
  let save: ICampaignBattleSave | null = null;
  try {
    const index: unknown = JSON.parse(row.battle_ids);
    if (
      Array.isArray(index) &&
      index.length &&
      index.every((id) => typeof id === 'string' && id.trim().length > 0)
    )
      ids = index;
  } catch {
    // The payload may still identify the counted battles.
  }
  try {
    const parsed = JSON.parse(
      gunzipSync(row.save).toString('utf8'),
    ) as ICampaignBattleSave;
    if (
      parsed.record.campaignId === campaignId &&
      parsed.record.version === row.version &&
      Array.isArray(parsed.outcomes) &&
      parsed.outcomes.length > 0
    )
      save = parsed;
  } catch {
    // A torn save can still have an intact index.
  }
  const matches =
    save &&
    ids &&
    ids.length === save.outcomes.length &&
    save.outcomes.every((outcome, index) => outcome?.matchId === ids[index]);
  return { ids, save, restorable: matches ? save : null };
}

/** The newest save from before `matchId` counted. */
export function readSaveBeforeBattle(
  db: Database.Database,
  campaignId: string,
  matchId: string,
): ICampaignBattleSave | null {
  const row = db
    .prepare(
      `SELECT version, save, battle_ids FROM campaign_battle_saves
        WHERE campaign_id = ?
          AND EXISTS (SELECT 1 FROM json_each(battle_ids) WHERE value = ?)
        ORDER BY version DESC LIMIT 1`,
    )
    .get(campaignId, matchId) as IKeptBattleRow | undefined;
  return row ? readKeptBattle(campaignId, row).restorable : null;
}

/** The newest kept save that can be read, null without one. */
export function readNewestBattleSave(
  db: Database.Database,
  campaignId: string,
  accepts: (save: ICampaignBattleSave) => boolean,
): ICampaignBattleSave | null {
  const saves = db
    .prepare(
      `SELECT version, save, battle_ids FROM campaign_battle_saves
        WHERE campaign_id = ? ORDER BY version DESC`,
    )
    .iterate(campaignId) as IterableIterator<IKeptBattleRow>;
  for (const row of saves) {
    const parsed = readKeptBattle(campaignId, row).restorable;
    if (parsed && accepts(parsed)) return parsed;
  }
  return null;
}

/**
 * The index survives a torn payload. When two readable lists conflict, only
 * campaign evidence can settle which battles to close against late results.
 * Null means a repair could let a counted battle pay again.
 */
export function battlesCountedSince(
  db: Database.Database,
  campaignId: string,
  version: number,
  recorded: ReadonlySet<string>,
  accepts: (save: ICampaignBattleSave) => boolean,
): readonly string[] | null {
  const rows = db
    .prepare(
      `SELECT version, save, battle_ids FROM campaign_battle_saves
        WHERE campaign_id = ? AND version >= ? ORDER BY version`,
    )
    .iterate(campaignId, version) as IterableIterator<IKeptBattleRow>;
  const counted = new Set<string>();
  let indexOnly = false;
  for (const row of rows) {
    const { ids, save } = readKeptBattle(campaignId, row);
    // Damage to the roster or the deltas can prevent replay without
    // destroying the identity shared by the result and its report.
    const outcomes = save?.outcomes.every(
      (result) =>
        typeof result?.matchId === 'string' &&
        result.matchId.length > 0 &&
        result.report?.matchId === result.matchId,
    )
      ? save.outcomes.map(({ matchId }) => matchId)
      : null;
    if (!outcomes) {
      if (!ids) return null;
      for (const id of ids) {
        if (!recorded.has(id) || counted.has(id)) indexOnly = true;
        counted.add(id);
      }
      continue;
    }
    if (!ids) {
      if (!outcomes.every((id) => recorded.has(id)) && !(save && accepts(save)))
        return null;
      for (const id of outcomes) counted.add(id);
      continue;
    }
    // Keep the agreed IDs and corroborated differences. At least one
    // list must be fully accounted for before we offer the older save.
    const supported = new Set(
      [...outcomes, ...ids].filter(
        (id) =>
          (ids.includes(id) && outcomes.includes(id)) ||
          (!counted.has(id) && recorded.has(id)),
      ),
    );
    if (
      !outcomes.every((id) => supported.has(id)) &&
      !ids.every((id) => supported.has(id))
    )
      return null;
    for (const id of supported) counted.add(id);
  }
  if ([...recorded].every((id) => counted.has(id))) return [...counted];
  // A standalone index and a different unmatched record might describe
  // the same lost save. Neither a count nor their order can settle it.
  if (indexOnly) return null;
  // A missing row can be anywhere, even after the newest usable save.
  // The campaign records already exclude battles processed before it.
  return [...new Set([...recorded, ...counted])];
}

/** Drops the saves from `version` on: the campaign they belong to is gone. */
export function dropBattleSaves(
  db: Database.Database,
  campaignId: string,
  version = 0,
): void {
  db.prepare(
    'DELETE FROM campaign_battle_saves WHERE campaign_id = ? AND version >= ?',
  ).run(campaignId, version);
}

/** The designs the campaign's units had. The rows are write-once: replaced. */
export function restoreAssignedDesigns(
  db: Database.Database,
  { record, designs }: ICampaignBattleSave,
): void {
  deleteCampaignUnitConstructions(db, record.campaignId);
  for (const table of DESIGN_TABLES)
    for (const row of designs[table] ?? []) insert(db, table, row);
}

/** `awards` without what `battles` earned. */
function withoutBattleAwards(
  awards: readonly IPilotAward[],
  battles: ReadonlySet<string>,
): readonly IPilotAward[] {
  return awards.flatMap((award) => {
    const { matchIds = [] } = award.context;
    const kept = matchIds.filter((id) => !battles.has(id));
    const timesEarned = award.timesEarned - (matchIds.length - kept.length);
    if (kept.length === matchIds.length) return award;
    return timesEarned > 0
      ? { ...award, timesEarned, context: { ...award.context, matchIds: kept } }
      : [];
  });
}

/**
 * The pilots' own records as they were before the battle. The browser may
 * write a battle's records, awards and experience ahead of the campaign, so
 * the kept copy is freed of `battles` and of what its own roster had not
 * earned as well. A pilot who has fought
 * for another campaign since keeps that and gives back only what this one
 * brought: `battles` and the experience counted since. So does one of
 * `rosterNow` without a kept copy, who joined the campaign since.
 */
export function restorePilots(
  db: Database.Database,
  { record, pilots, outcomes }: ICampaignBattleSave,
  battles: ReadonlySet<string>,
  rosterNow: readonly string[],
): void {
  const { campaignId } = record;
  const marker = readCampaignMigrationMarker(campaignId, db);
  const origin = marker.kind === 'ok' ? marker.marker.repairOf : undefined;
  const recountPending = record.body.pendingBattleOutcomes?.some(
    ({ matchId }) => origin?.waiting?.includes(matchId),
  );
  const cleaned = (row: Row) => {
    const records = JSON.parse(
      String(row.battle_records),
    ) as IPilotBattleRecord[];
    return {
      battle_records: JSON.stringify(
        records.filter(
          (entry) =>
            entry.campaignId !== campaignId || !battles.has(entry.matchId),
        ),
      ),
      awards: JSON.stringify(
        withoutBattleAwards(
          JSON.parse(String(row.awards)) as IPilotAward[],
          battles,
        ),
      ),
    };
  };
  const elsewhere = (row: Row): string =>
    JSON.stringify(
      (JSON.parse(String(row.battle_records)) as IPilotBattleRecord[])
        .filter((entry) => entry.campaignId !== campaignId)
        .map(({ matchId }) => matchId),
    );
  const spent = (row: Row) => Number(row.total_xp_earned) - Number(row.xp);
  const purchases = repairSpending(origin);
  const newlyPaid: Record<string, number> = {};
  const kept = new Map(pilots.map((save) => [String(save.pilot.id), save]));
  for (const pilotId of new Set([...kept.keys(), ...rosterNow])) {
    const saved = kept.get(pilotId);
    const now = readPilot(db, campaignId, pilotId);
    if (!now || pilotHeldBySoloWorkspace(db, pilotId)) continue;
    const onRoster =
      record.body.rosterProjection?.pilots.find(
        (entry) => entry.pilotId === pilotId,
      )?.campaignXpEarned ?? 0;
    // A repaired roster can lag a paid receipt until the first recount.
    // Correcting that result must not return the price of a pilot's training.
    const inherited = origin?.prepaid?.[pilotId] ?? 0;
    const prepaid = origin?.earned ? (purchases[pilotId] ?? 0) : inherited;
    const earnedThen = Math.max(
      recountPending ? prepaid : 0,
      Math.min(saved?.credited ?? onRoster, onRoster),
    );
    // Another campaign's roster credit may arrive before its battle record.
    // Keep today's pilot if this campaign cannot explain all lifetime gains.
    const back =
      saved &&
      spent(now.pilot) === spent(saved.pilot) &&
      elsewhere(now.pilot) === elsewhere(saved.pilot) &&
      Number(now.pilot.total_xp_earned) - Number(saved.pilot.total_xp_earned) <=
        Math.max(0, (now.credited ?? 0) - (saved.credited ?? 0))
        ? saved
        : null;
    // A saved pilot balance can also include points another campaign has
    // since removed. Always debit from the current balance and receipt.
    const { pilot } = back ?? now;
    const counted = now.credited;
    // A save taken before the final inherited result still has the full
    // paid receipt. Its excess was never a new award. Only the capped
    // amount is restored, so later battles can earn their own credit.
    const paid =
      back && recountPending ? Math.max(earnedThen, inherited) : earnedThen;
    const ranges = planPilotXpReversal(
      Number(now.pilot.xp),
      Number(now.pilot.total_xp_earned),
      counted ?? 0,
      paid,
      saved,
      marker.kind === 'ok'
        ? marker.marker.pilotXpPayments?.[pilotId]
        : undefined,
      pilotReversals(db, pilotId),
    );
    const gained = reversedXp(ranges);
    recordPilotReversal(db, pilotId, ranges);
    // Recount only credit we actually reversed. A vault purchase made after
    // the first repair must survive the next correction of this match too.
    const carried = Math.max(0, (counted ?? 0) - paid - gained);
    if (
      (recountPending || !origin) &&
      carried > 0 &&
      earnedThen + carried > prepaid
    )
      newlyPaid[pilotId] = earnedThen + carried;
    const next: Row = {
      ...pilot,
      ...cleaned(pilot),
      xp: Math.max(0, Number(now.pilot.xp) - gained),
      total_xp_earned: Math.max(0, Number(now.pilot.total_xp_earned) - gained),
    };
    const { id: _id, ...columns } = next;
    db.prepare(
      `UPDATE pilots SET ${Object.keys(columns)
        .map((name) => `"${name}" = ?`)
        .join(', ')} WHERE id = ?`,
    ).run(...Object.values(columns), pilotId);
    if (back) {
      db.prepare('DELETE FROM pilot_abilities WHERE pilot_id = ?').run(pilotId);
      for (const row of back.abilities) insert(db, 'pilot_abilities', row);
    }
    const credited =
      !back || back.credited !== null || carried ? earnedThen + carried : null;
    db.prepare(
      'DELETE FROM pilot_campaign_xp WHERE pilot_id = ? AND campaign_id = ?',
    ).run(pilotId, campaignId);
    if (credited !== null)
      insert(db, 'pilot_campaign_xp', {
        pilot_id: pilotId,
        campaign_id: campaignId,
        credited,
      });
  }
  if (marker.kind === 'ok' && Object.keys(newlyPaid).length) {
    const payment = origin
      ? { repairOf: { ...origin, spent: { ...purchases, ...newlyPaid } } }
      : {
          correctedPilotSpending: {
            waiting: outcomes.map(({ matchId }) => matchId),
            spent: newlyPaid,
          },
        };
    writeCampaignMigrationMarker({ ...marker.marker, ...payment }, db);
  }
}

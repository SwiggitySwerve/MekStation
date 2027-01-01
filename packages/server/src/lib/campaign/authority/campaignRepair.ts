/**
 * What is wrong with a campaign that takes no more changes, and the repair:
 * a new campaign made from its last good save.
 *
 * The damaged campaign's record, log, designs and kept saves are only read here.
 * They stay until the player deletes the campaign. A pilot's battle records stay under
 * their original campaign. The new roster inherits only the retained credit.
 * The repaired campaign has its own id
 * and starts its own log, so a friend's device that still holds the damaged
 * campaign cannot go on in it: it needs a new invitation.
 *
 * Not for Solo campaigns, which keep no saves and have their recovery file.
 */
import type Database from 'better-sqlite3';

import { randomUUID } from 'node:crypto';

import type {
  CampaignDamage,
  ICampaignRepairInfo,
  IRepairSave,
} from '@/types/campaign/CampaignRepair';
import type {
  SerializedCampaign,
  SerializedCampaignBody,
} from '@/types/campaign/SerializedCampaign';

import { repairedCampaign } from '@/lib/campaign/battle/battleCorrection';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import {
  battlesCountedSince,
  campaignSaveNow,
  readNewestBattleSave,
  type ICampaignBattleSave,
} from '@/services/campaignPersistence/CampaignBattleSaves';
import { latestCampaignRepair } from '@/services/campaignPersistence/CampaignMigrationMarkerStore';
import {
  repairOrigin,
  planRepairPilots,
} from '@/services/campaignPersistence/campaignRepairPilots';
import {
  repairDesigns,
  writeCampaignUnitConstruction,
} from '@/services/campaignPersistence/CampaignUnitConstructionStore';
import { hasSoloBinding } from '@/services/campaignPersistence/SoloCampaignStore';
import { findSoloWorkspace } from '@/services/campaignPersistence/SoloWorkspaceStore';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { UncertainPilotCredit } from '@/services/pilots/campaignPilotXp';

import { salvageAtSave, savedBody } from '../battle/campaignBattleCorrection';
import { validateBattleRecount } from '../battle/validateBattleRecount';
import {
  combatOutcomesAfter,
  readCombatOutcomeReceipt,
} from '../sync/campaignCombatOutcomeInbox';
import { type ICampaignJournalEnvelope } from '../sync/JournalCampaignEventStore';
import { readNewestCampaignBackup } from './campaignBackupFiles';
import { checkCampaign, confirmedCampaignDamage } from './campaignHealth';
import { getOrCreateHostInstanceId } from './campaignHostInstance';
import { saveCampaignRecordThroughJournal } from './campaignRecordJournalSave';
import { readIntactJournal } from './resolveCampaignAuthorityFromStores';
export { checkCampaign, type IFoundDamage } from './campaignHealth';

const openJournal = (db: Database.Database) =>
  new SQLiteEventJournal<ICampaignJournalEnvelope>(db, () =>
    new Date().toISOString(),
  );

interface IGoodSave {
  readonly source: IRepairSave['source'];
  readonly savedAt: string;
  readonly save: ICampaignBattleSave;
  readonly saved: SerializedCampaignBody;
  /** The damaged campaign, as far as it is known. */
  readonly current: SerializedCampaignBody;
}

/** The row's own columns: they stand when the record in it cannot be read. */
interface ICampaignColumns {
  readonly name: string;
  readonly date: string;
  readonly balance: number;
  readonly savedAt: string;
}

const readColumns = (
  db: Database.Database,
  campaignId: string,
): ICampaignColumns | undefined =>
  db
    .prepare(
      `SELECT name, campaign_date AS date, balance, saved_at AS savedAt
         FROM campaigns WHERE id = ?`,
    )
    .get(campaignId) as ICampaignColumns | undefined;

/** Reads a kept save; null for one of another computer's or a damaged one. */
function goodBody(save: ICampaignBattleSave): SerializedCampaignBody | null {
  try {
    if (!Number.isSafeInteger(save.journalRevision)) return null;
    const saved = savedBody(save);
    if (!Number.isSafeInteger(save.record.version) || save.record.version < 1)
      return null;
    // Exercise the same repair and journal projection as the write before
    // preferring this candidate to an older save.
    const body = repairedCampaign({
      saved,
      current: saved,
      outcomes: save.outcomes,
      campaignId: saved.id,
      name: saved.name,
      nowIso: save.record.savedAt,
    });
    validateBattleRecount({ ...save.record, body });
    return saved;
  } catch {
    return null;
  }
}

/**
 * Read only this campaign's match IDs, including pilots hired after the
 * fallback save. A damaged candidate roster cannot tell us who fought.
 */
function recordedBattles(
  db: Database.Database,
  saved: SerializedCampaignBody,
  receipts: readonly string[],
): ReadonlySet<string> {
  const ids = db
    .prepare(`
      SELECT json_extract(battle.value, '$.matchId')
        FROM pilots, json_each(
          CASE WHEN json_valid(battle_records) THEN battle_records ELSE '[]' END
        ) AS battle
       WHERE battle.type = 'object'
         AND json_extract(battle.value, '$.campaignId') = ?
         AND json_type(battle.value, '$.matchId') = 'text'
         AND length(trim(json_extract(battle.value, '$.matchId'))) > 0
      `)
    .pluck()
    .all(saved.id) as string[];
  const recorded = new Set([...receipts, ...ids]);
  for (const id of saved.processedBattleIds ?? []) recorded.delete(id);
  return recorded;
}

/** The newest state of the campaign that is whole; null without one. */
function lastGoodSave(
  db: Database.Database,
  campaignId: string,
  damage: CampaignDamage,
  columns: ICampaignColumns,
): IGoodSave | null {
  if (damage === 'history') {
    const save = campaignSaveNow(db, campaignId);
    const saved = save && goodBody(save);
    if (save && saved)
      return {
        source: 'record',
        savedAt: columns.savedAt,
        save,
        saved,
        current: saved,
      };
  }
  const verified = new Map<ICampaignBattleSave, SerializedCampaignBody>();
  const accepts = (save: ICampaignBattleSave) => {
    const saved = goodBody(save);
    if (saved) verified.set(save, saved);
    return !!saved;
  };
  const battle = readNewestBattleSave(db, campaignId, accepts);
  const backup = readNewestCampaignBackup(db, campaignId, accepts)?.backup;
  const found = [
    battle && {
      source: 'battle' as const,
      savedAt: battle.record.savedAt,
      save: battle,
    },
    backup && {
      source: 'backup' as const,
      savedAt: backup.madeAt,
      save: backup,
    },
  ]
    .flatMap((entry) => {
      const saved = entry && verified.get(entry.save);
      return entry && saved ? { ...entry, saved } : [];
    })
    .toSorted((a, b) => b.save.record.version - a.save.record.version)[0];
  if (!found) return null;
  const { saved, save } = found;
  const receipts = combatOutcomesAfter(db, campaignId, save.journalRevision);
  const recorded = recordedBattles(db, saved, receipts);
  const counted = battlesCountedSince(
    db,
    campaignId,
    save.record.version,
    recorded,
    accepts,
  );
  if (!counted) return null;
  const waiting =
    saved.pendingBattleOutcomes?.map(({ matchId }) => matchId) ?? [];
  return {
    ...found,
    current: {
      ...saved,
      currentDate: columns.date,
      finances: { ...saved.finances, balance: columns.balance },
      processedBattleIds: [
        ...new Set([
          ...(saved.processedBattleIds ?? []),
          // The log covers co-op results even after their saves expire.
          // Local saves and pilot records also cover ordinary battles.
          ...receipts,
          ...counted,
          ...waiting.filter(
            (id) =>
              recorded.has(id) ||
              readCombatOutcomeReceipt(db, id)?.campaignId === campaignId,
          ),
        ]),
      ],
    },
  };
}

/** The battle the save counted last. */
function lastBattleOf(body: SerializedCampaignBody): IRepairSave['lastBattle'] {
  const last = body.recentlyAppliedOutcomes?.findLast(
    ({ matchId }) => body.processedBattleIds?.includes(matchId) ?? false,
  );
  return last
    ? {
        missionName:
          body.missions?.find(([id]) => id === last.contractId)?.[1].name ??
          null,
        countedOn: last.appliedOn ?? body.currentDate,
      }
    : null;
}

/** Both the preview and the write use the same verified inputs. */
function planRepair(
  db: Database.Database,
  good: IGoodSave,
  columns: ICampaignColumns,
  repairedId: string,
  nowIso: string,
) {
  const { save, saved, current, source } = good;
  const { campaignId } = save.record;
  const body = repairedCampaign({
    saved,
    current,
    outcomes: save.outcomes,
    campaignId: repairedId,
    name: columns.name,
    nowIso,
  });
  const log = readIntactJournal(db, campaignId);
  const latest = log.state;
  const atSave =
    source === 'record'
      ? log
      : readIntactJournal(db, campaignId, save.journalRevision);
  const salvage = salvageAtSave(
    db,
    { ...save.record, body: { ...body, id: campaignId } },
    save,
    [],
    atSave.revision,
  );
  const journalState = {
    ...atSave.state,
    houseRules:
      source === 'record'
        ? (saved.houseRules ?? latest.houseRules)
        : (latest.houseRules ?? saved.houseRules),
    salvagePool: Math.max(0, atSave.state.salvagePool + salvage.change),
  };

  const designs = repairDesigns(
    db,
    campaignId,
    save.designs ?? {},
    saved.rosterProjection?.units ?? [],
  );
  const lost: IRepairSave['lost'] = {
    ...body.battleCorrections!.at(-1)!.lost,
    salvagePool: journalState.salvagePool,
    journalIncomplete:
      atSave.incomplete || (source === 'record' && atSave.revision === 0),
    designs: designs.missing.map(
      (id) =>
        saved.rosterProjection?.units.find((unit) => unit.unitId === id)
          ?.unitName ?? 'Unknown unit',
    ),
  };
  const origin = repairOrigin(save.record, body, salvage.included);
  const pilots = () => planRepairPilots(db, origin, body, source, save.pilots);
  return { body, journalState, designs, lost, pilots };
}

/**
 * What is wrong with the campaign and what a repair would go back to. Null for
 * a sound campaign, one that is not stored here and a Solo one.
 */
export async function campaignRepairInfo(
  campaignId: string,
): Promise<ICampaignRepairInfo | null> {
  const db = getSQLiteService().getDatabase();
  const columns = readColumns(db, campaignId);
  if (
    !columns ||
    findSoloWorkspace(db, campaignId) ||
    hasSoloBinding(db, campaignId)
  )
    return null;
  const found = confirmedCampaignDamage(campaignId, db);
  if (!found) return null;
  const { damage, detail } = found;
  const good =
    damage === 'newer' ? null : lastGoodSave(db, campaignId, damage, columns);
  const info = {
    damage,
    detail,
    name: columns.name,
    repaired: latestCampaignRepair(db, campaignId) ?? null,
  };
  if (!good)
    return {
      ...info,
      save: null,
      detail:
        damage === 'record' && !info.repaired
          ? `${detail} No usable save was found on the host computer.`
          : detail,
    };
  const plan = planRepair(db, good, columns, campaignId, columns.savedAt);
  try {
    if (!info.repaired) plan.pilots();
  } catch (error) {
    if (error instanceof UncertainPilotCredit)
      return {
        ...info,
        save: null,
        detail: `${error.message} MekStation can’t repair this campaign safely.`,
      };
    throw error;
  }
  return {
    ...info,
    save: {
      source: good.source,
      version: good.save.record.version,
      savedAt: good.savedAt,
      date: good.saved.currentDate,
      lastBattle: lastBattleOf(good.saved),
      lost: plan.lost,
    },
  };
}

export type CampaignRepairResult =
  | { readonly kind: 'ok'; readonly campaignId: string }
  /** Nothing to repair, or no good save to repair it from. */
  | { readonly kind: 'none' }
  /** The good save is another one than the player was shown. */
  | { readonly kind: 'changed' };

/** Thrown inside the write to undo it: another page was first. */
class AlreadyRepaired extends Error {
  constructor(readonly campaignId: string) {
    super('already repaired');
  }
}

/**
 * Makes the repaired campaign from the save the player was shown, all or
 * nothing; answers the one an earlier repair made while that exists.
 */
export async function repairCampaign(
  campaignId: string,
  shown: Pick<IRepairSave, 'source' | 'version'>,
): Promise<CampaignRepairResult> {
  const db = getSQLiteService().getDatabase();
  const columns = readColumns(db, campaignId);
  const found = columns && checkCampaign(campaignId, db).damage;
  if (!found || found.damage === 'newer') return { kind: 'none' };
  const good = lastGoodSave(db, campaignId, found.damage, columns);
  if (!good) return { kind: 'none' };
  const { save, source } = good;
  if (source !== shown.source || save.record.version !== shown.version)
    return { kind: 'changed' };

  const nowIso = new Date().toISOString();
  const repairedId = `campaign-${randomUUID()}`;
  const { body, journalState, designs, pilots } = planRepair(
    db,
    good,
    columns,
    repairedId,
    nowIso,
  );
  const envelope: SerializedCampaign = {
    ...save.record,
    campaignId: repairedId,
    savedAt: nowIso,
    body,
  };
  try {
    const result = await saveCampaignRecordThroughJournal(openJournal(db), {
      purpose: 'genesis',
      envelope,
      baseVersion: 0,
      hostInstanceId: getOrCreateHostInstanceId(db),
      occurredAt: nowIso,
      copy: {
        journalState,
        before: () => {
          const earlier = latestCampaignRepair(db, campaignId);
          if (earlier) throw new AlreadyRepaired(earlier.campaignId);
          for (const design of designs.records)
            writeCampaignUnitConstruction(db, {
              ...design,
              campaignId: repairedId,
            });
          const commitPilots = pilots();
          return commitPilots();
        },
      },
    });
    if (result.kind !== 'ok')
      throw new Error(`The repaired campaign was refused: ${result.kind}`);
    return { kind: 'ok', campaignId: repairedId };
  } catch (error) {
    if (error instanceof UncertainPilotCredit) return { kind: 'none' };
    if (error instanceof AlreadyRepaired)
      return { kind: 'ok', campaignId: error.campaignId };
    throw error;
  }
}

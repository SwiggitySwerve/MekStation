/**
 * What is wrong with a campaign that takes no more changes, and the repair:
 * a new campaign made from its last good save.
 *
 * The damaged campaign's record, log, designs and kept saves are only read here.
 * They stay until the player deletes the campaign. Its pilots, who can serve in
 * several campaigns, go back with the save as they do for a corrected battle.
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
  ICampaignName,
  ICampaignRepairInfo,
  IRepairSave,
} from '@/types/campaign/CampaignRepair';
import type {
  SerializedCampaign,
  SerializedCampaignBody,
} from '@/types/campaign/SerializedCampaign';

import {
  lossOfRepair,
  repairedCampaign,
} from '@/lib/campaign/battle/battleCorrection';
import { CURRENT_CAMPAIGN_SCHEMA_VERSION } from '@/lib/campaign/persistence/campaignMigration';
import { ROOT_EVENT_BRANCH_ID } from '@/lib/events/journal/EventJournalContract';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import {
  battlesCountedSince,
  campaignSaveNow,
  movePilotsToRepair,
  readNewestBattleSave,
  restorePilots,
  type ICampaignBattleSave,
} from '@/services/campaignPersistence/CampaignBattleSaves';
import { readCampaignMigrationMarker } from '@/services/campaignPersistence/CampaignMigrationMarkerStore';
import {
  readCampaign,
  type CampaignReadResult,
} from '@/services/campaignPersistence/CampaignPersistenceService';
import { copyCampaignUnitConstructions } from '@/services/campaignPersistence/CampaignUnitConstructionStore';
import { hasSoloBinding } from '@/services/campaignPersistence/SoloCampaignStore';
import { findSoloWorkspace } from '@/services/campaignPersistence/SoloWorkspaceStore';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { lostBattleIds } from '@/types/campaign/BattleCorrection';
import {
  CAMPAIGN_EVENT_TYPES,
  SOLO_CAMPAIGN_SNAPSHOT_VERSION,
} from '@/types/campaign/CampaignSync';

import { salvageChange, savedBody } from '../battle/campaignBattleCorrection';
import {
  CAMPAIGN_STREAM_TYPE,
  type ICampaignJournalEnvelope,
} from '../sync/JournalCampaignEventStore';
import { readNewestCampaignBackup } from './campaignBackupFiles';
import { getOrCreateHostInstanceId } from './campaignHostInstance';
import { saveCampaignRecordThroughJournal } from './campaignRecordJournalSave';
import {
  readIntactJournalState,
  resolveCampaignAuthorityFromStores,
} from './resolveCampaignAuthorityFromStores';

export interface IFoundDamage {
  readonly damage: CampaignDamage;
  readonly detail: string;
  /** Why the server takes no save, for the program that asked. */
  readonly reason: string;
}

const openJournal = (db: Database.Database) =>
  new SQLiteEventJournal<ICampaignJournalEnvelope>(db, () =>
    new Date().toISOString(),
  );

/** Whether the log has a step this version does not know. */
function hasNewerStep(db: Database.Database, campaignId: string): boolean {
  return (
    db
      .prepare(
        `SELECT 1 FROM event_journal_events
          WHERE stream_type = ? AND stream_id = ? AND branch_id = ?
            AND (event_version > ? OR event_type NOT IN
              (${CAMPAIGN_EVENT_TYPES.map(() => '?').join(', ')}))
          LIMIT 1`,
      )
      .get(
        CAMPAIGN_STREAM_TYPE,
        campaignId,
        ROOT_EVENT_BRANCH_ID,
        SOLO_CAMPAIGN_SNAPSHOT_VERSION,
        ...CAMPAIGN_EVENT_TYPES,
      ) !== undefined
  );
}

const NEWER: IFoundDamage = {
  damage: 'newer',
  detail:
    'This campaign was saved by a newer version of MekStation. Update MekStation to go on with it.',
  reason: 'newer-version',
};

/** The schema version of a stored record that can be parsed; 0 for others. */
function storedSchemaVersion(
  db: Database.Database,
  campaignId: string,
): number {
  const version: unknown = db
    .prepare(
      `SELECT json_extract(CASE WHEN json_valid(payload) THEN payload
                                ELSE '{}' END, '$.schemaVersion')
         FROM campaigns WHERE id = ?`,
    )
    .pluck()
    .get(campaignId);
  return typeof version === 'number' ? version : 0;
}

/**
 * Why the campaign takes no changes, null for a sound one and for an id without
 * any stored record or log; and whether its shared log takes its saves.
 */
export async function checkCampaign(campaignId: string): Promise<{
  readonly damage: IFoundDamage | null;
  readonly hasLog: boolean;
}> {
  const db = getSQLiteService().getDatabase();
  const stored = readCampaign(campaignId);
  const damaged = (damage: IFoundDamage) => ({ damage, hasLog: false });
  if (storedSchemaVersion(db, campaignId) > CURRENT_CAMPAIGN_SCHEMA_VERSION)
    return damaged(NEWER);
  if (stored.kind !== 'not_found' && !isReadable(stored))
    return damaged({
      damage: 'record',
      detail: 'The saved campaign is damaged and cannot be read.',
      reason: 'record-damaged',
    });
  const authority = await resolveCampaignAuthorityFromStores(
    {
      readMarker: (id) => readCampaignMigrationMarker(id, db),
      journal: () => openJournal(db),
    },
    campaignId,
  );
  if (authority.kind === 'blocked')
    return damaged({
      damage: 'history',
      detail: authority.detail ?? "This campaign's history cannot be read.",
      reason: authority.reason,
    });
  const hasLog = authority.kind === 'journal';
  return hasLog && hasNewerStep(db, campaignId)
    ? damaged(NEWER)
    : { damage: null, hasLog };
}

const isReadable = (
  stored: CampaignReadResult,
): stored is CampaignReadResult & { kind: 'ok' } =>
  stored.kind === 'ok' &&
  Array.isArray(stored.record.body?.forces) &&
  Array.isArray(stored.record.body.finances?.transactions);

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
    const body = savedBody(save);
    return save.record.authority?.role === 'replica' ? null : body;
  } catch {
    return null;
  }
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
    return save && saved
      ? {
          source: 'record',
          savedAt: columns.savedAt,
          save,
          saved,
          current: saved,
        }
      : null;
  }
  const battle = readNewestBattleSave(db, campaignId);
  const backup = readNewestCampaignBackup(db, campaignId, true)?.backup;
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
      const saved = entry && goodBody(entry.save);
      return entry && saved ? { ...entry, saved } : [];
    })
    .toSorted((a, b) => b.save.record.version - a.save.record.version)[0];
  if (!found) return null;
  const { saved, save } = found;
  return {
    ...found,
    current: {
      ...saved,
      currentDate: columns.date,
      finances: { ...saved.finances, balance: columns.balance },
      processedBattleIds: [
        ...new Set([
          ...(saved.processedBattleIds ?? []),
          ...battlesCountedSince(db, campaignId, save.record.version),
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
          body.missions.find(([id]) => id === last.contractId)?.[1].name ??
          null,
        countedOn: last.appliedOn ?? body.currentDate,
      }
    : null;
}

/** The newest campaign a repair of `campaignId` made; null without one. */
function repairOf(
  db: Database.Database,
  campaignId: string,
): ICampaignName | null {
  return (
    (db
      .prepare(
        `SELECT id AS campaignId, name FROM campaigns
          WHERE instr(payload, '"repairOf"') > 0 AND EXISTS (
            SELECT 1 FROM json_each(
              CASE WHEN json_valid(payload) THEN payload ELSE '{}' END,
              '$.body.battleCorrections')
             WHERE json_extract(value, '$.repairOf.campaignId') = ?)
          ORDER BY saved_at DESC LIMIT 1`,
      )
      .get(campaignId) as ICampaignName | undefined) ?? null
  );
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
  const found = (await checkCampaign(campaignId)).damage;
  if (!found) return null;
  const { damage, detail } = found;
  const good =
    damage === 'newer' ? null : lastGoodSave(db, campaignId, damage, columns);
  return {
    damage,
    detail,
    name: columns.name,
    save: good && {
      source: good.source,
      version: good.save.record.version,
      savedAt: good.savedAt,
      date: good.saved.currentDate,
      lastBattle: lastBattleOf(good.saved),
      lost: lossOfRepair(good.saved, good.current, good.save.outcomes),
    },
    repaired: repairOf(db, campaignId),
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
  const found = columns && (await checkCampaign(campaignId)).damage;
  if (!found || found.damage === 'newer') return { kind: 'none' };
  const good = lastGoodSave(db, campaignId, found.damage, columns);
  if (!good) return { kind: 'none' };
  const { save, saved, current, source } = good;
  if (source !== shown.source || save.record.version !== shown.version)
    return { kind: 'changed' };

  const nowIso = new Date().toISOString();
  const repairedId = `campaign-${randomUUID()}`;
  const body = repairedCampaign({
    saved,
    current,
    outcomes: save.outcomes,
    campaignId: repairedId,
    name: columns.name,
    nowIso,
  });
  const latest = readIntactJournalState(db, campaignId);
  const journalState =
    source === 'record'
      ? { ...latest, houseRules: saved.houseRules ?? latest.houseRules }
      : earlierJournalState();
  /** What only the log holds, as it was at the save. */
  function earlierJournalState(): typeof latest {
    const then = readIntactJournalState(db, campaignId, save.journalRevision);
    const change = salvageChange(
      db,
      { ...save.record, body: { ...body, id: campaignId } },
      save,
      [],
    );
    return {
      ...then,
      houseRules: latest.houseRules ?? saved.houseRules,
      salvagePool: Math.max(0, then.salvagePool + change),
    };
  }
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
          const earlier = repairOf(db, campaignId);
          if (earlier) throw new AlreadyRepaired(earlier.campaignId);
          copyCampaignUnitConstructions(
            db,
            save.designs.campaign_unit_construction ?? [],
            repairedId,
          );
          if (source !== 'record')
            restorePilots(
              db,
              save,
              new Set([
                ...save.outcomes.map(({ matchId }) => matchId),
                ...lostBattleIds(body),
              ]),
              [],
            );
          movePilotsToRepair(db, campaignId, repairedId);
        },
      },
    });
    if (result.kind !== 'ok')
      throw new Error(`The repaired campaign was refused: ${result.kind}`);
    return { kind: 'ok', campaignId: repairedId };
  } catch (error) {
    if (error instanceof AlreadyRepaired)
      return { kind: 'ok', campaignId: error.campaignId };
    throw error;
  }
}

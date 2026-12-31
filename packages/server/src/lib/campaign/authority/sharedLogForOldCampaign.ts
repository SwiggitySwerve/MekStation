/**
 * Gives a campaign saved before campaigns had a shared log one, after a backup
 * of the save, and goes back to that backup when the player asks.
 *
 * Only adds: the campaign's row stays as it is. Without a backup that reads
 * back as written nothing is added, and the campaign opens as before.
 */
import type Database from 'better-sqlite3';

import fs from 'node:fs';

import type { ICampaignBackupInfo } from '@/types/campaign/CampaignBackup';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import {
  BattleCorrectionError,
  campaignFromBackup,
  lossOfBackup,
} from '@/lib/campaign/battle/battleCorrection';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import { campaignSaveNow } from '@/services/campaignPersistence/CampaignBattleSaves';
import {
  readCampaignMigrationMarker,
  writeCampaignMigrationMarker,
} from '@/services/campaignPersistence/CampaignMigrationMarkerStore';
import {
  readCampaign,
  type CampaignSaveResult,
} from '@/services/campaignPersistence/CampaignPersistenceService';
import { hasSoloBinding } from '@/services/campaignPersistence/SoloCampaignStore';
import { findSoloWorkspace } from '@/services/campaignPersistence/SoloWorkspaceStore';
import { getSQLiteService } from '@/services/persistence/SQLiteService';

import { goBackToSave, savedBody } from '../battle/campaignBattleCorrection';
import { isCampaignJournalAuthorityEnabled } from '../sync/campaignJournalAuthorityEnabled';
import {
  toJournalBatch,
  type ICampaignJournalEnvelope,
} from '../sync/JournalCampaignEventStore';
import { createJournalNativeMarker } from './campaignAuthorityMigration';
import {
  readNewestCampaignBackup,
  writeCampaignBackup,
  type ICampaignBackup,
} from './campaignBackupFiles';
import { CampaignNotOpenedError, checkCampaign } from './campaignHealth';
import {
  readLogWithoutMarker,
  requireLogRead,
} from './campaignLogWithoutMarker';
import { readCampaignJournalState } from './campaignRecordJournalState';
import { campaignSnapshotCommand } from './campaignSourceGenesis';
import { isCampaignSourceHere } from './localCampaignSource';
import { resolveStoredCampaignAuthority } from './resolveCampaignAuthorityFromStores';

/** Whether the campaign is this computer's own and has never had a log. */
export function lacksSharedLog(
  db: Database.Database,
  record: SerializedCampaign,
): boolean {
  const { campaignId } = record;
  return (
    isCampaignJournalAuthorityEnabled() &&
    isCampaignSourceHere(db, record) &&
    readCampaignMigrationMarker(campaignId, db).kind === 'not_found' &&
    !findSoloWorkspace(db, campaignId) &&
    !hasSoloBinding(db, campaignId)
  );
}

/**
 * The snapshot that starts the log, or continues the entries an earlier
 * hosting left behind; null when the campaign's state does not fit one.
 */
function firstSnapshot(
  db: Database.Database,
  record: SerializedCampaign,
  revision: number,
  occurredAt: string,
) {
  const command = campaignSnapshotCommand({
    envelope: record,
    purpose: revision === 0 ? 'genesis' : 'checkpoint',
    sequence: revision,
    occurredAt,
    journalState: {
      ...readCampaignJournalState(db, record.campaignId),
      houseRules: record.body.houseRules,
    },
  });
  return command.kind === 'ready' ? toJournalBatch(command) : null;
}

const NOT_OPENED = {
  orders:
    'Co-op paused. The saved campaign may be missing earlier orders. Both the save and the orders are intact.',
  damaged:
    "Co-op paused. This campaign's history is damaged. Your save is unchanged.",
  unfit:
    'Co-op paused. Check whether a unit belongs to two of your forces. Your save is unchanged.',
} as const;

/** A log without a marker that no save goes on from: none says what it has. */
const isUnsettled = (
  log: ReturnType<typeof readLogWithoutMarker>,
): log is 'orders' | 'damaged' => log === 'orders' || log === 'damaged';

/**
 * Whether the saved row stands beside a log it cannot join. `requireSharedLog`
 * opens no room for it, now or later. Nor does it open one while the log cannot
 * be read, so that counts too, and never fails the answer that says it.
 */
export function standsApartFromLog(
  db: Database.Database,
  record: SerializedCampaign,
): boolean {
  if (!lacksSharedLog(db, record)) return false;
  try {
    return isUnsettled(readLogWithoutMarker(db, record.campaignId));
  } catch {
    return true;
  }
}

/**
 * Why a campaign without a marker cannot go on from its log beside a save that
 * does not say what it includes. Throws when the log could not be read.
 */
export function unsettledLogRefusal(campaignId: string): string {
  const log = readLogWithoutMarker(
    getSQLiteService().getDatabase(),
    campaignId,
  );
  return NOT_OPENED[log === 'damaged' ? log : 'orders'];
}

/**
 * Backs the campaign up and adds its log. Null when there was nothing to do:
 * it has a log, cannot get one, or `isHosted` by now. Throws when the backup
 * or the log could not be written; the campaign is unchanged then.
 */
export async function addSharedLog(
  campaignId: string,
  isHosted: () => boolean,
): Promise<ICampaignBackupInfo | null> {
  const added = await tryAddSharedLog(campaignId, isHosted);
  return typeof added === 'string' ? null : added;
}

/**
 * Throws `CampaignNotOpenedError` when what a host would start from is damaged:
 * the marker or the log, and without a marker the saved campaign. With a log a
 * damaged save does not matter here. Any other error: a read failed.
 */
export function requireIntactCampaign(campaignId: string): void {
  const db = getSQLiteService().getDatabase();
  const read = readCampaignMigrationMarker(campaignId, db);
  if (read.kind === 'not_found') {
    const { damage } = checkCampaign(campaignId, db);
    if (damage) throw new CampaignNotOpenedError(damage.detail);
    return;
  }
  const authority = resolveStoredCampaignAuthority(db, campaignId, read);
  requireLogRead(db, campaignId, authority);
  // Nothing writes a marker in another state: it does not say what counts.
  if (authority.kind !== 'journal')
    throw new CampaignNotOpenedError(NOT_OPENED.damaged);
}

/**
 * Gives a campaign whose old session is opened again the log it lacks, so that
 * its host goes on from the save and not from the day it was first hosted.
 * Throws `CampaignNotOpenedError` for one that must stay closed, any other
 * error when trying again can help. Neither changes the campaign or its log.
 * The caller holds the campaign's turn (`CampaignHostRegistry.inTurn`); none is
 * taken here.
 */
export async function requireSharedLog(
  campaignId: string,
  isHosted: () => boolean,
): Promise<void> {
  const db = getSQLiteService().getDatabase();
  const added = await tryAddSharedLog(campaignId, isHosted);
  if (typeof added === 'string')
    throw new CampaignNotOpenedError(NOT_OPENED[added]);
  const stored = readCampaign(campaignId);
  if (stored.kind === 'ok' && lacksSharedLog(db, stored.record))
    throw new Error(`Campaign ${campaignId} was saved while it got its log`);
}

/** `addSharedLog`, or what stands in its way. */
async function tryAddSharedLog(
  campaignId: string,
  isHosted: () => boolean,
): Promise<ICampaignBackupInfo | keyof typeof NOT_OPENED | null> {
  const db = getSQLiteService().getDatabase();
  const madeAt = new Date().toISOString();
  const journal = new SQLiteEventJournal<ICampaignJournalEnvelope>(
    db,
    () => madeAt,
  );
  const isOpen = (): SerializedCampaign | null => {
    const stored = readCampaign(campaignId);
    return stored.kind === 'ok' &&
      !isHosted() &&
      lacksSharedLog(db, stored.record)
      ? stored.record
      : null;
  };
  if (!isOpen()) return null;
  // Without a marker no save says which orders of its log it includes.
  const log = readLogWithoutMarker(db, campaignId);
  if (isUnsettled(log)) return log;

  const save = campaignSaveNow(db, campaignId);
  const before = isOpen();
  if (!save || !before) return null;
  if (!firstSnapshot(db, before, save.journalRevision, madeAt)) return 'unfit';
  const backup: ICampaignBackup = { ...save, madeAt };
  const file = writeCampaignBackup(db, backup);
  let added = false;
  try {
    const kept = JSON.stringify(save);
    added = await journal.appendPreparedWithExtension<null, boolean>(
      (on) => {
        const record = isOpen();
        // Saved, hosted or given a log by another page since the backup.
        const raw =
          record && JSON.stringify(campaignSaveNow(on, campaignId)) === kept
            ? firstSnapshot(on, record, save.journalRevision, madeAt)
            : null;
        return raw
          ? { kind: 'ready', context: null, raw }
          : { kind: 'refused', result: false };
      },
      (on, _context, append) => {
        const appended = append();
        if (appended.kind !== 'committed')
          throw new Error(`The first log entry was refused: ${appended.kind}`);
        writeCampaignMigrationMarker(createJournalNativeMarker(campaignId), on);
        return true;
      },
    );
  } finally {
    // Nothing changed, so a next try would only leave a second file.
    if (!added) fs.rmSync(file, { force: true });
  }
  return added ? infoOf(file, backup, before) : null;
}

function infoOf(
  file: string,
  backup: ICampaignBackup,
  { version, body }: SerializedCampaign,
): ICampaignBackupInfo {
  return {
    file,
    madeAt: backup.madeAt,
    version,
    lost: lossOfBackup(savedBody(backup), body),
  };
}

/** The backup `current` can go back to; null without one or without a log. */
export function campaignBackupOf(
  current: SerializedCampaign,
): ICampaignBackupInfo | null {
  const db = getSQLiteService().getDatabase();
  const marker = readCampaignMigrationMarker(current.campaignId, db);
  if (marker.kind !== 'ok' || marker.marker.state !== 'journal') return null;
  const newest = readNewestCampaignBackup(db, current.campaignId);
  return newest && infoOf(newest.file, newest.backup, current);
}

/**
 * Puts the campaign, its pilots' records and its units' designs back as the
 * backup has them, as the newest state of the log. The backup file stays. A
 * campaign saved since `baseVersion` answers `conflict`.
 */
export async function restoreCampaignBackup(
  current: SerializedCampaign,
  baseVersion: number,
): Promise<CampaignSaveResult> {
  if (current.version !== baseVersion) return { kind: 'conflict', current };
  const db = getSQLiteService().getDatabase();
  const newest = campaignBackupOf(current)
    ? readNewestCampaignBackup(db, current.campaignId)
    : null;
  if (!newest)
    throw new BattleCorrectionError('There is no backup of this campaign.');
  const { backup } = newest;
  const saved = savedBody(backup);
  const nowIso = new Date().toISOString();
  return goBackToSave({
    current,
    save: {
      ...backup,
      // Results that waited then wait again and count anew.
      outcomes: saved.pendingBattleOutcomes ?? [],
      // The log's own first snapshot came right after the backup.
      journalRevision: backup.journalRevision + 1,
    },
    body: campaignFromBackup({ saved, current: current.body, nowIso }),
    baseVersion,
    nowIso,
  });
}

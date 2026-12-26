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
import { ROOT_EVENT_BRANCH_ID } from '@/lib/events/journal/EventJournalContract';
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
import {
  campaignLaunchHeadPorts,
  resolveCampaignLaunchHead,
} from './campaignLaunchHead';
import { readCampaignJournalState } from './campaignRecordJournalState';
import { campaignSnapshotCommand } from './campaignSourceGenesis';
import { isCampaignSourceHere } from './localCampaignSource';
import { resolveCampaignAuthorityFromStores } from './resolveCampaignAuthorityFromStores';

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

/** Entries without a marker can be continued: whole, and on the first line. */
async function canContinueLog(
  journal: SQLiteEventJournal<ICampaignJournalEnvelope>,
  campaignId: string,
): Promise<boolean> {
  const head = resolveCampaignLaunchHead(campaignLaunchHeadPorts(), campaignId);
  if (head.kind === 'no-authoritative-stream') return true;
  if (head.kind !== 'head' || head.branchId !== ROOT_EVENT_BRANCH_ID)
    return false;
  const authority = await resolveCampaignAuthorityFromStores(
    {
      readMarker: () => ({
        kind: 'ok',
        marker: createJournalNativeMarker(campaignId),
      }),
      journal: () => journal,
    },
    campaignId,
  );
  return authority.kind === 'journal';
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
  if (!isOpen() || !(await canContinueLog(journal, campaignId))) return null;

  const save = campaignSaveNow(db, campaignId);
  const before = isOpen();
  if (
    !save ||
    !before ||
    !firstSnapshot(db, before, save.journalRevision, madeAt)
  )
    return null;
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

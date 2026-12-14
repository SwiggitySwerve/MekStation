/**
 * One source transaction owns the private campaign body and the public
 * checkpoint. Both are derived from the same verified solo source.
 * @spec openspec/specs/campaign-authority/spec.md
 * @spec openspec/specs/campaign-persistence/spec.md
 */
import type Database from 'better-sqlite3';

import type { SerializedCampaignBody } from '@/types/campaign/SerializedCampaign';
import type { ISoloCampaignAccess } from '@/types/campaign/SoloCampaign';

import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import { campaignRecordRow } from '@/services/campaignPersistence/CampaignPersistenceService';

import {
  type ICampaignJournalEnvelope,
  toJournalBatch,
} from '../sync/JournalCampaignEventStore';
import { checkCampaignCommandProjection } from './campaignCommandProjection';
import { withJournalHouseRules } from './campaignRecordJournalState';
import { campaignSnapshotCommand } from './campaignSourceGenesis';
import {
  type ISoloAuthority,
  readSoloAuthority,
  soloDatabase,
} from './soloAuthority';

export function saveSoloProgress(
  db: Database.Database,
  access: ISoloCampaignAccess,
  source: ISoloAuthority,
  body: SerializedCampaignBody,
): void {
  const { record, head, journalState } = source;
  if (
    !db.inTransaction ||
    db !== soloDatabase() ||
    access.campaignId !== record.campaignId ||
    body.id !== record.campaignId
  )
    throw new Error('Progress needs the campaign transaction');
  const next = campaignRecordRow.plan(
    db,
    { ...record, body, savedAt: body.updatedAt },
    record.version,
    record.instanceId,
    source.ownerId,
  );
  if (next.kind !== 'ok')
    throw new Error('Cannot save campaign progress: ' + next.kind);
  const saved = journalState
    ? withJournalHouseRules(next.record, journalState)
    : next.record;
  campaignRecordRow.write(db, saved);
  if (head.kind === 'snapshot') return;
  if (!journalState) throw new Error('Missing source projection');
  const command = campaignSnapshotCommand({
    envelope: saved,
    purpose: 'checkpoint',
    sequence: head.revision,
    occurredAt: saved.body.updatedAt,
    journalState,
  });
  if (command.kind !== 'ready') throw new Error(command.reason);
  const appended = new SQLiteEventJournal<ICampaignJournalEnvelope>(
    db,
  ).appendInBorrowedTransaction(toJournalBatch(command));
  if (appended.kind !== 'committed')
    throw new Error('Campaign checkpoint refused: ' + appended.kind);
  const committed = readSoloAuthority(db, access);
  if (
    !committed.journalState ||
    checkCampaignCommandProjection(
      committed.journalState,
      command.events,
      command.expectedPostStateDigest,
    ).kind === 'divergent'
  )
    throw new Error('Committed campaign progress diverges from the source');
}

/**
 * Combat-outcome inbox receipts for the journal campaign event store.
 *
 * The inbox is its own write path: consequence events and the outcome
 * receipt commit in one transaction, and a replay returns the original
 * range without entering the consequence path.
 */

import type Database from 'better-sqlite3';

import type {
  CampaignCombatOutcomeInboxResult,
  ICampaignCombatOutcomeReceipt,
} from '@/lib/campaign/sync/ICampaignEventStore';
import type { ICommandReceipt } from '@/lib/events/journal/EventJournalContract';
import type { SQLiteEventJournalWriter } from '@/lib/events/journal/SQLiteEventJournalWriter';
import type { ICampaignEvent } from '@/types/campaign/CampaignSync';

import {
  toJournalBatch,
  type CampaignCommandCommitHook,
  type CampaignCommandGuard,
  type ICampaignJournalEnvelope,
} from './JournalCampaignEventStore';

interface ICampaignCombatOutcomeInboxRow {
  readonly outcome_id: string;
  readonly outcome_version: number;
  readonly campaign_id: string;
  readonly command_id: string;
  readonly command_digest: string;
  readonly first_stream_revision: number;
  readonly last_stream_revision: number;
  readonly first_commit_position: number;
  readonly last_commit_position: number;
  readonly received_at: string;
}

function receiptOf(
  row: ICampaignCombatOutcomeInboxRow,
): ICampaignCombatOutcomeReceipt {
  return {
    outcomeId: row.outcome_id,
    outcomeVersion: row.outcome_version,
    campaignId: row.campaign_id,
    commandId: row.command_id,
    commandDigest: row.command_digest,
    firstStreamRevision: row.first_stream_revision,
    lastStreamRevision: row.last_stream_revision,
    firstCommitPosition: row.first_commit_position,
    lastCommitPosition: row.last_commit_position,
    receivedAt: row.received_at,
  };
}

/** The receipt of a battle the campaign log holds, whatever its version. */
export function readCombatOutcomeReceipt(
  db: Database.Database,
  outcomeId: string,
): ICampaignCombatOutcomeReceipt | null {
  const row = db
    .prepare(
      `SELECT outcome_id, outcome_version, campaign_id, command_id,
              command_digest, first_stream_revision, last_stream_revision,
              first_commit_position, last_commit_position, received_at
         FROM campaign_combat_outcome_inbox
        WHERE outcome_id = ?`,
    )
    .get(outcomeId) as ICampaignCombatOutcomeInboxRow | undefined;
  return row ? receiptOf(row) : null;
}

/** Receipts outlive the rolling set of saves kept for corrections. */
export function combatOutcomesAfter(
  db: Database.Database,
  campaignId: string,
  journalRevision: number,
): readonly string[] {
  return db
    .prepare(
      `SELECT outcome_id FROM campaign_combat_outcome_inbox
        WHERE campaign_id = ? AND last_stream_revision > ?
        ORDER BY last_stream_revision, rowid`,
    )
    .pluck()
    .all(campaignId, journalRevision) as string[];
}

/** Records that `appended` holds this battle's consequences. */
export function writeCombatOutcomeReceipt(
  db: Database.Database,
  campaignId: string,
  outcome: { readonly outcomeId: string; readonly outcomeVersion: number },
  appended: ICommandReceipt,
): ICampaignCombatOutcomeReceipt {
  const receipt: ICampaignCombatOutcomeReceipt = {
    outcomeId: outcome.outcomeId,
    outcomeVersion: outcome.outcomeVersion,
    campaignId,
    commandId: appended.commandId,
    commandDigest: appended.commandDigest,
    firstStreamRevision: appended.firstStreamRevision,
    lastStreamRevision: appended.lastStreamRevision,
    firstCommitPosition: appended.firstCommitPosition,
    lastCommitPosition: appended.lastCommitPosition,
    receivedAt: appended.recordedAt,
  };
  db.prepare(
    `INSERT INTO campaign_combat_outcome_inbox
       (outcome_id, outcome_version, campaign_id, command_id, command_digest,
        first_stream_revision, last_stream_revision, first_commit_position,
        last_commit_position, received_at)
     VALUES (@outcomeId, @outcomeVersion, @campaignId, @commandId,
             @commandDigest, @firstStreamRevision, @lastStreamRevision,
             @firstCommitPosition, @lastCommitPosition, @receivedAt)`,
  ).run(receipt);
  return receipt;
}

let failReceiptInsertForTests = false;

/** Test-only: crash between the consequence append and the receipt
 * insert, inside the extension transaction - the crash seam the
 * rollback proof drives without depending on engine CHECK behavior. */
export function _setFailReceiptInsertForTests(fail: boolean): void {
  failReceiptInsertForTests = fail;
}

/**
 * Commit campaign consequences and their combat-outcome receipt as one
 * immediate transaction. The receipt lookup happens before the journal
 * append, so a duplicate or a different version of an accepted outcome
 * answers from its receipt without appending. On the first receipt only,
 * after the consequences and the receipt are written, `afterCommit` (the
 * saved-record rewrite a server binder gives the store, U35g) runs on the
 * transaction's handle, so a throw from it rolls the consequences and the
 * receipt back.
 */
export async function appendCampaignCombatOutcomeBatch(
  journal: SQLiteEventJournalWriter<ICampaignJournalEnvelope>,
  input: {
    readonly campaignId: string;
    readonly outcomeId: string;
    readonly outcomeVersion: number;
    readonly commandId: string;
    readonly events: readonly ICampaignEvent[];
    readonly expectedPostStateDigest: string;
  },
  afterCommit?: CampaignCommandCommitHook,
  canWrite?: CampaignCommandGuard,
): Promise<CampaignCombatOutcomeInboxResult> {
  const batch = toJournalBatch(input);
  return journal.appendWithExtension(batch, (db, append) => {
    const accepted = readCombatOutcomeReceipt(db, input.outcomeId);
    if (accepted) {
      if (accepted.outcomeVersion === input.outcomeVersion) {
        return { kind: 'duplicate', receipt: accepted };
      }
      return {
        kind: 'outcome-version-conflict',
        outcomeId: input.outcomeId,
        acceptedVersion: accepted.outcomeVersion,
        receivedVersion: input.outcomeVersion,
      };
    }

    if (canWrite && !canWrite(db, input.campaignId))
      return { kind: 'integrity-conflict' };
    const appended = append();
    if (appended.kind !== 'committed') {
      if (appended.kind === 'revision-conflict') {
        return {
          kind: 'sequence-conflict',
          expectedNextSequence: appended.expectedRevision,
          actualNextSequence: appended.actualRevision,
        };
      }
      if (appended.kind === 'command-identity-conflict') {
        return { kind: 'duplicate-command', commandId: appended.commandId };
      }
      return { kind: 'integrity-conflict' };
    }
    if (failReceiptInsertForTests) {
      throw new Error('test-crash-before-receipt-insert');
    }
    const receipt = writeCombatOutcomeReceipt(
      db,
      input.campaignId,
      input,
      appended.receipt,
    );
    afterCommit?.(db, input.campaignId);
    return { kind: 'committed', receipt };
  });
}

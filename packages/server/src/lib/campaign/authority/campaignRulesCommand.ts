/**
 * One SetHouseRules transition for a verified local owner or live GM.
 * The caller authenticates before receipt lookup and retains its write lock
 * through projection verification. Only creation supplies an already planned row.
 * @spec openspec/specs/campaign-authority/spec.md
 * @spec openspec/specs/campaign-presets/spec.md
 */
import type Database from 'better-sqlite3';

import type { ICampaignAuthoritativeState } from '@/types/campaign/CampaignSync';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';
import type {
  RuleReceipt,
  SetHouseRules,
  SoloHead,
} from '@/types/campaign/SoloCampaign';
import type {
  CampaignHouseRules,
  HouseRulesDraft,
} from '@/types/gameplay/HouseRules';

import {
  campaignFieldOverlap,
  diffCampaignFields,
} from '@/lib/campaign/authority/campaignCommandFieldSet';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import { campaignRecordRow } from '@/services/campaignPersistence/CampaignPersistenceService';
import { completeCampaignRuleDecision } from '@/services/campaignPersistence/CampaignRuleMigrationStore';
import {
  readRuleReceipt,
  saveRuleReceipt,
} from '@/services/campaignPersistence/CampaignRuleReceipts';
import { hashState } from '@/utils/events/hashUtils';
import { reviewHouseRules } from '@/utils/gameplay/houseRules';

import {
  toJournalBatch,
  type ICampaignJournalEnvelope,
} from '../sync/JournalCampaignEventStore';
import {
  checkCampaignCommandProjection,
  prepareCampaignCommand,
} from './campaignCommandProjection';
import { sameCampaignHead } from './campaignLaunchHead';
import { campaignSnapshotEvent } from './campaignSourceGenesis';

export class StaleHouseRulesError extends Error {
  constructor(
    readonly saved: CampaignHouseRules,
    readonly proposed: HouseRulesDraft,
    readonly current: SoloHead,
    readonly conflictingFields: readonly string[],
  ) {
    super('Campaign changed. Review the saved and proposed battle rules.');
  }
}

interface IWriteSource {
  readonly ownerId: string;
  readonly sessionId?: string;
  readonly record: SerializedCampaign;
  readonly head: SoloHead;
  readonly journalState?: ICampaignAuthoritativeState;
  readonly journalBase?: ICampaignAuthoritativeState;
  readonly readSelection: () => CampaignHouseRules | undefined;
  readonly readCommitted: () => {
    readonly head: SoloHead;
    readonly selection: CampaignHouseRules;
    readonly journalState?: ICampaignAuthoritativeState;
  };
  readonly establishJournal?: (commandId: string) => void;
}

function appendSelection(
  db: Database.Database,
  source: IWriteSource,
  prior: ICampaignAuthoritativeState,
  selection: CampaignHouseRules,
  command: SetHouseRules,
  fingerprint: string,
) {
  const { campaignId } = prior;
  const sequence =
    command.expected.kind === 'head' ? command.expected.revision : 0;
  const commandId = source.sessionId
    ? 'shared-rules:' +
      hashState([
        campaignId,
        source.sessionId,
        source.ownerId,
        command.commandId,
      ])
    : 'solo-rules:' + hashState([source.ownerId, command.commandId]);
  const event = campaignSnapshotEvent(
    { ...prior, houseRules: selection },
    sequence,
    new Date().toISOString(),
    source.ownerId,
  );
  const prepared = prepareCampaignCommand(prior, { campaignId, commandId }, [
    event,
  ]);
  const batch = toJournalBatch({ ...prepared, intentFingerprint: fingerprint });
  const result = new SQLiteEventJournal<ICampaignJournalEnvelope>(
    db,
  ).appendInBorrowedTransaction(batch);
  if (result.kind !== 'committed')
    throw new Error('Rules journal append refused: ' + result.kind);
  if (sequence === 0) {
    if (!source.establishJournal)
      throw new Error('Cannot establish journal authority');
    source.establishJournal(commandId);
  }
  return prepared;
}

/** A shared command is specific to both the active session and the GM. */
export function houseRulesCommandFingerprint(
  command: SetHouseRules,
  source?: Pick<IWriteSource, 'sessionId' | 'ownerId'>,
): string {
  return hashState(
    source?.sessionId ? [source.sessionId, source.ownerId, command] : command,
  );
}

export function commitHouseRules(
  db: Database.Database,
  source: IWriteSource,
  command: SetHouseRules,
): RuleReceipt {
  if (!db.inTransaction)
    throw new Error('Rules need the campaign command transaction');
  const { campaignId } = source.record;
  const { journalState } = source;
  const fingerprint = houseRulesCommandFingerprint(command, source);
  const retry = readRuleReceipt(db, campaignId, command.commandId, fingerprint);
  if (retry) return retry;
  const previous = source.readSelection();
  if (!sameCampaignHead(source.head, command.expected)) {
    if (!previous)
      throw new Error(
        'Campaign changed. Review the proposed battle rules again.',
      );
    // A setting always needs an exact head, even if a different field
    // changed. Distinguish a competing edit when we can replay the base.
    const { journalBase, journalState } = source;
    const conflicts =
      journalBase && journalState
        ? campaignFieldOverlap(
            ['houseRules'],
            diffCampaignFields(journalBase, journalState),
          )
        : [];
    throw new StaleHouseRulesError(
      previous,
      command.selection,
      source.head,
      conflicts,
    );
  }
  if (previous) {
    const proposed = reviewHouseRules({
      ...command.selection,
      revision: previous.revision,
    });
    if (proposed.digest === reviewHouseRules(previous).digest) {
      const receipt = {
        campaignId,
        commandId: command.commandId,
        head: source.head,
        selection: previous,
      };
      saveRuleReceipt(db, fingerprint, receipt);
      return receipt;
    }
  }
  let record = source.record;
  if (source.head.kind !== 'snapshot' || source.head.version !== 0) {
    const plan = campaignRecordRow.plan(
      db,
      record,
      record.version,
      record.instanceId,
      source.ownerId,
    );
    if (plan.kind !== 'ok')
      throw new Error('Cannot save battle rules: ' + plan.kind);
    record = plan.record;
  }
  const { selection } = reviewHouseRules({
    ...command.selection,
    revision: (previous?.revision ?? 0) + 1,
  });
  campaignRecordRow.write(db, {
    ...record,
    body: { ...record.body, houseRules: selection },
  });
  completeCampaignRuleDecision(db, source.record);
  const batch =
    journalState &&
    appendSelection(db, source, journalState, selection, command, fingerprint);
  const committed = source.readCommitted();
  if (
    hashState(committed.selection) !== hashState(selection) ||
    (batch &&
      (!committed.journalState ||
        checkCampaignCommandProjection(
          committed.journalState,
          batch.events,
          batch.expectedPostStateDigest,
        ).kind === 'divergent'))
  )
    throw new Error('Committed rules diverge from the source projection');
  const receipt = {
    campaignId,
    commandId: command.commandId,
    head: committed.head,
    selection: committed.selection,
  };
  saveRuleReceipt(db, fingerprint, receipt);
  return receipt;
}

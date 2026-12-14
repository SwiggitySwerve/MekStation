/**
 * Source-only SetHouseRules pipeline. All durable changes, including the
 * initial binding and replay-checked receipt, share one write transaction.
 * @spec openspec/specs/campaign-authority/spec.md
 * @spec openspec/specs/campaign-presets/spec.md
 */
import type Database from 'better-sqlite3';

import { randomUUID } from 'node:crypto';

import type { ICampaignAuthoritativeState } from '@/types/campaign/CampaignSync';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import {
  readCampaignMigrationMarker,
  writeCampaignMigrationMarker,
} from '@/services/campaignPersistence/CampaignMigrationMarkerStore';
import { campaignRecordRow } from '@/services/campaignPersistence/CampaignPersistenceService';
import {
  authenticateSoloOwner,
  bindNewSoloOwner,
  hasSoloBinding,
  readSoloRuleReceipt,
  saveSoloRuleReceipt,
  type SoloMode,
} from '@/services/campaignPersistence/SoloCampaignStore';
import {
  type ISoloCampaignAccess,
  type RuleReceipt,
  type SetHouseRules,
  type SoloHead,
  setHouseRulesSchema,
  soloRequestIdSchema,
} from '@/types/campaign/SoloCampaign';
import {
  type CampaignHouseRules,
  type HouseRulesDraft,
  MEKSTATION_V1,
} from '@/types/gameplay/HouseRules';
import { hashState } from '@/utils/events/hashUtils';
import { reviewHouseRules } from '@/utils/gameplay/houseRules';

import {
  toJournalBatch,
  type ICampaignJournalEnvelope,
} from '../sync/JournalCampaignEventStore';
import { recordFirstJournalAuthorityCommand } from './campaignAuthorityMigration';
import {
  campaignFieldOverlap,
  diffCampaignFields,
} from './campaignCommandFieldSet';
import {
  checkCampaignCommandProjection,
  prepareCampaignCommand,
} from './campaignCommandProjection';
import { getOrCreateHostInstanceId } from './campaignHostInstance';
import {
  campaignLaunchHeadPorts,
  campaignStreamRef,
} from './campaignLaunchHead';
import {
  authoritativeStateFromSerializedCampaign,
  campaignSnapshotEvent,
} from './campaignSourceGenesis';
import {
  assertSoloSource,
  readSoloAuthority,
  readSoloSource,
  resolveSoloSource,
  sameSoloHead,
  soloDatabase,
} from './soloAuthority';
import { soloJournalMarker } from './soloJournal';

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
  readonly record: SerializedCampaign;
  readonly previous?: CampaignHouseRules;
  readonly journalState?: ICampaignAuthoritativeState;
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
  const commandId =
    'solo-rules:' + hashState([source.ownerId, command.commandId]);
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
    const stamped = recordFirstJournalAuthorityCommand(
      soloJournalMarker(campaignId),
      commandId,
    );
    if (stamped.kind !== 'ok')
      throw new Error('Cannot establish journal authority');
    writeCampaignMigrationMarker(stamped.marker, db);
  }
  return prepared;
}

function setHouseRules(
  db: Database.Database,
  access: ISoloCampaignAccess,
  source: IWriteSource,
  command: SetHouseRules,
): RuleReceipt {
  const { campaignId } = access;
  const { record, previous, journalState } = source;
  const fingerprint = hashState(command);
  const { selection } = reviewHouseRules({
    ...command.selection,
    revision: (previous?.revision ?? 0) + 1,
  });
  campaignRecordRow.write(db, {
    ...record,
    body: { ...record.body, houseRules: selection },
  });
  const batch =
    journalState &&
    appendSelection(db, source, journalState, selection, command, fingerprint);
  const committed = readSoloSource(db, access);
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
  saveSoloRuleReceipt(db, fingerprint, receipt);
  return receipt;
}

/** A new local source only. An existing or previously shared campaign cannot be claimed here. */
export function createSoloCampaign(
  envelope: SerializedCampaign,
  mode: SoloMode,
  selection: HouseRulesDraft = {
    baseId: MEKSTATION_V1.baseId,
    baseVersion: MEKSTATION_V1.baseVersion,
    overrides: {},
  },
  credential?: string,
): ISoloCampaignAccess {
  const db = soloDatabase();
  return db
    .transaction(() => {
      const campaignId = soloRequestIdSchema.parse(envelope.campaignId);
      if (hasSoloBinding(db, campaignId))
        throw new Error(
          'This campaign ID was previously used. Choose a new ID for the new campaign.',
        );
      if (
        envelope.body.houseRules !== undefined ||
        envelope.version !== 0 ||
        readCampaignMigrationMarker(campaignId, db).kind !== 'not_found' ||
        campaignLaunchHeadPorts().hasJournalStream(
          campaignStreamRef(campaignId),
        )
      )
        throw new Error(
          'Solo creation requires a new campaign without stored rules or authority',
        );
      const plan = campaignRecordRow.plan(
        db,
        envelope,
        0,
        getOrCreateHostInstanceId(db),
      );
      if (plan.kind !== 'ok')
        throw new Error('Cannot create solo campaign: ' + plan.kind);
      const { record } = plan;
      assertSoloSource(db, record);
      const access = bindNewSoloOwner(
        db,
        campaignId,
        record.instanceId,
        mode,
        credential,
      );
      const binding = authenticateSoloOwner(db, access);
      const command = setHouseRulesSchema.parse({
        kind: 'SetHouseRules',
        commandId: randomUUID(),
        expected: { kind: 'snapshot', version: 0 },
        selection,
      });
      setHouseRules(
        db,
        access,
        {
          record,
          ownerId: binding.owner_id,
          journalState:
            mode === 'journal'
              ? authoritativeStateFromSerializedCampaign(record)
              : undefined,
        },
        command,
      );
      return access;
    })
    .immediate();
}

export function readSoloRules(access: ISoloCampaignAccess): {
  readonly head: SoloHead;
  readonly rules: ReturnType<typeof reviewHouseRules>;
} {
  const db = soloDatabase();
  return db
    .transaction(() => {
      const { head, selection } = readSoloSource(db, access);
      return { head, rules: reviewHouseRules(selection) };
    })
    .deferred();
}

/** @internal Only the source pipeline can provide the open write transaction. */
export function commitSoloHouseRules(
  db: Database.Database,
  access: ISoloCampaignAccess,
  input: unknown,
): RuleReceipt {
  if (db !== soloDatabase() || !db.inTransaction)
    throw new Error('Rules need the campaign command transaction');
  const command = setHouseRulesSchema.parse(input);
  const authority = readSoloAuthority(db, access, command.expected);
  const fingerprint = hashState(command);
  const retry = readSoloRuleReceipt(
    db,
    access.campaignId,
    command.commandId,
    fingerprint,
  );
  if (retry) return retry;
  const source = resolveSoloSource(authority);
  if (!sameSoloHead(source.head, command.expected)) {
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
      source.selection,
      command.selection,
      source.head,
      conflicts,
    );
  }
  const proposed = reviewHouseRules({
    ...command.selection,
    revision: source.selection.revision,
  });
  if (proposed.digest === reviewHouseRules(source.selection).digest) {
    const receipt = {
      campaignId: access.campaignId,
      commandId: command.commandId,
      head: source.head,
      selection: source.selection,
    };
    saveSoloRuleReceipt(db, fingerprint, receipt);
    return receipt;
  }
  const plan = campaignRecordRow.plan(
    db,
    source.record,
    source.record.version,
    source.record.instanceId,
    source.ownerId,
  );
  if (plan.kind !== 'ok')
    throw new Error('Cannot save battle rules: ' + plan.kind);
  return setHouseRules(
    db,
    access,
    { ...source, record: plan.record, previous: source.selection },
    command,
  );
}

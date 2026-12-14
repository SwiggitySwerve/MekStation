/**
 * Source-only SetHouseRules pipeline. All durable changes, including the
 * initial binding and replay-checked receipt, share one write transaction.
 * @spec openspec/specs/campaign-authority/spec.md
 * @spec openspec/specs/campaign-presets/spec.md
 */
import type Database from 'better-sqlite3';

import { randomUUID } from 'node:crypto';

import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import {
  readCampaignMigrationMarker,
  writeCampaignMigrationMarker,
} from '@/services/campaignPersistence/CampaignMigrationMarkerStore';
import { campaignRecordRow } from '@/services/campaignPersistence/CampaignPersistenceService';
import { campaignRuleNotice } from '@/services/campaignPersistence/CampaignRuleMigrationStore';
import {
  authenticateSoloOwner,
  bindNewSoloOwner,
  hasSoloBinding,
  type SoloMode,
} from '@/services/campaignPersistence/SoloCampaignStore';
import {
  type ISoloCampaignAccess,
  type RuleReceipt,
  type SoloHead,
  setHouseRulesSchema,
  soloRequestIdSchema,
} from '@/types/campaign/SoloCampaign';
import {
  type HouseRulesDraft,
  DEFAULT_HOUSE_RULES_DRAFT,
} from '@/types/gameplay/HouseRules';
import { reviewHouseRules } from '@/utils/gameplay/houseRules';

import { recordFirstJournalAuthorityCommand } from './campaignAuthorityMigration';
import { getOrCreateHostInstanceId } from './campaignHostInstance';
import {
  campaignLaunchHeadPorts,
  campaignStreamRef,
} from './campaignLaunchHead';
import { commitHouseRules } from './campaignRulesCommand';
import { authoritativeStateFromSerializedCampaign } from './campaignSourceGenesis';
import {
  assertSoloSource,
  readSoloAuthority,
  readSoloSource,
  resolveSoloSource,
  soloDatabase,
} from './soloAuthority';
import { soloJournalMarker } from './soloJournal';

export { StaleHouseRulesError } from './campaignRulesCommand';

/** A new local source only. An existing or previously shared campaign cannot be claimed here. */
export function createSoloCampaign(
  envelope: SerializedCampaign,
  mode: SoloMode,
  selection: HouseRulesDraft = DEFAULT_HOUSE_RULES_DRAFT,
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
      commitHouseRules(
        db,
        {
          record,
          head: command.expected,
          readSelection: () => undefined,
          readCommitted: () => readSoloSource(db, access),
          establishJournal: (commandId) => {
            const stamped = recordFirstJournalAuthorityCommand(
              soloJournalMarker(campaignId),
              commandId,
            );
            if (stamped.kind !== 'ok')
              throw new Error('Cannot establish journal authority');
            writeCampaignMigrationMarker(stamped.marker, db);
          },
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
  return commitHouseRules(
    db,
    {
      ...authority,
      readSelection: () => {
        const notice = campaignRuleNotice(db, authority.record);
        if (
          (notice === 'unknown' || notice === 'different') &&
          authority.journalState?.houseRules === undefined
        )
          return undefined;
        return resolveSoloSource(authority).selection;
      },
      readCommitted: () => readSoloSource(db, access),
    },
    command,
  );
}

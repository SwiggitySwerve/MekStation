/**
 * A new ordinary campaign starts with the pinned MekStation v1 default at
 * revision 1, set by the one SetHouseRules transition inside its creation
 * transaction. Only the ordinary item PUT opts in. A direct
 * `saveCampaign(..., 0)` (historical import), legacy adoption, cutover
 * conversion, replica redemption and explicit solo creation keep their own
 * paths, and an id with any earlier trace is never pinned.
 */
import type Database from 'better-sqlite3';

import { randomUUID } from 'node:crypto';

import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';
import type { SoloHead } from '@/types/campaign/SoloCampaign';
import type { CampaignHouseRules } from '@/types/gameplay/HouseRules';

import { readEffectiveStreamHead } from '@/lib/events/journal/EventHistoryEffectiveStreamHead';
import { SQLiteEventHistoryBranchStore } from '@/lib/events/journal/SQLiteEventHistoryBranchStore';
import { readCampaignMigrationMarker } from '@/services/campaignPersistence/CampaignMigrationMarkerStore';
import {
  campaignRecordRow,
  saveCampaign,
  type CampaignSaveResult,
} from '@/services/campaignPersistence/CampaignPersistenceService';
import {
  ensureRuleReceipts,
  readRuleReceipt,
  storedRuleCommandIds,
} from '@/services/campaignPersistence/CampaignRuleReceipts';
import { hasSoloBinding } from '@/services/campaignPersistence/SoloCampaignStore';
import { tableExists } from '@/services/persistence/sqliteSchema';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { setHouseRulesSchema } from '@/types/campaign/SoloCampaign';
import {
  campaignHouseRulesSchema,
  DEFAULT_HOUSE_RULES_DRAFT,
} from '@/types/gameplay/HouseRules';
import { hashState } from '@/utils/events/hashUtils';
import { reviewHouseRules } from '@/utils/gameplay/houseRules';

import { getOrCreateHostInstanceId } from './campaignHostInstance';
import { campaignStreamRef, hasJournalStream } from './campaignLaunchHead';
import { readCampaignJournalState } from './campaignRecordJournalState';
import {
  commitHouseRules,
  houseRulesCommandFingerprint,
} from './campaignRulesCommand';
import { isCampaignSourceHere } from './localCampaignSource';

const CREATION_COMMAND_PREFIX = 'new-campaign:';

function creationCommand(commandId: string) {
  return setHouseRulesSchema.parse({
    kind: 'SetHouseRules',
    commandId,
    expected: { kind: 'snapshot', version: 0 },
    selection: DEFAULT_HOUSE_RULES_DRAFT,
  });
}

/**
 * Recognize an ordinary snapshot made by this host after the writer switch.
 * Only creation has a zero-version request and a first-version receipt.
 * This read supplies no credential and grants no right to edit or launch.
 */
export function hasOrdinarySnapshotOrigin(
  db: Database.Database,
  record: SerializedCampaign,
): boolean {
  if (!isCampaignSourceHere(db, record)) return false;
  const ids = storedRuleCommandIds(db, record.campaignId).filter((id) =>
    id.startsWith(CREATION_COMMAND_PREFIX),
  );
  const [id, ...otherIds] = ids;
  if (id === undefined) return false;
  if (otherIds.length) throw new Error('Ambiguous ordinary creation receipts');
  const command = creationCommand(id);
  const receipt = readRuleReceipt(
    db,
    record.campaignId,
    command.commandId,
    houseRulesCommandFingerprint(command),
  );
  if (
    receipt?.head.kind !== 'snapshot' ||
    receipt.head.version !== 1 ||
    hashState(receipt.selection) !==
      hashState(withNewCampaignRules(record).body.houseRules) ||
    hashState(record.body.houseRules ?? null) !== hashState(receipt.selection)
  )
    throw new Error('Ordinary creation receipt and saved rules disagree');
  return true;
}

/**
 * Whether the identified save `writeId` created this campaign. The rule
 * receipt outlives a deletion, unlike the save's own receipt. It covers only
 * the first creation of an id made since creations carry their save id.
 */
export function wasCreatedByWrite(
  db: Database.Database,
  campaignId: string,
  writeId: string,
): boolean {
  return storedRuleCommandIds(db, campaignId).includes(
    CREATION_COMMAND_PREFIX + writeId,
  );
}

/** Whether `table` exists and has a row whose `column` names this campaign. */
function names(
  db: Database.Database,
  table: string,
  column: string,
  campaignId: string,
): boolean {
  return (
    tableExists(db, table) &&
    !!db
      .prepare(`SELECT 1 FROM ${table} WHERE ${column} = ? LIMIT 1`)
      .get(campaignId)
  );
}

/**
 * No record, authority marker, journal event (on any branch), solo binding,
 * rule receipt or rule migration decision has ever named this id. Deleting
 * a campaign row leaves the others, so a reused id is not new.
 */
export function isUnestablishedCampaign(
  db: Database.Database,
  campaignId: string,
): boolean {
  return (
    !names(db, 'campaigns', 'id', campaignId) &&
    readCampaignMigrationMarker(campaignId, db).kind === 'not_found' &&
    !hasJournalStream(db, campaignStreamRef(campaignId)) &&
    !hasSoloBinding(db, campaignId) &&
    !names(db, 'solo_rule_receipts', 'campaign_id', campaignId) &&
    !names(db, 'campaign_battle_rule_migrations', 'campaignId', campaignId)
  );
}

/**
 * `record` with the selection SetHouseRules gives a new campaign. A journal
 * genesis must carry it before the transition commits; the transition then
 * verifies the record and the journal hold exactly this selection.
 */
export function withNewCampaignRules(
  record: SerializedCampaign,
): SerializedCampaign {
  const { selection } = reviewHouseRules({
    ...DEFAULT_HOUSE_RULES_DRAFT,
    revision: 1,
  });
  return { ...record, body: { ...record.body, houseRules: selection } };
}

function readCommittedRules(
  db: Database.Database,
  campaignId: string,
  mode: 'snapshot' | 'journal',
): { readonly head: SoloHead; readonly selection: CampaignHouseRules } {
  const row = db
    .prepare('SELECT version, payload FROM campaigns WHERE id = ?')
    .get(campaignId) as { version: number; payload: string } | undefined;
  if (!row) throw new Error('New campaign record is missing');
  const selection = campaignHouseRulesSchema.parse(
    (JSON.parse(row.payload) as SerializedCampaign).body.houseRules,
  );
  if (mode === 'snapshot')
    return { head: { kind: 'snapshot', version: row.version }, selection };
  if (
    hashState(readCampaignJournalState(db, campaignId).houseRules ?? null) !==
    hashState(selection)
  )
    throw new Error('New campaign genesis and record rules diverge');
  const stream = campaignStreamRef(campaignId);
  const branches = new SQLiteEventHistoryBranchStore(db);
  const { effectiveGeneration } = branches.requireEffectiveHead(stream);
  const { branchId, revision } = readEffectiveStreamHead(db, branches, stream);
  return {
    head: { kind: 'head', branchId, revision, effectiveGeneration },
    selection,
  };
}

/**
 * Commit the default through SetHouseRules on the creation transaction that
 * planned `record` from no prior row. It writes the row and the receipt. In
 * journal mode the caller has already appended a genesis carrying
 * `withNewCampaignRules`, so the receipt names the head after that genesis.
 * The receipt is named after `writeId`, the save that creates the campaign,
 * so that `wasCreatedByWrite` knows it again.
 */
export function commitNewCampaignRules(
  db: Database.Database,
  record: SerializedCampaign,
  mode: 'snapshot' | 'journal',
  writeId: string = randomUUID(),
): void {
  ensureRuleReceipts(db);
  const command = creationCommand(CREATION_COMMAND_PREFIX + writeId);
  commitHouseRules(
    db,
    {
      record,
      head: command.expected,
      ownerId: record.instanceId,
      readSelection: () => undefined,
      readCommitted: () => readCommittedRules(db, record.campaignId, mode),
    },
    command,
  );
}

/**
 * The ordinary item PUT's snapshot-storage write. Only a create of an
 * unestablished id is pinned; everything else is `saveCampaign`.
 */
export function saveOrdinaryCampaign(
  envelope: SerializedCampaign,
  baseVersion: number,
  writeId?: string,
): CampaignSaveResult {
  if (baseVersion !== 0) return saveCampaign(envelope, baseVersion);
  const db = getSQLiteService().getDatabase();
  const hostInstanceId = getOrCreateHostInstanceId(db);
  return db
    .transaction((): CampaignSaveResult => {
      if (!isUnestablishedCampaign(db, envelope.campaignId))
        return saveCampaign(envelope, 0);
      const plan = campaignRecordRow.plan(db, envelope, 0, hostInstanceId);
      if (plan.kind !== 'ok') return plan;
      const record = withNewCampaignRules(plan.record);
      commitNewCampaignRules(db, record, 'snapshot', writeId);
      return { kind: 'ok', record };
    })
    .immediate();
}

/**
 * Per-campaign expectations derived from the unconverted snapshot through
 * the owners the converter uses: envelope hydration, the rule decision store,
 * the receipt reader, the launch head and the stored campaign claim. Only
 * rows they fully explain pass.
 * @spec openspec/specs/campaign-authority/spec.md
 * @spec openspec/specs/campaign-persistence/spec.md
 */
import type Database from 'better-sqlite3';

import { createHash } from 'node:crypto';

import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';
import type { CampaignHouseRules } from '@/types/gameplay/HouseRules';

import { hydrateCampaignRecord } from '@/lib/campaign/authority/campaignAuthorityHydrate';
import { houseRulesCommandFingerprint } from '@/lib/campaign/authority/campaignRulesCommand';
import { CURRENT_CAMPAIGN_SCHEMA_VERSION } from '@/lib/campaign/persistence/campaignMigration';
import {
  campaignRuleNotice,
  readCampaignRuleDecision,
} from '@/services/campaignPersistence/CampaignRuleMigrationStore';
import { readRuleReceipt } from '@/services/campaignPersistence/CampaignRuleReceipts';
import {
  hasSoloBinding,
  storedSoloOwnerId,
} from '@/services/campaignPersistence/SoloCampaignStore';
import { DEFAULT_HOUSE_RULES_DRAFT } from '@/types/gameplay/HouseRules';
import { hashState } from '@/utils/events/hashUtils';

import type { IConvertedCampaign } from '../campaign/convertCampaignRules';
import type { ITableDiff, ITableRow } from './tableDiff';

import {
  autoPinCommandId,
  soloUnclaimed,
  storedCampaignClaim,
} from '../campaign/campaignClaim';
import { canonicalJson, encodeSqliteValue } from '../sqlite/sqliteCanonical';
import { CampaignConversionIssueCode as Code } from './campaignConversionTypes';
import {
  campaignHeadOn,
  type CampaignHead,
  type Explain,
  type IJournalPin,
  type Report,
} from './journalSuffix';
import { integerCell, textCell } from './tableDiff';

const DECIDED = new Set<string>(['equivalent', 'different', 'unknown']);

export interface ICampaignTables {
  readonly campaigns: ITableDiff;
  readonly decisions?: ITableDiff;
  readonly receipts?: ITableDiff;
}

export interface ICampaignOutcome {
  readonly pins: IJournalPin[];
  readonly replicas: number;
  readonly envelopeMigrations: number;
  readonly pinned: number;
  readonly decisionsAdded: number;
  readonly receiptsAdded: number;
}

type MutableOutcome = {
  -readonly [K in keyof ICampaignOutcome]: ICampaignOutcome[K];
};

interface IContext {
  readonly before: Database.Database;
  readonly after: Database.Database;
  readonly host: string;
  readonly tables: ICampaignTables;
  readonly explain: Explain;
  readonly report: Report;
}

function plain(value: unknown): string {
  return canonicalJson(JSON.parse(JSON.stringify(value)));
}

function hydrate(row: ITableRow | undefined, host: string) {
  const payload = textCell(row, 'payload');
  if (payload === undefined) throw new Error('Campaign payload is not text');
  const hydrated = hydrateCampaignRecord(JSON.parse(payload), host);
  if (hydrated.kind !== 'ok') throw new Error('Campaign authority unresolved');
  return { payload, record: hydrated.record };
}

function addedWhere(
  table: ITableDiff | undefined,
  cells: Readonly<Record<string, string>>,
): string[] {
  return (table?.added ?? []).filter((key) =>
    Object.entries(cells).every(
      ([column, value]) => textCell(table?.after.get(key), column) === value,
    ),
  );
}

/**
 * The converter's unclaimed flag from the snapshot's stored owner, workspace
 * and journal rows. Throws where the converter itself refuses the record.
 */
function expectedUnclaimed(
  db: Database.Database,
  record: SerializedCampaign,
): boolean {
  if (record.authority.role !== 'source') return false;
  const claim = storedCampaignClaim(db, record);
  if (claim.kind !== 'solo') return claim.kind === 'unclaimed';
  const ownerId = storedSoloOwnerId(db, record.campaignId);
  if (ownerId === undefined) throw new Error('Stored solo owner missing');
  return soloUnclaimed(claim, ownerId);
}

function withoutDigest(head: CampaignHead) {
  const { digest: _digest, ...rest } = head;
  return rest;
}

/** The auto-pin receipt, bound to the exact pre-conversion head. */
function verifyReceipt(
  ctx: IContext,
  record: SerializedCampaign,
  sourceSha256: string,
  afterRecord: SerializedCampaign,
) {
  const { campaignId } = record;
  const commandId = autoPinCommandId(sourceSha256);
  const before = campaignHeadOn(ctx.before, record);
  const after = campaignHeadOn(ctx.after, afterRecord);
  const fingerprint = houseRulesCommandFingerprint({
    kind: 'SetHouseRules',
    commandId,
    expected: withoutDigest(before),
    selection: DEFAULT_HOUSE_RULES_DRAFT,
  });
  const receipt = readRuleReceipt(
    ctx.after,
    campaignId,
    commandId,
    fingerprint,
  );
  const keys = addedWhere(ctx.tables.receipts, {
    campaign_id: campaignId,
    command_id: commandId,
  });
  if (
    !receipt ||
    keys.length !== 1 ||
    plain(receipt.head) !== plain(withoutDigest(after)) ||
    hashState(receipt.selection) !==
      hashState({ ...DEFAULT_HOUSE_RULES_DRAFT, revision: 1 })
  )
    throw new Error('Auto-pin receipt does not match');
  ctx.explain(ctx.tables.receipts, keys[0]);
  return { before, after, selection: receipt.selection };
}

/** The converted row: owner migration, plus the pin's version and selection. */
function verifyCampaignRow(
  ctx: IContext,
  key: string,
  record: SerializedCampaign,
  selection: CampaignHouseRules | undefined,
): boolean {
  const { campaigns } = ctx.tables;
  const prior = campaigns.before.get(key);
  const row = campaigns.after.get(key);
  const payload = textCell(row, 'payload');
  if (!prior || !row || payload === undefined) return false;
  const expected: SerializedCampaign = selection
    ? {
        ...record,
        version: record.version + 1,
        body: { ...record.body, houseRules: selection },
      }
    : record;
  if (plain(expected) !== plain(JSON.parse(payload))) return false;
  for (const [column, value] of row.cells) {
    if (column === 'payload') continue;
    const want =
      column === 'version'
        ? encodeSqliteValue(BigInt(expected.version))
        : column === 'schema_version'
          ? encodeSqliteValue(BigInt(expected.schemaVersion))
          : encodeSqliteValue(prior.cells.get(column));
    if (encodeSqliteValue(value) !== want) return false;
  }
  return true;
}

function verifyDecision(
  ctx: IContext,
  row: IConvertedCampaign,
  instanceId: string,
  afterRecord: SerializedCampaign,
) {
  const decision = readCampaignRuleDecision(ctx.after, afterRecord);
  const keys = addedWhere(ctx.tables.decisions, { campaignId: row.campaignId });
  if (
    !decision ||
    keys.length !== 1 ||
    decision.campaignId !== row.campaignId ||
    decision.instanceId !== instanceId ||
    decision.sourceSha256 !== row.sourceSha256 ||
    decision.fromSchema !== row.fromSchema ||
    decision.comparison !== row.status ||
    decision.resolved !== Number(row.status === 'equivalent') ||
    campaignRuleNotice(ctx.after, afterRecord) !== row.status
  )
    throw new Error('Rule decision does not match');
  ctx.explain(ctx.tables.decisions, keys[0]);
}

function verifyOne(
  ctx: IContext,
  key: string,
  row: IConvertedCampaign,
  outcome: MutableOutcome,
) {
  const { campaignId } = row;
  const { report } = ctx;
  const stored = ctx.tables.campaigns.before.get(key);
  const { payload, record } = hydrate(stored, ctx.host);
  const prior = readCampaignRuleDecision(ctx.before, record);
  const sourceSha256 =
    prior?.sourceSha256 ?? createHash('sha256').update(payload).digest('hex');
  const storedSchema = integerCell(stored, 'schema_version');
  const migrated = storedSchema !== record.schemaVersion;
  const replica = record.authority.role !== 'source';
  const decided = !replica && !prior && record.body.houseRules === undefined;
  const expectedStatus = replica
    ? 'replica'
    : decided
      ? DECIDED.has(row.status) && row.status
      : (campaignRuleNotice(ctx.before, record) ?? 'active');
  if (
    row.status !== expectedStatus ||
    row.unclaimed !== expectedUnclaimed(ctx.before, record) ||
    row.sourceSha256 !== sourceSha256 ||
    row.fromSchema !== (prior?.fromSchema ?? storedSchema) ||
    row.toSchema !== CURRENT_CAMPAIGN_SCHEMA_VERSION ||
    record.schemaVersion !== CURRENT_CAMPAIGN_SCHEMA_VERSION ||
    (replica && migrated)
  ) {
    report(Code.CampaignReport, 'campaigns', campaignId);
    return;
  }
  if (replica) outcome.replicas++;
  const pinned = decided && row.status === 'equivalent';
  if (!migrated && !pinned && !decided) return;
  const afterRow = ctx.tables.campaigns.after.get(key);
  if (!afterRow) return;
  let afterRecord: SerializedCampaign;
  try {
    afterRecord = hydrate(afterRow, ctx.host).record;
  } catch {
    report(Code.CampaignMismatch, 'campaigns', campaignId);
    return;
  }
  let selection: CampaignHouseRules | undefined;
  if (pinned) {
    try {
      const pin = verifyReceipt(ctx, record, sourceSha256, afterRecord);
      selection = pin.selection;
      outcome.pinned++;
      outcome.receiptsAdded++;
      if (pin.before.kind === 'head')
        outcome.pins.push({
          campaignId,
          shared: !hasSoloBinding(ctx.before, campaignId),
          ...pin,
        });
    } catch {
      report(Code.ReceiptMismatch, 'solo_rule_receipts', campaignId);
    }
  }
  if (migrated || pinned) {
    if (pinned && !selection) return;
    if (verifyCampaignRow(ctx, key, record, selection)) {
      ctx.explain(ctx.tables.campaigns, key);
      if (migrated) outcome.envelopeMigrations++;
    } else report(Code.CampaignMismatch, 'campaigns', campaignId);
  }
  if (decided) {
    try {
      verifyDecision(ctx, row, record.instanceId, afterRecord);
      outcome.decisionsAdded++;
    } catch {
      report(
        Code.DecisionMismatch,
        'campaign_battle_rule_migrations',
        campaignId,
      );
    }
  }
}

/** Reconciles the converter result with the snapshot, one campaign at a time. */
export function verifyCampaigns(
  ctx: IContext,
  rows: readonly IConvertedCampaign[],
): ICampaignOutcome {
  const outcome: MutableOutcome = {
    pins: [],
    replicas: 0,
    envelopeMigrations: 0,
    pinned: 0,
    decisionsAdded: 0,
    receiptsAdded: 0,
  };
  const byId = new Map<string, IConvertedCampaign>();
  for (const row of rows) {
    if (byId.has(row.campaignId))
      ctx.report(Code.CampaignReport, 'campaigns', row.campaignId);
    byId.set(row.campaignId, row);
  }
  const seen = new Set<string>();
  for (const [key, stored] of ctx.tables.campaigns.before) {
    const id = textCell(stored, 'id') ?? key;
    seen.add(id);
    const row = byId.get(id);
    if (!row) {
      ctx.report(Code.CampaignReport, 'campaigns', id);
      continue;
    }
    try {
      verifyOne(ctx, key, row, outcome);
    } catch {
      ctx.report(Code.CampaignReport, 'campaigns', id);
    }
  }
  for (const id of byId.keys())
    if (!seen.has(id)) ctx.report(Code.CampaignReport, 'campaigns', id);
  return outcome;
}

/**
 * Conversion on the staging database only. Authority is established before
 * interpreting any evidence. Existing selections and replica records stay put.
 * @spec openspec/specs/campaign-authority/spec.md
 * @spec openspec/specs/campaign-persistence/spec.md
 */
import type Database from 'better-sqlite3';

import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';

import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';
import type { ISoloCampaignAccess } from '@/types/campaign/SoloCampaign';

import { hydrateCampaignRecord } from '@/lib/campaign/authority/campaignAuthorityHydrate';
import { readHostInstanceId } from '@/lib/campaign/authority/campaignHostInstance';
import { commitHouseRules } from '@/lib/campaign/authority/campaignRulesCommand';
import { readSharedRuleSource } from '@/lib/campaign/authority/sharedCampaignRules';
import { readSoloAuthority } from '@/lib/campaign/authority/soloAuthority';
import { CURRENT_CAMPAIGN_SCHEMA_VERSION } from '@/lib/campaign/persistence/campaignMigration';
import {
  campaignRecordRow,
  readCampaign,
} from '@/services/campaignPersistence/CampaignPersistenceService';
import {
  campaignRuleNotice,
  readCampaignRuleDecision,
  storeCampaignRuleDecision,
} from '@/services/campaignPersistence/CampaignRuleMigrationStore';
import { ensureRuleReceipts } from '@/services/campaignPersistence/CampaignRuleReceipts';
import { hasSoloBinding } from '@/services/campaignPersistence/SoloCampaignStore';
import {
  compareBattleBehavior,
  type ICampaignArchiveIdentity,
  type RuleComparison,
} from '@/services/persistence/cutover/campaign/battleBehavior';
import {
  campaignHouseRulesSchema,
  DEFAULT_HOUSE_RULES_DRAFT,
} from '@/types/gameplay/HouseRules';
import { hashState } from '@/utils/events/hashUtils';

import {
  autoPinCommandId,
  soloUnclaimed,
  storedCampaignClaim,
} from './campaignClaim';

export interface IConvertedCampaign {
  readonly campaignId: string;
  readonly fromSchema: number;
  readonly toSchema: number;
  readonly status: 'active' | 'replica' | RuleComparison;
  /** No stored source authority for this campaign. */
  readonly unclaimed: boolean;
  readonly sourceSha256: string;
}

export interface ICampaignConversionOptions {
  /** External archive verifier. A version tag in the saved data is insufficient. */
  readonly verifiedEvidence?: (identity: ICampaignArchiveIdentity) => unknown;
  /** Existing credentials only, kept in memory. No new bindings are issued. */
  readonly getAccess?: (campaignId: string) => ISoloCampaignAccess | undefined;
  readonly afterCampaign?: (row: IConvertedCampaign) => void;
}

interface IStoredRow {
  readonly id: string;
  readonly payload: string;
  readonly version: number;
  readonly schema_version: number;
}

function verifyEnvelope(row: IStoredRow, host: string) {
  const raw = JSON.parse(row.payload);
  if (
    !Number.isSafeInteger(raw?.schemaVersion) ||
    raw.schemaVersion < 0 ||
    raw.schemaVersion > CURRENT_CAMPAIGN_SCHEMA_VERSION ||
    raw.schemaVersion !== row.schema_version
  )
    throw new Error('Unsupported or inconsistent campaign schema');
  if (
    !row.id ||
    raw.campaignId !== row.id ||
    raw.body?.id !== row.id ||
    raw.version !== row.version ||
    row.version < 1
  )
    throw new Error('Campaign row identity or version mismatch');
  const hydrated = hydrateCampaignRecord(raw, host);
  if (hydrated.kind !== 'ok') throw new Error('Unknown campaign authority');
  const { record } = hydrated;
  if (record.authority.role === 'source' && record.instanceId !== host)
    throw new Error('Foreign source authority');
  if (
    record.schemaVersion !== CURRENT_CAMPAIGN_SCHEMA_VERSION ||
    !isDeepStrictEqual(raw.body, record.body)
  )
    throw new Error('Campaign migration changed the saved body');
  return record;
}

function authority(
  db: Database.Database,
  record: SerializedCampaign,
  options: ICampaignConversionOptions,
) {
  const { campaignId } = record;
  const claim = storedCampaignClaim(db, record);
  if (claim.kind === 'solo') {
    const access = options.getAccess?.(campaignId);
    if (access?.campaignId !== campaignId)
      throw new Error('Verified local owner required');
    const source = readSoloAuthority(db, access);
    if (
      source.journalState &&
      hashState(source.journalState.houseRules ?? null) !==
        hashState(record.body.houseRules ?? null)
    )
      throw new Error('Journal and saved selection disagree');
    return { ...source, unclaimed: soloUnclaimed(claim, source.ownerId) };
  }
  if (claim.kind === 'shared-journal') {
    return {
      ...readSharedRuleSource(db, { campaignId }),
      ownerId: 'system',
      unclaimed: false,
    };
  }
  return {
    record,
    head: { kind: 'snapshot' as const, version: record.version },
    ownerId: 'system',
    unclaimed: claim.kind === 'unclaimed',
  };
}

function currentRecord(id: string) {
  const read = readCampaign(id);
  if (read.kind !== 'ok') throw new Error('Missing campaign after migration');
  return read.record;
}

function convertOne(
  db: Database.Database,
  row: IStoredRow,
  host: string,
  options: ICampaignConversionOptions,
): IConvertedCampaign {
  const record = verifyEnvelope(row, host);
  const { campaignId, instanceId } = record;
  const prior = readCampaignRuleDecision(db, record);
  const sourceSha256 =
    prior?.sourceSha256 ??
    createHash('sha256').update(row.payload).digest('hex');
  const fromSchema = prior?.fromSchema ?? row.schema_version;
  const base = {
    campaignId,
    fromSchema,
    toSchema: record.schemaVersion,
    sourceSha256,
  };
  if (record.authority.role !== 'source') {
    if (
      hasSoloBinding(db, campaignId) ||
      prior ||
      row.schema_version !== record.schemaVersion
    )
      throw new Error('Conflicting replica authority');
    return { ...base, status: 'replica', unclaimed: false };
  }
  if (row.schema_version !== record.schemaVersion) {
    campaignRecordRow.write(db, record, 'legacy-adoption');
    if (!isDeepStrictEqual(currentRecord(campaignId), record))
      throw new Error('Envelope did not round-trip');
  }
  const source = authority(db, record, options);
  const summary = { ...base, unclaimed: source.unclaimed };
  const selection = campaignHouseRulesSchema
    .optional()
    .parse(record.body.houseRules);
  if (prior || selection)
    return { ...summary, status: campaignRuleNotice(db, record) ?? 'active' };

  const identity = Object.freeze({ campaignId, instanceId, sourceSha256 });
  const evidence = options.verifiedEvidence?.(identity);
  const status = compareBattleBehavior(identity, evidence);
  ensureRuleReceipts(db);
  if (status === 'equivalent') {
    commitHouseRules(
      db,
      {
        ...source,
        readSelection: () => undefined,
        readCommitted: () => {
          const reloaded = authority(db, currentRecord(campaignId), options);
          return {
            ...reloaded,
            selection: campaignHouseRulesSchema.parse(
              reloaded.record.body.houseRules,
            ),
          };
        },
      },
      {
        kind: 'SetHouseRules',
        commandId: autoPinCommandId(sourceSha256),
        expected: source.head,
        selection: DEFAULT_HOUSE_RULES_DRAFT,
      },
    );
    const current = currentRecord(campaignId);
    const { houseRules, ...body } = current.body;
    if (
      !isDeepStrictEqual(body, record.body) ||
      !isDeepStrictEqual(houseRules, {
        ...DEFAULT_HOUSE_RULES_DRAFT,
        revision: 1,
      })
    )
      throw new Error('Pin changed unrelated campaign fields');
  }
  storeCampaignRuleDecision(db, {
    ...identity,
    fromSchema,
    comparison: status,
    resolved: status === 'equivalent' ? 1 : 0,
    evidenceHash: evidence === undefined ? null : hashState(evidence),
  });
  return { ...summary, status };
}

/** @internal Called inside the staged database's one immediate transaction. */
export function convertCampaignRules(
  db: Database.Database,
  options: ICampaignConversionOptions,
): IConvertedCampaign[] {
  if (!db.inTransaction)
    throw new Error('Campaign staging requires a transaction');
  const rows = db
    .prepare(
      'SELECT id,payload,version,schema_version FROM campaigns ORDER BY id',
    )
    .all() as IStoredRow[];
  const host = readHostInstanceId(db);
  if (!host && rows.length) throw new Error('No durable source host identity');
  return rows.map((row) => {
    const report = convertOne(db, row, host!, options);
    options.afterCampaign?.(report);
    return report;
  });
}

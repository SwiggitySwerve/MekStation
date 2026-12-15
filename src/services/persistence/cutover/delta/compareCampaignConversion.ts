/**
 * Read-only proof that a staged campaign database differs from its
 * unconverted snapshot only by what the conversion itself explains.
 * Every table outside the conversion's write set must be identical. Inside
 * it, every removed or changed existing row is an issue and every added or
 * changed row must be explained by a verified campaign step.
 * @spec openspec/specs/campaign-authority/spec.md
 * @spec openspec/specs/campaign-persistence/spec.md
 */
import { readHostInstanceId } from '@/lib/campaign/authority/campaignHostInstance';

import type { ISqliteDatabaseInventory } from '../sqlite';
import type {
  ICampaignConversionInput,
  ICampaignConversionIssue,
  ICampaignConversionProof,
} from './campaignConversionTypes';
import type { ITableDiff } from './tableDiff';

import { inventorySqliteDatabase } from '../sqlite';
import { canonicalJson, sha256Hex } from '../sqlite/sqliteCanonical';
import { verifyCampaigns } from './campaignChecks';
import { CampaignConversionIssueCode as Code } from './campaignConversionTypes';
import { compareConversionSchema, conversionSchema } from './conversionSchema';
import { verifyJournalSuffix, type IJournalTables } from './journalSuffix';
import { diffTable } from './tableDiff';

/** The converter's write set: campaign rows, decisions, receipts, journal. */
const CAMPAIGNS = 'campaigns';
const DECISIONS = 'campaign_battle_rule_migrations';
const RECEIPTS = 'solo_rule_receipts';
const JOURNAL = {
  events: 'event_journal_events',
  batches: 'event_journal_batches',
  entityRefs: 'event_journal_entity_refs',
  causations: 'event_journal_causations',
  heads: 'event_journal_stream_heads',
  storeState: 'event_journal_store_state',
} as const;
const WRITE_SET = new Set<string>([
  CAMPAIGNS,
  DECISIONS,
  RECEIPTS,
  ...Object.values(JOURNAL),
]);
function hashes(inventory: ISqliteDatabaseInventory) {
  return {
    contentHash: inventory.contentHash,
    schemaHash: inventory.schemaHash,
  };
}

export function compareCampaignConversion(
  input: ICampaignConversionInput,
): ICampaignConversionProof {
  const { before, after, campaigns } = input;
  const issues = new Map<string, ICampaignConversionIssue>();
  const report = (code: Code, table: string, campaignId?: string) => {
    const issue =
      campaignId === undefined ? { code, table } : { code, table, campaignId };
    issues.set(canonicalJson(issue), issue);
  };
  const was = inventorySqliteDatabase(before).inventory;
  const now = inventorySqliteDatabase(after).inventory;
  for (const inventory of [was, now])
    if (canonicalJson(inventory.integrity) !== canonicalJson(['ok']))
      report(Code.Integrity, 'database');
  if (was.userVersion !== now.userVersion) report(Code.UserVersion, 'database');

  const wasTables = new Map(was.tables.map((table) => [table.name, table]));
  const nowTables = new Map(now.tables.map((table) => [table.name, table]));
  const unchangedTables = new Set<string>();
  for (const [name, table] of nowTables) {
    const prior = wasTables.get(name);
    if (prior && canonicalJson(prior) === canonicalJson(table))
      unchangedTables.add(name);
  }
  const diffs = new Map<string, ITableDiff>();
  for (const name of WRITE_SET) {
    // Campaigns still need independent ownership and report checks on a
    // no-op. The store position must advance with each journal pin.
    if (
      name !== CAMPAIGNS &&
      name !== JOURNAL.storeState &&
      unchangedTables.has(name)
    )
      continue;
    if (wasTables.has(name) || nowTables.has(name)) {
      diffs.set(
        name,
        diffTable(
          name,
          before,
          wasTables.get(name),
          after,
          nowTables.get(name),
        ),
      );
    }
  }
  const explained = new Map<string, Set<string>>();
  const explain = (table: ITableDiff | undefined, key: string) => {
    if (!table) return;
    const keys = explained.get(table.table) ?? new Set<string>();
    keys.add(key);
    explained.set(table.table, keys);
  };

  const host = readHostInstanceId(before);
  if (host === null && campaigns.length) report(Code.CampaignReport, CAMPAIGNS);
  const campaignTable = diffs.get(CAMPAIGNS);
  const outcome =
    host !== null && campaignTable
      ? verifyCampaigns(
          {
            before,
            after,
            host,
            explain,
            report,
            tables: {
              campaigns: campaignTable,
              decisions: diffs.get(DECISIONS),
              receipts: diffs.get(RECEIPTS),
            },
          },
          campaigns,
        )
      : undefined;
  const journalTables: IJournalTables = Object.fromEntries(
    Object.entries(JOURNAL).map(([role, name]) => [role, diffs.get(name)]),
  );
  const journalEventsAdded = verifyJournalSuffix(
    before,
    after,
    outcome?.pins ?? [],
    journalTables,
    explain,
    report,
  );

  const owners = conversionSchema();
  const decided = (outcome?.decisionsAdded ?? 0) + (outcome?.pinned ?? 0) > 0;
  const added = compareConversionSchema(
    was.schema,
    now.schema,
    decided ? [...owners.receipts, ...owners.decisions] : [],
    report,
  );

  let unchanged = 0;
  let rowsAdded = 0;
  let rowsChanged = 0;
  const changed: string[] = [];
  for (const name of wasTables.keys())
    if (!nowTables.has(name)) report(Code.TableRemoved, name);
  for (const name of nowTables.keys()) {
    const prior = wasTables.get(name);
    if (unchangedTables.has(name)) {
      unchanged++;
      continue;
    }
    if (prior) changed.push(name);
    const diff = diffs.get(name);
    if (!diff) {
      if (prior) report(Code.TableChanged, name);
      continue;
    }
    const ok = explained.get(name) ?? new Set<string>();
    for (const _key of diff.removed) report(Code.RowRemoved, name);
    for (const key of diff.changed)
      if (!ok.has(key)) report(Code.RowChanged, name);
    for (const key of diff.added)
      if (!ok.has(key)) report(Code.RowUnexpected, name);
    rowsAdded += diff.added.length;
    rowsChanged += diff.changed.length;
  }

  const wasEdges = new Map(
    was.edges.map((edge) => [`${edge.fromTable}#${edge.foreignKeyId}`, edge]),
  );
  for (const edge of now.edges) {
    const prior = wasEdges.get(`${edge.fromTable}#${edge.foreignKeyId}`);
    if (edge.danglingCount !== (prior?.danglingCount ?? 0))
      report(Code.ForeignKey, edge.fromTable);
  }

  const counts = {
    campaigns: campaigns.length,
    replicas: outcome?.replicas ?? 0,
    envelopeMigrations: outcome?.envelopeMigrations ?? 0,
    pinned: outcome?.pinned ?? 0,
    decisionsAdded: outcome?.decisionsAdded ?? 0,
    receiptsAdded: outcome?.receiptsAdded ?? 0,
    journalEventsAdded,
    rowsAdded,
    rowsChanged,
  };
  const sorted = [...issues.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([, issue]) => issue);
  const campaignsHash = sha256Hex(
    canonicalJson(
      [...campaigns]
        .map((row) => [
          row.campaignId,
          row.fromSchema,
          row.toSchema,
          row.status,
          row.unclaimed,
          row.sourceSha256,
        ])
        .sort((a, b) => (String(a[0]) < String(b[0]) ? -1 : 1)),
    ),
  );
  const tables = { unchanged, changed: changed.sort(), added };
  const body = {
    clean: sorted.length === 0,
    issues: sorted,
    campaignsHash,
    counts,
    before: hashes(was),
    after: hashes(now),
    tables,
  };
  return {
    ...body,
    proofHash: sha256Hex(
      canonicalJson({ format: 'campaign-conversion-proof/1', ...body }),
    ),
  };
}

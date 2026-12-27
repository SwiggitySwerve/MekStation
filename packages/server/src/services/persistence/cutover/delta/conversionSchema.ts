/**
 * Schema the conversion path may create. The DDL is not restated here: the
 * owners that create it run once on a private in-memory database and the
 * resulting `sqlite_schema` rows are the only admissible additions.
 */
import Database from 'better-sqlite3';

import { storeCampaignRuleDecision } from '@/services/campaignPersistence/CampaignRuleMigrationStore';
import { ensureRuleReceipts } from '@/services/campaignPersistence/CampaignRuleReceipts';

import type { ISqliteSchemaEntry } from '../sqlite';

import { canonicalJson } from '../sqlite/sqliteCanonical';
import { CampaignConversionIssueCode as Code } from './campaignConversionTypes';

function schemaOf(db: Database.Database): ISqliteSchemaEntry[] {
  return db
    .prepare(
      'SELECT type, name, tbl_name AS tableName, sql FROM main.sqlite_schema ORDER BY type, name',
    )
    .all() as ISqliteSchemaEntry[];
}

/**
 * The objects `ensureRuleReceipts` and `storeCampaignRuleDecision` create,
 * derived per call on a private handle; nothing is cached between calls.
 */
export function conversionSchema(): ISqliteSchemaEntry[] {
  const scratch = new Database(':memory:');
  try {
    // Parent of the decision table's declared reference; never reported.
    scratch.exec(
      "CREATE TABLE campaigns(id TEXT PRIMARY KEY); INSERT INTO campaigns VALUES('schema')",
    );
    const parent = new Set(schemaOf(scratch).map((entry) => entry.name));
    ensureRuleReceipts(scratch);
    const receipts = schemaOf(scratch).filter(
      (entry) => !parent.has(entry.name),
    );
    scratch.transaction(() =>
      storeCampaignRuleDecision(scratch, {
        campaignId: 'schema',
        instanceId: 'schema',
        sourceSha256: '0'.repeat(64),
        fromSchema: 0,
        comparison: 'unknown',
        evidenceHash: null,
        resolved: 0,
      }),
    )();
    const known = new Set([...parent, ...receipts.map((entry) => entry.name)]);
    const decisions = schemaOf(scratch).filter(
      (entry) => !known.has(entry.name),
    );
    if (!receipts.length || !decisions.length)
      throw new Error('Conversion schema owners created nothing');
    return [...receipts, ...decisions];
  } finally {
    scratch.close();
  }
}

const id = (entry: ISqliteSchemaEntry) => `${entry.type}\u0000${entry.name}`;

/**
 * Every existing object must survive byte for byte. Added objects must be
 * exactly the owners' objects, and only those the conversion needed.
 */
export function compareConversionSchema(
  before: readonly ISqliteSchemaEntry[],
  after: readonly ISqliteSchemaEntry[],
  admissible: readonly ISqliteSchemaEntry[],
  report: (code: Code, table: string) => void,
): string[] {
  const next = new Map(after.map((entry) => [id(entry), entry]));
  for (const entry of before) {
    const found = next.get(id(entry));
    if (!found) report(Code.SchemaRemoved, entry.name);
    else if (canonicalJson(found) !== canonicalJson(entry))
      report(Code.SchemaChanged, entry.name);
  }
  const prior = new Set(before.map(id));
  const allowed = new Map(admissible.map((entry) => [id(entry), entry]));
  const added: string[] = [];
  for (const entry of after) {
    if (prior.has(id(entry))) continue;
    const owner = allowed.get(id(entry));
    if (!owner || canonicalJson(owner) !== canonicalJson(entry))
      report(Code.SchemaUnexpected, entry.name);
    else if (entry.type === 'table') added.push(entry.name);
  }
  return added.sort();
}

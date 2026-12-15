/**
 * Keep the original table name so retries survive an upgrade. A command
 * receipt is private to the authenticated source identity in its fingerprint.
 * @spec openspec/specs/campaign-authority/spec.md
 */
import type Database from 'better-sqlite3';

import {
  type RuleReceipt,
  ruleReceiptSchema,
} from '@/types/campaign/SoloCampaign';

/** Older campaign databases need not contain the lazily created table. */
export function storedRuleCommandIds(
  db: Database.Database,
  campaignId: string,
): string[] {
  if (
    !db
      .prepare(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='solo_rule_receipts'",
      )
      .get()
  )
    return [];
  return db
    .prepare('SELECT command_id FROM solo_rule_receipts WHERE campaign_id=?')
    .pluck()
    .all(campaignId) as string[];
}

export function ensureRuleReceipts(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS solo_rule_receipts (
      campaign_id TEXT NOT NULL, command_id TEXT NOT NULL,
      fingerprint TEXT NOT NULL, receipt TEXT NOT NULL,
      PRIMARY KEY (campaign_id,command_id)
    );
  `);
}

export function readRuleReceipt(
  db: Database.Database,
  campaignId: string,
  commandId: string,
  fingerprint: string,
): RuleReceipt | undefined {
  const row = db
    .prepare(
      'SELECT fingerprint,receipt FROM solo_rule_receipts WHERE campaign_id=? AND command_id=?',
    )
    .get(campaignId, commandId) as
    | { fingerprint: string; receipt: string }
    | undefined;
  if (!row) return undefined;
  if (row.fingerprint !== fingerprint)
    throw new Error('SetHouseRules command ID reused with different inputs');
  const receipt = ruleReceiptSchema.parse(JSON.parse(row.receipt));
  if (receipt.campaignId !== campaignId || receipt.commandId !== commandId)
    throw new Error('Invalid stored rules receipt');
  return receipt;
}

export function saveRuleReceipt(
  db: Database.Database,
  fingerprint: string,
  receipt: RuleReceipt,
): void {
  db.prepare(
    'INSERT INTO solo_rule_receipts (campaign_id,command_id,fingerprint,receipt) VALUES (?,?,?,?)',
  ).run(
    receipt.campaignId,
    receipt.commandId,
    fingerprint,
    JSON.stringify(receipt),
  );
}

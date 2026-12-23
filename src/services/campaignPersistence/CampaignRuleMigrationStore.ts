/**
 * Staging writes a decision once. The runtime can show it, or complete a
 * pending choice with SetHouseRules. It cannot reclassify old battles.
 * @spec openspec/specs/campaign-authority/spec.md
 */
import type Database from 'better-sqlite3';

import { z } from 'zod';

import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

const decisionSchema = z.strictObject({
  campaignId: z.string().min(1),
  instanceId: z.string().min(1),
  sourceSha256: z.string().regex(/^[a-f0-9]{64}$/),
  fromSchema: z.int().nonnegative(),
  comparison: z.enum(['equivalent', 'different', 'unknown']),
  evidenceHash: z.string().min(1).nullable(),
  resolved: z.union([z.literal(0), z.literal(1)]),
});
export type CampaignRuleDecision = z.infer<typeof decisionSchema>;

export function readCampaignRuleDecision(
  db: Database.Database,
  record: SerializedCampaign,
): CampaignRuleDecision | undefined {
  if (
    !db
      .prepare(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='campaign_battle_rule_migrations'",
      )
      .get()
  )
    return;
  const row = db
    .prepare('SELECT * FROM campaign_battle_rule_migrations WHERE campaignId=?')
    .get(record.campaignId);
  if (!row) return;
  const decision = decisionSchema.parse(row);
  if (
    decision.instanceId !== record.instanceId ||
    decision.campaignId !== record.campaignId ||
    (decision.comparison === 'equivalent' &&
      (!decision.resolved || !decision.evidenceHash))
  )
    throw new Error('Inconsistent campaign rule migration');
  return decision;
}

/** Private proof, independent of the browser envelope or any editable draft. */
export function storeCampaignRuleDecision(
  db: Database.Database,
  input: CampaignRuleDecision,
): void {
  if (!db.inTransaction) throw new Error('Expected the conversion transaction');
  const decision = decisionSchema.parse(input);
  db.exec(`CREATE TABLE IF NOT EXISTS campaign_battle_rule_migrations(
    campaignId TEXT PRIMARY KEY REFERENCES campaigns(id) ON DELETE CASCADE,
    instanceId TEXT NOT NULL, sourceSha256 TEXT NOT NULL,
    fromSchema INTEGER NOT NULL, comparison TEXT NOT NULL,
    evidenceHash TEXT, resolved INTEGER NOT NULL CHECK(resolved IN(0,1))
 )`);
  db.prepare(`INSERT INTO campaign_battle_rule_migrations
 (campaignId,instanceId,sourceSha256,fromSchema,comparison,evidenceHash,resolved)
 VALUES(@campaignId,@instanceId,@sourceSha256,@fromSchema,@comparison,@evidenceHash,@resolved)`).run(
    decision,
  );
}

export function campaignRuleNotice(
  db: Database.Database,
  record: SerializedCampaign,
): CampaignRuleDecision['comparison'] | undefined {
  const decision = readCampaignRuleDecision(db, record);
  if (!decision) return;
  const selection = record.body.houseRules;
  if (decision.resolved !== Number(selection !== undefined))
    throw new Error('Campaign rules disagree with their migration decision');
  if (!selection) return decision.comparison;
  if (decision.comparison === 'equivalent' && selection.revision === 1)
    return 'equivalent' as const;
  return undefined;
}

export function completeCampaignRuleDecision(
  db: Database.Database,
  record: SerializedCampaign,
): void {
  if (!db.inTransaction) throw new Error('Rules need the source transaction');
  const decision = readCampaignRuleDecision(db, record);
  if (decision && !decision.resolved) {
    if (record.body.houseRules !== undefined)
      throw new Error('Uncommitted migration decision');
    const update = db
      .prepare(
        'UPDATE campaign_battle_rule_migrations SET resolved=1 WHERE campaignId=? AND resolved=0 AND instanceId=?',
      )
      .run(record.campaignId, record.instanceId);
    if (update.changes !== 1)
      throw new Error('The campaign rule decision changed');
  }
}

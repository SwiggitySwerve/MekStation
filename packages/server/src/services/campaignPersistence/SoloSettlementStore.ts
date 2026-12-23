/**
 * One receipt per immutable local battle. The save stays available even
 * when the encounter is later removed. No receipt is authoritative by itself.
 * @spec openspec/specs/campaign-combat-loop/spec.md
 */
import type Database from 'better-sqlite3';

import {
  settlementReceiptSchema,
  type SoloSettlementReceipt,
} from '@/types/campaign/SoloSettlement';

export function installSoloReceipts(db: Database.Database): void {
  if (!db.inTransaction)
    throw new Error('Settlement requires a source transaction');
  db.exec(`CREATE TABLE IF NOT EXISTS solo_battle_receipts (
   match_id TEXT PRIMARY KEY REFERENCES solo_battles(match_id),
   campaign_id TEXT NOT NULL,
   owner_id TEXT NOT NULL,
   battle_digest TEXT NOT NULL,
   receipt TEXT NOT NULL
 )`);
}

function decodeReceipt(
  raw: unknown,
  campaignId: string,
  matchId: string,
  applied: boolean,
): SoloSettlementReceipt | undefined {
  if ((raw !== null) !== applied)
    throw new Error('Battle receipt and campaign history disagree');
  if (raw === null) return;
  if (typeof raw !== 'string') throw new Error('Invalid battle receipt');
  const receipt = settlementReceiptSchema.parse(JSON.parse(raw));
  if (receipt.campaignId !== campaignId || receipt.matchId !== matchId)
    throw new Error('Stored battle and application receipt disagree');
  return receipt;
}

export function readSoloSettlement(
  db: Database.Database,
  ownerId: string,
  campaignId: string,
  matchId: string,
  digest: string,
  applied: boolean,
): SoloSettlementReceipt | undefined {
  const row = db
    .prepare(
      'SELECT receipt,battle_digest FROM solo_battle_receipts WHERE match_id=? AND owner_id=? AND campaign_id=?',
    )
    .get(matchId, ownerId, campaignId) as
    | { receipt: string; battle_digest: string }
    | undefined;
  if (row && row.battle_digest !== digest)
    throw new Error('Stored battle and application receipt disagree');
  return decodeReceipt(row?.receipt ?? null, campaignId, matchId, applied);
}

export function saveSoloSettlement(
  db: Database.Database,
  ownerId: string,
  digest: string,
  receipt: SoloSettlementReceipt,
): void {
  if (!db.inTransaction)
    throw new Error('Cannot commit a receipt outside settlement');
  db.prepare(
    'INSERT INTO solo_battle_receipts(match_id,campaign_id,owner_id,battle_digest,receipt) VALUES(?,?,?,?,?)',
  ).run(
    receipt.matchId,
    receipt.campaignId,
    ownerId,
    digest,
    JSON.stringify(settlementReceiptSchema.parse(receipt)),
  );
}

export function settledSoloOperations(
  db: Database.Database,
  campaignId: string,
  ownerId: string,
  applied: ReadonlySet<string>,
): SoloSettlementReceipt[] {
  const installed = db
    .prepare(
      "SELECT 1 FROM sqlite_master WHERE type='table' AND name='solo_battle_receipts'",
    )
    .get();
  if (!installed) return [];
  // Check both sides of the local record without loading any battle log.
  // An older, converted mission need not have a battle in this database.
  const rows = db
    .prepare(`SELECT b.match_id, r.receipt FROM solo_battles b
   LEFT JOIN solo_battle_receipts r ON r.match_id=b.match_id
      AND r.campaign_id=b.campaign_id AND r.owner_id=b.owner_id
   WHERE b.campaign_id=? AND b.owner_id=? ORDER BY r.rowid`)
    .all(campaignId, ownerId) as { match_id: string; receipt: string | null }[];
  const receipts: SoloSettlementReceipt[] = [];
  for (const row of rows) {
    const receipt = decodeReceipt(
      row.receipt,
      campaignId,
      row.match_id,
      applied.has(row.match_id),
    );
    if (receipt) receipts.push(receipt);
  }
  return receipts;
}

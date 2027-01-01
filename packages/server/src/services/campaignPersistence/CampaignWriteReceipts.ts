/** Proof of one ordinary PUT, independent of the campaign and its replay. */
import type Database from 'better-sqlite3';

import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { isCampaignSourceHere } from '@/lib/campaign/authority/localCampaignSource';
import { tableExists } from '@/services/persistence/sqliteSchema';

export interface ICampaignWrite {
  readonly id: string;
  readonly digest: string;
}

interface IReceipt {
  readonly campaignId: string;
  readonly instanceId: string;
  readonly rootForceId: string;
  readonly digest: string;
  readonly version: number;
}

/** A changed submission must never inherit another one's successful answer. */
export class CampaignWriteIdInUse extends Error {
  constructor() {
    super('The save id was already used for another campaign change.');
  }
}

function receiptReader(db: Database.Database) {
  return db.prepare<[string], IReceipt>(
    `SELECT campaign_id AS campaignId, instance_id AS instanceId,
            root_force_id AS rootForceId, digest, version
       FROM campaign_write_receipts WHERE write_id = ?`,
  );
}

function isReceiptForSource(
  row: IReceipt,
  current: SerializedCampaign,
): boolean {
  return (
    row.campaignId === current.campaignId &&
    row.instanceId === current.instanceId &&
    row.rootForceId === current.body.rootForceId &&
    row.version <= current.version
  );
}

/** Only the accepted row version, even when the campaign has advanced. */
export function readCampaignWrite(
  db: Database.Database,
  write: ICampaignWrite,
  current: SerializedCampaign,
): number | 'mismatch' | undefined {
  if (!tableExists(db, 'campaign_write_receipts')) return;
  const row = receiptReader(db).get(write.id);
  if (!row) return;
  return isCampaignSourceHere(db, current) &&
    isReceiptForSource(row, current) &&
    row.digest === write.digest
    ? row.version
    : 'mismatch';
}

/** No submission hashes to this, so a spent id is refused as already used. */
const SPENT = '';

function createReceipts(db: Database.Database): void {
  db.exec(`CREATE TABLE IF NOT EXISTS campaign_write_receipts (
    write_id TEXT PRIMARY KEY NOT NULL,
    campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
    instance_id TEXT NOT NULL,
    root_force_id TEXT NOT NULL,
    digest TEXT NOT NULL,
    version INTEGER NOT NULL CHECK (version > 0)
  );
  CREATE INDEX IF NOT EXISTS campaign_write_receipts_by_campaign ON campaign_write_receipts(campaign_id)`);
}

function receiptWriter(db: Database.Database, record: SerializedCampaign) {
  const insert = db.prepare(
    `INSERT INTO campaign_write_receipts
       (write_id, campaign_id, instance_id, root_force_id, digest, version)
       VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(write_id) DO NOTHING`,
  );
  return (id: string, digest: string) =>
    insert.run(
      id,
      record.campaignId,
      record.instanceId,
      record.body.rootForceId,
      digest,
      record.version,
    ).changes;
}

/**
 * Whether one of these saves of `current` is stored. If none is, their ids are
 * spent in the same transaction: a copy that arrives later finds its id used,
 * at the latest when it commits. `undefined` when this server cannot say.
 */
export function spendCampaignWrites(
  db: Database.Database,
  ids: readonly string[],
  current: SerializedCampaign,
): 'stored' | 'spent' | undefined {
  if (!db.inTransaction)
    throw new Error('Spending a save id requires a transaction.');
  if (!isCampaignSourceHere(db, current)) return;
  createReceipts(db);
  const find = receiptReader(db);
  const unique = new Set(ids);
  let stored = false;
  // Check the whole set before answering or spending even one id.
  for (const id of unique) {
    const row = find.get(id);
    if (!row) continue;
    if (!isReceiptForSource(row, current)) return;
    if (row.digest !== SPENT) stored = true;
  }
  if (stored) return 'stored';
  const insert = receiptWriter(db, current);
  for (const id of unique) insert(id, SPENT);
  return 'spent';
}

/**
 * Run on the row writer's handle. A pinned genesis writes its row after
 * appending the snapshot, so its parent key is checked at commit.
 */
export function saveCampaignWrite(
  db: Database.Database,
  write: ICampaignWrite,
  record: SerializedCampaign,
): void {
  if (!db.inTransaction)
    throw new Error('A save receipt requires the campaign transaction.');
  if (!isCampaignSourceHere(db, record)) return;
  createReceipts(db);
  const insert = receiptWriter(db, record);
  // A second writer can arrive after the earlier lookup but before the lock.
  if (!insert(write.id, write.digest)) throw new CampaignWriteIdInUse();
}

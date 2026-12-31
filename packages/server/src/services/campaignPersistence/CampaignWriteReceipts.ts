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

/** Only the accepted row version, even when the campaign has advanced. */
export function readCampaignWrite(
  db: Database.Database,
  write: ICampaignWrite,
  current: SerializedCampaign,
): number | 'mismatch' | undefined {
  if (!tableExists(db, 'campaign_write_receipts')) return;
  const row = db
    .prepare(
      `SELECT campaign_id AS campaignId, instance_id AS instanceId,
            root_force_id AS rootForceId, digest, version
       FROM campaign_write_receipts WHERE write_id = ?`,
    )
    .get(write.id) as IReceipt | undefined;
  if (!row) return;
  return isCampaignSourceHere(db, current) &&
    row.campaignId === current.campaignId &&
    row.instanceId === current.instanceId &&
    row.rootForceId === current.body.rootForceId &&
    row.digest === write.digest &&
    row.version <= current.version
    ? row.version
    : 'mismatch';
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
  db.exec(`CREATE TABLE IF NOT EXISTS campaign_write_receipts (
    write_id TEXT PRIMARY KEY NOT NULL,
    campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
    instance_id TEXT NOT NULL,
    root_force_id TEXT NOT NULL,
    digest TEXT NOT NULL,
    version INTEGER NOT NULL CHECK (version > 0)
  );
  CREATE INDEX IF NOT EXISTS campaign_write_receipts_by_campaign ON campaign_write_receipts(campaign_id)`);
  const inserted = db
    .prepare(
      `INSERT INTO campaign_write_receipts
       (write_id, campaign_id, instance_id, root_force_id, digest, version)
       VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(write_id) DO NOTHING`,
    )
    .run(
      write.id,
      record.campaignId,
      record.instanceId,
      record.body.rootForceId,
      write.digest,
      record.version,
    );
  // A second writer can arrive after the earlier lookup but before the lock.
  if (!inserted.changes) throw new CampaignWriteIdInUse();
}

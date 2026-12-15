/**
 * Private, development-only solo bindings and receipts. No schema or data
 * is installed by normal startup or the ordinary campaign writer.
 * @spec openspec/specs/campaign-authority/spec.md
 */
import type Database from 'better-sqlite3';

import {
  randomBytes,
  randomUUID,
  createHash,
  timingSafeEqual,
} from 'node:crypto';

import type { ISoloCampaignAccess } from '@/types/campaign/SoloCampaign';

import { ensureRuleReceipts } from './CampaignRuleReceipts';

export {
  readRuleReceipt as readSoloRuleReceipt,
  saveRuleReceipt as saveSoloRuleReceipt,
} from './CampaignRuleReceipts';

export type SoloMode = 'snapshot' | 'journal';
interface IBinding {
  readonly owner_id: string;
  readonly credential_hash: Buffer;
  readonly mode: SoloMode;
  readonly instance_id: string;
}

function digest(credential: string) {
  return createHash('sha256').update(credential).digest();
}

export function newSoloCredential(): string {
  return randomBytes(32).toString('hex');
}

export function isSoloCredential(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
}

export function bindNewSoloOwner(
  db: Database.Database,
  campaignId: string,
  instanceId: string,
  mode: SoloMode,
  credential = newSoloCredential(),
): ISoloCampaignAccess {
  if (!isSoloCredential(credential))
    throw new Error('Verified solo owner required');
  if (!db.inTransaction)
    throw new Error('Solo creation requires the source transaction');
  ensureRuleReceipts(db);
  db.exec(`
    CREATE TABLE IF NOT EXISTS solo_campaign_owners (
      campaign_id TEXT PRIMARY KEY, instance_id TEXT NOT NULL,
      mode TEXT NOT NULL CHECK (mode IN ('snapshot','journal')),
      owner_id TEXT UNIQUE NOT NULL, credential_hash BLOB
    );
    CREATE TRIGGER IF NOT EXISTS revoke_deleted_solo_owner AFTER DELETE ON campaigns
    BEGIN
      UPDATE solo_campaign_owners SET credential_hash=NULL WHERE campaign_id=OLD.id;
    END;
  `);
  db.prepare(
    'INSERT INTO solo_campaign_owners (campaign_id,instance_id,mode,owner_id,credential_hash) VALUES (?,?,?,?,?)',
  ).run(campaignId, instanceId, mode, randomUUID(), digest(credential));
  return { campaignId, credential };
}

export function hasSoloRegistry(db: Database.Database): boolean {
  return !!db
    .prepare(
      "SELECT 1 FROM sqlite_master WHERE type='table' AND name='solo_campaign_owners'",
    )
    .get();
}

/** Revocation does not turn a solo campaign into a legacy one. */
export function hasSoloBinding(
  db: Database.Database,
  campaignId: string,
): boolean {
  return (
    hasSoloRegistry(db) &&
    !!db
      .prepare('SELECT 1 FROM solo_campaign_owners WHERE campaign_id=?')
      .get(campaignId)
  );
}

/** For reconciling stored references only. This does not authenticate a caller. */
export function storedSoloOwnerId(
  db: Database.Database,
  campaignId: string,
): string | undefined {
  if (!hasSoloRegistry(db)) return undefined;
  const row = db
    .prepare('SELECT owner_id FROM solo_campaign_owners WHERE campaign_id=?')
    .get(campaignId) as { owner_id: unknown } | undefined;
  return typeof row?.owner_id === 'string' ? row.owner_id : undefined;
}

export function authenticateSoloOwner(
  db: Database.Database,
  access: ISoloCampaignAccess,
): IBinding {
  const refused = () => new Error('Verified solo owner required');
  if (
    !isSoloCredential(access?.credential) ||
    typeof access.campaignId !== 'string' ||
    !hasSoloRegistry(db)
  )
    throw refused();
  const row = db
    .prepare(
      'SELECT owner_id,credential_hash,mode,instance_id FROM solo_campaign_owners WHERE campaign_id=?',
    )
    .get(access.campaignId) as IBinding | undefined;
  if (
    !row ||
    !Buffer.isBuffer(row.credential_hash) ||
    row.credential_hash.length !== 32 ||
    !timingSafeEqual(row.credential_hash, digest(access.credential))
  )
    throw refused();
  return row;
}

export function hasCampaignSession(
  db: Database.Database,
  campaignId: string,
): boolean {
  return (
    db
      .prepare(`SELECT 1 FROM campaign_session WHERE campaign_id=?
    UNION ALL SELECT 1 FROM campaign_session_participant WHERE campaign_id=?
    UNION ALL SELECT 1 FROM campaign_session_force_claim WHERE campaign_id=? LIMIT 1`)
      .get(campaignId, campaignId, campaignId) !== undefined
  );
}

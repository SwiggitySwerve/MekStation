import type Database from 'better-sqlite3';

import type { CampaignDamage } from '@/types/campaign/CampaignRepair';

import { CAMPAIGN_AUTHORITY_BLOCKED_REASONS } from '@/lib/campaign/authority/campaignAuthorityMode';
import { canLoadCampaignRecord } from '@/lib/campaign/persistence/serializeCampaign';
import { readCampaignMigrationMarker } from '@/services/campaignPersistence/CampaignMigrationMarkerStore';
import { readCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import { newerCampaign } from '@/services/campaignPersistence/campaignVersion';
import { getSQLiteService } from '@/services/persistence/SQLiteService';

import {
  readStoredCampaignAuthority,
  resolveStoredCampaignAuthority,
} from './resolveCampaignAuthorityFromStores';

export interface IFoundDamage {
  readonly damage: CampaignDamage;
  readonly detail: string;
  /** Why the server takes no save, for the program that asked. */
  readonly reason: string;
}

export const NEWER_CAMPAIGN: IFoundDamage = {
  damage: 'newer',
  detail:
    'This campaign was saved by a newer version of MekStation. Update MekStation to go on with it.',
  reason: 'newer-version',
};

/**
 * Why a campaign is not opened for co-op, in words for the player. Trying
 * again does not help; nothing in the campaign was changed.
 */
export class CampaignNotOpenedError extends Error {
  override readonly name = 'CampaignNotOpenedError';
}

/** The shared registry and its API or socket caller can load different copies. */
export function isCampaignNotOpened(
  error: unknown,
): error is CampaignNotOpenedError {
  return error instanceof Error && error.name === 'CampaignNotOpenedError';
}

/** One synchronous decision for the routes and the writers inside SQLite transactions. */
export function checkCampaign(
  campaignId: string,
  db: Database.Database = getSQLiteService().getDatabase(),
) {
  return inspectCampaign(campaignId, db, resolveStoredCampaignAuthority);
}

function inspectCampaign(
  campaignId: string,
  db: Database.Database,
  readAuthority: typeof readStoredCampaignAuthority,
): { readonly damage: IFoundDamage | null; readonly hasLog: boolean } {
  const damaged = (damage: IFoundDamage) => ({ damage, hasLog: false });
  if (newerCampaign(db, campaignId)) return damaged(NEWER_CAMPAIGN);
  const stored = readCampaign(campaignId, db);
  if (
    stored.kind !== 'not_found' &&
    (stored.kind !== 'ok' || !canLoadCampaignRecord(stored.record, campaignId))
  )
    return damaged({
      damage: 'record',
      detail: 'The saved campaign is damaged and cannot be read.',
      reason: 'record-damaged',
    });
  const authority = readAuthority(
    db,
    campaignId,
    readCampaignMigrationMarker(campaignId, db),
  );
  if (authority.kind === 'blocked')
    return damaged({
      damage: 'history',
      detail: authority.detail ?? "This campaign's history cannot be read.",
      reason: authority.reason,
    });
  return { damage: null, hasLog: authority.kind === 'journal' };
}

/**
 * What a repair may act on. A failed read of the log throws: it is no damage,
 * and a repair ends the co-op session, whose last battle may still wait.
 */
export function confirmedCampaignDamage(
  campaignId: string,
  db: Database.Database = getSQLiteService().getDatabase(),
): IFoundDamage | null {
  return inspectCampaign(campaignId, db, readStoredCampaignAuthority).damage;
}

/**
 * End can release a damaged campaign for repair. A failed read must leave a
 * waiting result alone, even though it blocks ordinary writes like a missing log.
 */
export function campaignHealthForSettlement(
  campaignId: string,
): 'intact' | 'damaged' | 'blocked' {
  const damage = confirmedCampaignDamage(campaignId);
  if (!damage) return 'intact';
  if (
    damage.damage === 'record' ||
    damage.reason === CAMPAIGN_AUTHORITY_BLOCKED_REASONS.journalDamaged ||
    damage.reason === CAMPAIGN_AUTHORITY_BLOCKED_REASONS.journalStreamMissing
  )
    return 'damaged';
  return 'blocked';
}

/** Recheck on the writer's handle after the command's asynchronous reads. */
export function canAppendCampaignCommand(
  db: Database.Database,
  campaignId: string,
): boolean {
  return !checkCampaign(campaignId, db).damage;
}

/** Only the market writers accept partial, pre-cutover market records. The
 * read-only offer previews need no journal or mutation authority. */
export function canWriteCampaignMarket(
  db: Database.Database,
  campaignId: string,
): boolean {
  return readCampaignMigrationMarker(campaignId, db).kind === 'not_found'
    ? !newerCampaign(db, campaignId)
    : canAppendCampaignCommand(db, campaignId);
}

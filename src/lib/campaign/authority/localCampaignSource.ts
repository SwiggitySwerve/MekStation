/**
 * Resolve the source host and sharing status before distinguishing a
 * credential-bound solo campaign from an ordinary local campaign.
 * @spec openspec/specs/campaign-authority/spec.md
 */
import type Database from 'better-sqlite3';

import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { getCampaignHostRegistry } from '@/lib/multiplayer/server/CampaignHostRegistry';
import { hasCampaignSession } from '@/services/campaignPersistence/SoloCampaignStore';

import { readHostInstanceId } from './campaignHostInstance';

export function isCampaignSourceHere(
  db: Database.Database,
  record: SerializedCampaign,
): boolean {
  return (
    record.campaignId === record.body.id &&
    record.authority.role === 'source' &&
    record.instanceId === readHostInstanceId(db)
  );
}

export function isSharedCampaign(
  db: Database.Database,
  record: SerializedCampaign,
): boolean {
  return (
    record.body.coopSession !== undefined ||
    hasCampaignSession(db, record.campaignId) ||
    !!getCampaignHostRegistry().liveEntryFor(record.campaignId)
  );
}

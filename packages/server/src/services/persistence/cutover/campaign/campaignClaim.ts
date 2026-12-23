/**
 * Stored facts that decide who may claim a campaign during conversion, and
 * the auto-pin command identity. The converter and its read-only proof both
 * read them here, each through an explicit database handle.
 * @spec openspec/specs/campaign-authority/spec.md
 * @spec openspec/specs/campaign-persistence/spec.md
 */
import type Database from 'better-sqlite3';

import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import {
  campaignStreamRef,
  hasJournalStream,
} from '@/lib/campaign/authority/campaignLaunchHead';
import { hasOrdinarySnapshotOrigin } from '@/lib/campaign/authority/newCampaignRules';
import { readCampaignMigrationMarker } from '@/services/campaignPersistence/CampaignMigrationMarkerStore';
import {
  hasCampaignSession,
  hasSoloBinding,
} from '@/services/campaignPersistence/SoloCampaignStore';
import { findSoloWorkspace } from '@/services/campaignPersistence/SoloWorkspaceStore';

/** Who holds a source campaign, from stored rows alone. */
export type StoredCampaignClaim =
  | { readonly kind: 'solo'; readonly workspaceOwnerId: string | undefined }
  | { readonly kind: 'shared-journal' }
  | { readonly kind: 'ordinary-snapshot' }
  | { readonly kind: 'unclaimed' };

/** The command id of the conversion's one automatic house-rules pin. */
export function autoPinCommandId(sourceSha256: string): string {
  return `auto-pin-v1:${sourceSha256}`;
}

/**
 * Classifies a source campaign. Throws where conversion must refuse: a
 * workspace without a solo binding, or shared evidence with no journal.
 */
export function storedCampaignClaim(
  db: Database.Database,
  record: SerializedCampaign,
): StoredCampaignClaim {
  const { campaignId } = record;
  const workspace = findSoloWorkspace(db, campaignId);
  if (hasSoloBinding(db, campaignId))
    return { kind: 'solo', workspaceOwnerId: workspace?.ownerId };
  if (workspace) throw new Error('Workspace owner missing');
  if (hasJournalStream(db, campaignStreamRef(campaignId)))
    return { kind: 'shared-journal' };
  if (
    readCampaignMigrationMarker(campaignId, db).kind !== 'not_found' ||
    hasCampaignSession(db, campaignId) ||
    record.body.coopSession !== undefined
  )
    throw new Error('Unresolved shared campaign authority');
  if (hasOrdinarySnapshotOrigin(db, record))
    return { kind: 'ordinary-snapshot' };
  return { kind: 'unclaimed' };
}

/** A solo campaign is claimed only by a workspace its owner holds. */
export function soloUnclaimed(
  claim: Extract<StoredCampaignClaim, { kind: 'solo' }>,
  ownerId: string,
): boolean {
  if (claim.workspaceOwnerId === undefined) return true;
  if (claim.workspaceOwnerId !== ownerId)
    throw new Error('Foreign workspace owner');
  return false;
}

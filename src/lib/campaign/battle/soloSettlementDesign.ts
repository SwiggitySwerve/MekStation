/** @spec openspec/specs/campaign-combat-loop/spec.md */
import type Database from 'better-sqlite3';

import type { SerializedCampaignBody } from '@/types/campaign/SerializedCampaign';

import { readAssignedDesign } from '@/services/campaignPersistence/readAssignedDesign';

/** Settlement requires the unit's bound construction even if a library revision survives. */
export function soloSettlementDesignDigest(
  db: Database.Database,
  campaignId: string,
  body: SerializedCampaignBody,
  unitId: string,
): string {
  const unit = body.rosterProjection?.units.find((u) => u.unitId === unitId);
  const assigned = unit && readAssignedDesign(campaignId, unit, db);
  if (assigned?.kind !== 'bound')
    throw new Error('Missing assigned campaign construction');
  return assigned.digest;
}

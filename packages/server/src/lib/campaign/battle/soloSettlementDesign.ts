import type Database from 'better-sqlite3';

import type { SerializedCampaignBody } from '@/types/campaign/SerializedCampaign';
import type { IUnitNewPrice } from '@/types/campaign/UnitCombatState';

import { unitNewPrice } from '@/lib/campaign/maxState/unitNewPrice';
import { readAssignedDesign } from '@/services/campaignPersistence/readAssignedDesign';

function assignedToUnit(
  db: Database.Database,
  campaignId: string,
  body: SerializedCampaignBody,
  unitId: string,
) {
  const unit = body.rosterProjection?.units.find((u) => u.unitId === unitId);
  return unit && readAssignedDesign(campaignId, unit, db);
}

/** Settlement requires the unit's bound construction even if a library revision survives. */
export function soloSettlementDesignDigest(
  db: Database.Database,
  campaignId: string,
  body: SerializedCampaignBody,
  unitId: string,
): string {
  const assigned = assignedToUnit(db, campaignId, body, unitId);
  if (assigned?.kind !== 'bound')
    throw new Error('Missing assigned campaign construction');
  return assigned.digest;
}

/** What the unit's assigned construction costs new, when that is known. */
export function soloSettlementNewPrice(
  db: Database.Database,
  campaignId: string,
  body: SerializedCampaignBody,
  unitId: string,
): IUnitNewPrice | undefined {
  const assigned = assignedToUnit(db, campaignId, body, unitId);
  return assigned?.kind === 'bound' ? unitNewPrice(assigned.design) : undefined;
}

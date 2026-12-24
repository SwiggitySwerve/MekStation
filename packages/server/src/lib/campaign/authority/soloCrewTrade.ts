/** The trade a Solo unit asks for, from its limits or its assigned design. */
import type Database from 'better-sqlite3';

import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';
import type { SerializedCampaignBody } from '@/types/campaign/SerializedCampaign';

import { crewTradeOf } from '@/lib/campaign/personnel/crewTrade';
import { readAssignedDesign } from '@/services/campaignPersistence/readAssignedDesign';

export function soloCrewTrade(
  db: Database.Database,
  campaignId: string,
  body: SerializedCampaignBody,
  unit: IRosterUnitProjection,
): ReturnType<typeof crewTradeOf> {
  const kept = body.unitMaxStates?.[unit.unitId]?.crewRole;
  if (kept) return kept;
  // Saves made before the trade was kept with the limits.
  const assigned = readAssignedDesign(campaignId, unit, db);
  return assigned.kind === 'bound' ? crewTradeOf(assigned.design) : undefined;
}

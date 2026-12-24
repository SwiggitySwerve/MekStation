/** Trades in a Solo campaign: what a unit asks for, and older saves' crews. */
import type Database from 'better-sqlite3';

import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';
import type {
  SerializedCampaignBody,
  SerializedCampaignRosterState,
} from '@/types/campaign/SerializedCampaign';

import {
  crewTradeOf,
  withSeatTrades,
} from '@/lib/campaign/personnel/crewTrade';
import { readAssignedDesign } from '@/services/campaignPersistence/readAssignedDesign';

/** From the unit's limits, or its assigned design. */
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

/**
 * The roster with the crews of an older save brought up to date. The desk and
 * a seat change read it, and a seat change saves it: until then everybody
 * keeps their seat, so the answer stays the same.
 */
export function soloCrewRoster(
  db: Database.Database,
  body: SerializedCampaignBody,
  roster: SerializedCampaignRosterState,
): SerializedCampaignRosterState {
  return {
    ...roster,
    pilots: withSeatTrades(roster.units, roster.pilots, (unit) =>
      soloCrewTrade(db, body.id, body, unit),
    ),
  };
}

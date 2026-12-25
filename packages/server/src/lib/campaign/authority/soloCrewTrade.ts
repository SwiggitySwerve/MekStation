/** Seats in a Solo campaign: what a unit asks for, and older saves' crews. */
import type Database from 'better-sqlite3';

import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';
import type {
  SerializedCampaignBody,
  SerializedCampaignRosterState,
} from '@/types/campaign/SerializedCampaign';
import type { IUnitMaxState } from '@/types/campaign/UnitCombatState';

import {
  crewTradeOf,
  withSeatTrades,
} from '@/lib/campaign/personnel/crewTrade';
import { isVehicleTrade } from '@/lib/campaign/personnel/vehicleCrew';
import {
  designCrewSize,
  designMechCrew,
} from '@/lib/campaign/personnel/vehicleCrewSize';
import { readAssignedDesign } from '@/services/campaignPersistence/readAssignedDesign';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';

/** From the unit's limits, or its assigned design. */
export function soloSeats(
  db: Database.Database,
  campaignId: string,
  body: SerializedCampaignBody,
  unit: IRosterUnitProjection,
): Pick<IUnitMaxState, 'crewRole' | 'crewSize' | 'mechCrew'> {
  const { crewRole, crewSize, mechCrew } =
    body.unitMaxStates?.[unit.unitId] ?? {};
  const seatsKnown = isVehicleTrade(crewRole)
    ? crewSize
    : crewRole !== CampaignPersonnelRole.PILOT || mechCrew !== undefined;
  if (crewRole && seatsKnown) return { crewRole, crewSize, mechCrew };
  // Saves made before these were kept with the limits.
  const assigned = readAssignedDesign(campaignId, unit, db);
  return assigned.kind === 'bound'
    ? {
        crewRole: crewRole ?? crewTradeOf(assigned.design),
        crewSize: designCrewSize(assigned.design),
        mechCrew: designMechCrew(assigned.design),
      }
    : { crewRole };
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
    pilots: withSeatTrades(
      roster.units,
      roster.pilots,
      (unit) => soloSeats(db, body.id, body, unit).crewRole,
    ),
  };
}

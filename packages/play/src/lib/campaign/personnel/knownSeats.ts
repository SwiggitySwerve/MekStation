/**
 * Whom a 'Mech's cockpit or a small craft seats, and the trade a unit asks for.
 * New limits carry both. Limits saved before that are not changed: each load,
 * and each launch on the server, reads them from the design again and keeps
 * them here, in memory only.
 */
import type {
  IUnitMaxState,
  IVesselCrew,
} from '@/types/campaign/UnitCombatState';
import type { MechCrewType } from '@/types/pilot/MechCrewType';

import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';

type Seats = Pick<IUnitMaxState, 'mechCrew' | 'vesselCrew'>;
type Read = Pick<IUnitMaxState, 'crewRole'> & Seats;
type CrewLimits = Read | undefined;

const known = new Map<string, Read>();
const listeners = new Set<() => void>();

/** By content, because a refresh reads the same limits as new objects. */
const remembered = (limits: CrewLimits): Read | undefined =>
  known.get(JSON.stringify(limits));

/** Limits of this trade, or older ones that do not name a trade either. */
const mayBe = (limits: CrewLimits, trade: CampaignPersonnelRole): boolean =>
  limits !== undefined && (limits.crewRole ?? trade) === trade;

/** The trade the unit asks for; undefined while nobody has read it. */
export const crewRoleOf = (
  limits: CrewLimits,
): CampaignPersonnelRole | undefined =>
  limits?.crewRole ?? remembered(limits)?.crewRole;

/** Null for one pilot; undefined for other units and while nobody has read it. */
export function mechCrewOf(
  limits: CrewLimits,
): MechCrewType | null | undefined {
  if (limits?.mechCrew !== undefined) return limits.mechCrew;
  return mayBe(limits, CampaignPersonnelRole.PILOT)
    ? remembered(limits)?.mechCrew
    : undefined;
}

/** Null for a larger vessel; undefined as above. */
export function vesselCrewOf(
  limits: CrewLimits,
): IVesselCrew | null | undefined {
  if (limits?.vesselCrew !== undefined) return limits.vesselCrew;
  return mayBe(limits, CampaignPersonnelRole.VESSEL_PILOT)
    ? remembered(limits)?.vesselCrew
    : undefined;
}

/** Whether the unit is a small craft or larger vessel. */
export const isVessel = (limits: CrewLimits): boolean =>
  limits?.crewRole === CampaignPersonnelRole.VESSEL_PILOT ||
  vesselCrewOf(limits) !== undefined;

/** Whether these can be limits whose seats still have to be read. */
export const lacksSeats = (limits: CrewLimits): boolean =>
  (mayBe(limits, CampaignPersonnelRole.PILOT) ||
    mayBe(limits, CampaignPersonnelRole.VESSEL_PILOT)) &&
  mechCrewOf(limits) === undefined &&
  vesselCrewOf(limits) === undefined;

export function rememberSeats(limits: IUnitMaxState, seats: Read): void {
  const read =
    seats.mechCrew !== undefined ||
    seats.vesselCrew !== undefined ||
    (seats.crewRole !== undefined && crewRoleOf(limits) === undefined);
  if (!read || !lacksSeats(limits)) return;
  known.set(JSON.stringify(limits), seats);
  listeners.forEach((listener) => listener());
}

/**
 * What a load writes over `saved`: `next`, whose seats are only remembered
 * unless the save had them.
 */
export function withSeatsAsSaved(
  saved: IUnitMaxState,
  next: IUnitMaxState,
): IUnitMaxState {
  const { mechCrew, vesselCrew, ...rest } = next;
  const limits: IUnitMaxState = {
    ...rest,
    ...(saved.mechCrew !== undefined && mechCrew !== undefined && { mechCrew }),
    ...(saved.vesselCrew !== undefined &&
      vesselCrew !== undefined && { vesselCrew }),
  };
  rememberSeats(limits, { mechCrew, vesselCrew });
  return limits;
}

/** For screens, which can be open before a load has read the designs. */
export function subscribeSeats(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const seatsKnown = (): number => known.size;

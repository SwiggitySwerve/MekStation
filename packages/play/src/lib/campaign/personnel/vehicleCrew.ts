/**
 * A vehicle's crew. One person drives and commands (`pilotId`); the others
 * (`crewIds`) gun and tend it. Only vehicles have these further seats, and a
 * seat nobody named is filled by unnamed crew, who change nothing, as MekHQ's
 * temporary crew does (`Unit.java:6650-6705` at e7adc2c).
 */
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IUnitMaxState } from '@/types/campaign/UnitCombatState';
import type { ICrewFatigue } from '@/types/gameplay/CrewFatigue';
import type { IPilot } from '@/types/pilot';

import {
  hasLeftoverWounds,
  isRosterPilotDeparted,
  isRosterPilotDeployable,
} from '@/lib/campaign/personnel/statusRules';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { mapToVehicleState } from '@/services/units/unitLoaderService/vehicleMapping';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignPersonnelRole as Role } from '@/types/campaign/enums/CampaignPersonnelRole';
import { plural } from '@/utils/formatting/plural';
import { logger } from '@/utils/logger';

import { crewTradeOf } from './crewTrade';
import { crewOf, withoutGoneCrew, type ISeatRoster } from './pilotSeats';

const VEHICLE_TRADES: ReadonlySet<Role> = new Set([
  Role.VEHICLE_DRIVER,
  Role.VEHICLE_CREW_NAVAL,
  Role.VEHICLE_CREW_VTOL,
]);

/** Whether the unit is a vehicle, the one kind with further seats. */
export const isVehicleTrade = (trade: Role | undefined): boolean =>
  trade !== undefined && VEHICLE_TRADES.has(trade);

type SeatLimits = Pick<IUnitMaxState, 'crewRole' | 'crewSize'> | undefined;

/** How many named people the unit takes: a vehicle's full crew, else one. */
export function crewSeats(limits: SeatLimits): number {
  return isVehicleTrade(limits?.crewRole)
    ? Math.max(1, limits?.crewSize ?? 1)
    : 1;
}

/** "2 of 4 Seats Taken", or undefined for a unit of one seat. */
export function seatCount(
  unit: Parameters<typeof crewOf>[0],
  limits: SeatLimits,
): string | undefined {
  const seats = crewSeats(limits);
  return seats > 1
    ? `${crewOf(unit).length} of ${plural(seats, 'Seat')} Taken`
    : undefined;
}

/** Loads the equipment catalog that a vehicle design's crew is counted from. */
export async function loadCrewCatalog(design: unknown): Promise<void> {
  if (isVehicleTrade(crewTradeOf(design))) await loadCrewEquipment();
}

/** The same for the designs of a whole campaign. */
export async function loadCrewEquipment(): Promise<void> {
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
}

/**
 * The full crew of a vehicle design (MegaMek `Compute.getFullCrewSize`);
 * undefined for other units, and while the catalog cannot say.
 */
export function designCrewSize(design: unknown): number | undefined {
  if (!isVehicleTrade(crewTradeOf(design))) return undefined;
  try {
    return mapToVehicleState(design).crewSize ?? undefined;
  } catch (error) {
    logger.warn('Could not count the crew of a vehicle design', { error });
    return undefined;
  }
}

type CrewStatus = Pick<
  ICampaignRosterEntry,
  'pilotId' | 'status' | 'departureReason'
>;

/** The dead, the missing and the departed crew nothing. */
export function hasLeftCrew(entry: Omit<CrewStatus, 'pilotId'>): boolean {
  return (
    entry.status === CampaignPilotStatus.KIA ||
    entry.status === CampaignPilotStatus.MIA ||
    isRosterPilotDeparted(entry)
  );
}

type CrewCondition = CrewStatus &
  Pick<ICampaignRosterEntry, 'wounds' | 'recoveryTime' | 'injuries'>;

type CrewedUnit = Parameters<typeof crewOf>[0];

/** A wound keeps a person out of the battle, as in `Unit.java:8115-8123`. */
const woundsOf = (entry: CrewCondition): number =>
  hasLeftoverWounds(entry) ? 0 : entry.wounds;

/** The people besides the driver who go into battle: fit and unwounded. */
export function fightingCrew<E extends CrewCondition>(
  unit: Pick<CrewedUnit, 'crewIds'> | undefined,
  entries: readonly E[],
): E[] {
  return (unit?.crewIds ?? []).flatMap(
    (id) =>
      entries.find(
        (entry) =>
          entry.pilotId === id &&
          isRosterPilotDeployable(entry) &&
          woundsOf(entry) === 0,
      ) ?? [],
  );
}

/**
 * The seat a person takes in the unit. A vehicle with a serving driver takes
 * further people as crew until it is full; any other unit seats them as the
 * driver, in place of whoever was.
 */
export function seatFor(
  unit: CrewedUnit,
  driver: Omit<CrewStatus, 'pilotId'> | undefined,
  limits: SeatLimits,
): 'drive' | 'join' | 'full' {
  const seats = crewSeats(limits);
  if (seats === 1 || !unit.pilotId || !driver || hasLeftCrew(driver))
    return 'drive';
  return crewOf(unit).length < seats ? 'join' : 'full';
}

/** The roster after people died or left: a vehicle's next person moves up. */
export function settleCrews<
  U extends Parameters<typeof crewOf>[0] & { readonly unitId: string },
  P extends CrewStatus & {
    readonly assignedUnitId?: string;
    readonly unitRef?: string;
  },
>(roster: ISeatRoster<U, P>): ISeatRoster<U, P> {
  return withoutGoneCrew(roster, hasLeftCrew);
}

interface ICrewSkills {
  readonly gunnery: number;
  readonly piloting: number;
}

/**
 * `Unit.java:6405-6760`: in a vehicle everybody counts for both skills. The
 * average of those without wounds, rounded and held between 0 and 8;
 * undefined when everybody is wounded.
 */
export function compositeCrewSkills(
  crew: readonly { readonly skills: ICrewSkills; readonly wounds: number }[],
): ICrewSkills | undefined {
  const fit = crew.filter(({ wounds }) => wounds === 0);
  if (fit.length === 0) return undefined;
  const average = (skill: keyof ICrewSkills) => {
    const total = fit.reduce((sum, { skills }) => sum + skills[skill], 0);
    return Math.min(8, Math.max(0, Math.round(total / fit.length)));
  };
  return { gunnery: average('gunnery'), piloting: average('piloting') };
}

/**
 * What a vehicle with named crew fights with, from those of them who are fit;
 * undefined for a unit with nobody besides its driver, who fights as before.
 */
export function vehicleCrewSkills<E extends CrewCondition>(
  unit: CrewedUnit | undefined,
  entries: readonly E[],
  skillsOf: (entry: E) => ICrewSkills | undefined,
): ICrewSkills | undefined {
  const others = fightingCrew(unit, entries);
  if (others.length === 0) return undefined;
  const driver = entries.find((entry) => entry.pilotId === unit?.pilotId);
  return compositeCrewSkills(
    [...(driver ? [driver] : []), ...others].flatMap((entry) => {
      const skills = skillsOf(entry);
      return skills ? [{ skills, wounds: woundsOf(entry) }] : [];
    }),
  );
}

/**
 * The pilot records a battle is built from, in which each driver of a crewed
 * vehicle carries the crew's gunnery and piloting. The records themselves are
 * not changed.
 */
export function withCrewSkills(
  pilots: readonly IPilot[],
  units: readonly CrewedUnit[],
  entries: readonly ICampaignRosterEntry[],
  pilotOf: (pilotId: string) => IPilot | null | undefined = (pilotId) =>
    pilots.find(({ id }) => id === pilotId),
): IPilot[] {
  return pilots.map((pilot) => {
    const skills = vehicleCrewSkills(
      units.find((unit) => unit.pilotId === pilot.id),
      entries,
      (entry) => pilotOf(entry.pilotId)?.skills ?? entry.statblockData,
    );
    return skills
      ? { ...pilot, skills: { ...pilot.skills, ...skills } }
      : pilot;
  });
}

/** The most tired person aboard limits the unit (`Unit.java:5948-5964`). */
export function mostTired(
  crew: readonly (ICrewFatigue | undefined)[],
): ICrewFatigue | undefined {
  return crew.reduce((worst, next) =>
    next && (!worst || next.points > worst.points) ? next : worst,
  );
}

/**
 * The hits of one person, other than the driver, of a destroyed vehicle; 6 is
 * death. 7 or more on 2d6 is a wound (`ResolveScenarioTracker.java:995-1002`)
 * of 1 hit, or of 1 to 5 under Advanced Medical (`:1046-1054`, default
 * options `CampaignOption.java:422-425`).
 */
export function rollWreckHits(
  random: () => number,
  advancedMedical: boolean,
): number {
  const d6 = () => Math.floor(random() * 6) + 1;
  if (d6() + d6() < 7) return 6;
  return advancedMedical ? 1 + Math.floor(random() * 5) : 1;
}

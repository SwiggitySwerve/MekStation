/**
 * The crew of a unit with several seats. One person drives and commands
 * (`pilotId`); the others are in `crewIds`.
 *
 * In a vehicle they gun and tend it, and everybody counts for both skills. In
 * a 'Mech with several seats (`mechCrew`) each place in the list is one seat
 * after the pilot's, in the order of `getMechCrewRoles`, and only who holds
 * the seat counts. Every other unit has one seat.
 *
 * A seat nobody is named for changes nothing. In a vehicle unnamed crew fill
 * it, as MekHQ's temporary crew does (`Unit.java:6650-6705` at e7adc2c). In a
 * 'Mech it acts with the pilot's skills. MekHQ leaves it empty there, at +2 to
 * hit without a gunner (`Unit.java:6008-6040`); here that would make every
 * Tripod and QuadVee of an existing campaign worse. A decision, not a fault
 * (docs/OWNER-DECISIONS.md).
 */
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IUnitMaxState } from '@/types/campaign/UnitCombatState';
import type { IUnitCombatDelta } from '@/types/combat/CombatOutcome';
import type { ICrewFatigue } from '@/types/gameplay/CrewFatigue';
import type { IPilot } from '@/types/pilot';
import type { MechCrewType } from '@/types/pilot/MechCrewType';

import { MAX_WOUNDS } from '@/constants/PilotConstants';
import {
  hasLeftoverWounds,
  isRosterPilotDeparted,
  isRosterPilotDeployable,
} from '@/lib/campaign/personnel/statusRules';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignPersonnelRole as Role } from '@/types/campaign/enums/CampaignPersonnelRole';
import { PilotFinalStatus } from '@/types/combat/CombatOutcome';
import { getMechCrewRoles, MECH_CREW_ROLES } from '@/types/pilot/MechCrewType';
import { plural } from '@/utils/formatting/plural';

import { roll2d6 } from '../utils/campaignDice';
import { lacksMechCrew, mechCrewOf } from './knownMechCrews';
import {
  crewOf,
  unseatPilot,
  withoutGoneCrew,
  type ISeatRoster,
} from './pilotSeats';

const VEHICLE_TRADES: ReadonlySet<Role> = new Set([
  Role.VEHICLE_DRIVER,
  Role.VEHICLE_CREW_NAVAL,
  Role.VEHICLE_CREW_VTOL,
]);

/** Whether the unit is a vehicle. */
export const isVehicleTrade = (trade: Role | undefined): boolean =>
  trade !== undefined && VEHICLE_TRADES.has(trade);

type SeatLimits =
  | Pick<IUnitMaxState, 'crewRole' | 'crewSize' | 'mechCrew'>
  | undefined;

/**
 * How many named people the unit takes: a vehicle's full crew, a 'Mech's
 * seats, else one.
 */
export function crewSeats(limits: SeatLimits): number {
  const mechCrew = mechCrewOf(limits);
  if (mechCrew) return getMechCrewRoles(mechCrew).length;
  return isVehicleTrade(limits?.crewRole)
    ? Math.max(1, limits?.crewSize ?? 1)
    : 1;
}

/**
 * What the person at this place of the crew does, the pilot's being 0. Only a
 * 'Mech's seats have names of their own.
 */
export function seatName(limits: SeatLimits, place: number): string {
  const mechCrew = mechCrewOf(limits);
  if (mechCrew) return getMechCrewRoles(mechCrew)[place] ?? 'Crew';
  if (place > 0) return 'Crew';
  return limits?.crewRole === Role.VEHICLE_CREW_VTOL ||
    limits?.crewRole === Role.PILOT
    ? 'Pilot'
    : 'Driver';
}

/** What the screens say of a 'Mech's seat nobody is named for. */
export const EMPTY_SEAT = "Empty: uses the pilot's skills";

/**
 * The swap a screen offers the person at `place`, and the crew after it: a
 * 'Mech's with the seat before theirs, a vehicle's with the driver, because
 * its other seats are all alike. None for whoever drives.
 */
export function seatSwap(
  unit: Parameters<typeof crewOf>[0],
  limits: SeatLimits,
  place: number,
): { readonly seat: string; readonly crew: string[] } | undefined {
  if (place === 0) return undefined;
  const other = mechCrewOf(limits) ? place - 1 : 0;
  const crew = crewOf(unit);
  const [mover, moved] = [crew[place], crew[other]];
  if (mover === undefined || moved === undefined) return undefined;
  crew[other] = mover;
  crew[place] = moved;
  return { seat: seatName(limits, other), crew };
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

/**
 * The people besides the driver who go into battle: fit and unwounded. In a
 * 'Mech they fill the seats in this order, so the next one takes the seat of
 * somebody who stays behind.
 */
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
 * The fit crew besides the driver, by id, for the launch's record. Empty for a
 * unit with nobody else aboard; undefined for a unit without such seats.
 */
export function crewAtLaunch(
  unit: Pick<CrewedUnit, 'crewIds'> | undefined,
  limits: SeatLimits,
  entries: readonly CrewCondition[],
): string[] | undefined {
  return unit?.crewIds?.length ||
    mechCrewOf(limits) ||
    isVehicleTrade(limits?.crewRole)
    ? fightingCrew(unit, entries).map(({ pilotId }) => pilotId)
    : undefined;
}

/**
 * The seat a person takes in the unit. One with several seats and a serving
 * driver takes further people as crew until it is full; any other unit seats
 * them as the driver, in place of whoever was.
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

/** The roster after people died or left: the crew's next person moves up. */
export function settleCrews<
  U extends Parameters<typeof crewOf>[0] & { readonly unitId: string },
  P extends CrewStatus & {
    readonly assignedUnitId?: string;
    readonly unitRef?: string;
  },
>(roster: ISeatRoster<U, P>): ISeatRoster<U, P> {
  return withoutGoneCrew(roster, hasLeftCrew);
}

/**
 * The roster after units changed their seats: whoever has none left stays on
 * the roster without a unit. The same roster comes back when nobody does. A
 * 'Mech whose seats are not known keeps its people.
 */
export function withoutSurplusCrew<
  U extends CrewedUnit & { readonly unitId: string },
  P extends { readonly pilotId: string },
>(
  roster: ISeatRoster<U, P>,
  limits: Readonly<Record<string, IUnitMaxState>> | undefined,
): ISeatRoster<U, P> {
  return roster.units
    .flatMap((unit) => {
      const own = limits?.[unit.unitId];
      return own && !lacksMechCrew(own)
        ? crewOf(unit).slice(crewSeats(own))
        : [];
    })
    .reduce(unseatPilot<U, P>, roster);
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

/** What a crew fights with, and in a 'Mech what each seat does. */
interface ILaunchSkills extends ICrewSkills {
  /** One entry for each seat, in the order of `getMechCrewRoles`. */
  readonly crewSkills?: readonly ICrewSkills[];
}

/**
 * `Unit.java:6008-6040`: the gunner's gunnery and the pilot's piloting. In a
 * command console one person does both. A seat nobody is named for, or whose
 * holder stays behind, has the pilot's skills.
 */
function mechCrewSkills(
  mechCrew: MechCrewType,
  pilot: ICrewSkills,
  others: readonly (ICrewSkills | undefined)[],
): ILaunchSkills {
  const roles = getMechCrewRoles(mechCrew);
  const holder = (seat: number): ICrewSkills => others[seat - 1] ?? pilot;
  const gunner = roles.indexOf(MECH_CREW_ROLES.Gunner);
  return {
    gunnery: holder(gunner).gunnery,
    piloting: pilot.piloting,
    crewSkills: roles.map((_role, seat) => {
      const { gunnery, piloting } = holder(seat);
      return { gunnery, piloting };
    }),
  };
}

/**
 * What a unit with named crew fights with, from those of them who are fit;
 * undefined for a unit with nobody besides its driver, who fights as before.
 */
export function launchCrewSkills<E extends CrewCondition>(
  unit: CrewedUnit | undefined,
  limits: SeatLimits,
  entries: readonly E[],
  skillsOf: (entry: E) => ICrewSkills | undefined,
): ILaunchSkills | undefined {
  const others = fightingCrew(unit, entries);
  if (others.length === 0) return undefined;
  const driver = entries.find((entry) => entry.pilotId === unit?.pilotId);
  const mechCrew = mechCrewOf(limits);
  if (mechCrew) {
    const pilot = driver && skillsOf(driver);
    return pilot && mechCrewSkills(mechCrew, pilot, others.map(skillsOf));
  }
  // A 'Mech refitted to one seat has no use for the others.
  if (limits?.crewRole === Role.PILOT || mechCrew === null) return undefined;
  return compositeCrewSkills(
    [...(driver ? [driver] : []), ...others].flatMap((entry) => {
      const skills = skillsOf(entry);
      return skills ? [{ skills, wounds: woundsOf(entry) }] : [];
    }),
  );
}

/**
 * The pilot records a battle is built from, in which the driver of a crewed
 * unit carries the crew's gunnery and piloting. The records themselves are
 * not changed.
 */
export function withCrewSkills(
  pilots: readonly IPilot[],
  units: readonly (CrewedUnit & { readonly unitId: string })[],
  limits: Readonly<Record<string, IUnitMaxState>> | undefined,
  entries: readonly ICampaignRosterEntry[],
  pilotOf: (pilotId: string) => IPilot | null | undefined = (pilotId) =>
    pilots.find(({ id }) => id === pilotId),
): IPilot[] {
  return pilots.map((pilot) => {
    const unit = units.find((one) => one.pilotId === pilot.id);
    const skills = launchCrewSkills(
      unit,
      unit && limits?.[unit.unitId],
      entries,
      (entry) => pilotOf(entry.pilotId)?.skills ?? entry.statblockData,
    );
    if (!skills) return pilot;
    const { gunnery, piloting } = skills;
    return { ...pilot, skills: { ...pilot.skills, gunnery, piloting } };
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
 * How the person in this seat of a 'Mech came out, the pilot's being 0. Every
 * hit wounds everybody aboard (`ResolveScenarioTracker.java:979-989`); one on
 * the cockpit can kill the holder of a single seat.
 */
export function seatState(
  crew: IUnitCombatDelta['pilotState'],
  seat: number,
): IUnitCombatDelta['pilotState'] {
  return crew.crewSeats?.[seat] === 'dead'
    ? {
        ...crew,
        conscious: false,
        wounds: MAX_WOUNDS,
        killed: true,
        finalStatus: PilotFinalStatus.KIA,
      }
    : crew;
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
  if (roll2d6(random) < 7) return 6;
  return advancedMedical ? 1 + Math.floor(random() * 5) : 1;
}

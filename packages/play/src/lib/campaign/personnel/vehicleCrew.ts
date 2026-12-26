/**
 * The crew of a unit with several seats. One person drives and commands
 * (`pilotId`); the others are in `crewIds`.
 *
 * In a vehicle they gun and tend it, and everybody counts for both skills. In
 * a 'Mech with several seats (`mechCrew`) each place in the list is one seat
 * after the pilot's, in the order of `getMechCrewRoles`, and only who holds
 * the seat counts. In a small craft (`vesselCrew`) the trade says who flies and
 * who guns. Every other unit has one seat.
 *
 * A seat nobody is named for changes nothing. In a vehicle unnamed crew fill
 * it, as MekHQ's temporary crew does (`Unit.java:6650-6705` at e7adc2c). In a
 * 'Mech it acts with the pilot's skills. MekHQ leaves it empty there, at +2 to
 * hit without a gunner (`Unit.java:6008-6040`), and starts a small craft that
 * is short of people with crew hits and without a gunner at 8; here that would
 * make every Tripod, QuadVee and small craft of an existing campaign worse. A
 * decision, not a fault (docs/OWNER-DECISIONS.md).
 */
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type {
  IUnitMaxState,
  IVesselCrew,
} from '@/types/campaign/UnitCombatState';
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

import type { SeatTrade } from './crewTrade';
import type { TradeSkillRule } from './tradeTraining';

import { roll2d6 } from '../utils/campaignDice';
import {
  crewRoleOf,
  isVessel,
  lacksSeats,
  mechCrewOf,
  vesselCrewOf,
} from './knownSeats';
import {
  crewOf,
  unseatPilot,
  withoutGoneCrew,
  type ISeatRoster,
} from './pilotSeats';
import { sameSkills, skillsInTrade } from './tradeSkills';
import {
  seatVessel,
  vesselSeatName,
  vesselSeats,
  type CrewTrades,
} from './vesselCrew';

const VEHICLE_TRADES: ReadonlySet<Role> = new Set([
  Role.VEHICLE_DRIVER,
  Role.VEHICLE_CREW_NAVAL,
  Role.VEHICLE_CREW_VTOL,
]);

/** Whether the unit is a vehicle. */
export const isVehicleTrade = (trade: Role | undefined): boolean =>
  trade !== undefined && VEHICLE_TRADES.has(trade);

type SeatLimits =
  | Pick<IUnitMaxState, 'crewRole' | 'crewSize' | 'mechCrew' | 'vesselCrew'>
  | undefined;

/**
 * How many named people the unit takes: a vehicle's full crew, a 'Mech's
 * seats, a small craft's by trade, else one.
 */
export function crewSeats(limits: SeatLimits): number {
  const mechCrew = mechCrewOf(limits);
  if (mechCrew) return getMechCrewRoles(mechCrew).length;
  const vesselCrew = vesselCrewOf(limits);
  if (vesselCrew) return vesselSeats(vesselCrew).length;
  return isVehicleTrade(limits?.crewRole)
    ? Math.max(1, limits?.crewSize ?? 1)
    : 1;
}

/**
 * What the person at this place of `crew` does, the pilot's being 0. Only the
 * seats of a 'Mech or small craft have names of their own.
 */
export function seatName(
  limits: SeatLimits,
  place: number,
  crew: readonly CrewTrades[],
): string {
  const mechCrew = mechCrewOf(limits);
  if (mechCrew) return getMechCrewRoles(mechCrew)[place] ?? 'Crew';
  const vesselCrew = vesselCrewOf(limits);
  if (vesselCrew)
    return vesselSeatName(seatVessel(vesselCrew, crew).seats[place]);
  if (place > 0) return 'Crew';
  return isVehicleTrade(limits?.crewRole) &&
    limits?.crewRole !== Role.VEHICLE_CREW_VTOL
    ? 'Driver'
    : 'Pilot';
}

/** Whether each seat has work of its own, so that the screens name it. */
export const hasNamedSeats = (limits: SeatLimits): boolean =>
  Boolean(mechCrewOf(limits) ?? vesselCrewOf(limits));

/**
 * The seats of a 'Mech or small craft nobody of `crew` holds, for the screens:
 * "Gunner", or "2 Gunner Seats". Nothing for a unit without anybody, which asks
 * for its pilot first.
 */
export function emptySeats(
  limits: SeatLimits,
  crew: readonly CrewTrades[],
): readonly string[] {
  if (crew.length === 0) return [];
  const mechCrew = mechCrewOf(limits);
  if (mechCrew) return getMechCrewRoles(mechCrew).slice(crew.length);
  const vesselCrew = vesselCrewOf(limits);
  if (!vesselCrew) return [];
  const { free } = seatVessel(vesselCrew, crew);
  return Array.from(new Set(free), (trade) =>
    plural(
      free.filter((one) => one === trade).length,
      `${vesselSeatName(trade)} Seat`,
    ),
  );
}

/** What the screens say of such a seat. */
export const emptySeatNote = (limits: SeatLimits): string =>
  vesselCrewOf(limits)
    ? 'Empty: the crew aboard does this work'
    : "Empty: uses the pilot's skills";

/**
 * The trade that a seat of the unit asks for now. In a small craft with somebody
 * at the controls that is any trade with a free seat, or with none free all of
 * them.
 */
export function seatTrade(
  unit: CrewedUnit,
  limits: SeatLimits,
  people: readonly (CrewStatus & CrewTrades)[],
): SeatTrade | undefined {
  const vesselCrew = vesselCrewOf(limits);
  const crew = seatedPeople(unit, people);
  const [lead] = crew;
  if (!vesselCrew || !lead || hasLeftCrew(lead)) return limits?.crewRole;
  const { free } = seatVessel(vesselCrew, crew);
  return Array.from(new Set(free.length > 0 ? free : vesselSeats(vesselCrew)));
}

/** The trade the seat of this person asks for. */
export function heldTrade(
  unit: CrewedUnit,
  limits: SeatLimits,
  people: readonly (CrewStatus & CrewTrades)[],
  pilotId: string,
): Role | undefined {
  const vesselCrew = vesselCrewOf(limits);
  if (!vesselCrew) return limits?.crewRole;
  const crew = seatedPeople(unit, people);
  return seatVessel(vesselCrew, crew).seats[
    crew.findIndex((one) => one.pilotId === pilotId)
  ];
}

const seatedPeople = <P extends { readonly pilotId: string }>(
  unit: CrewedUnit,
  people: readonly P[],
): P[] =>
  crewOf(unit).flatMap(
    (id) => people.find(({ pilotId }) => pilotId === id) ?? [],
  );

/**
 * The swap a screen offers the person at `place`, and the crew after it: a
 * 'Mech's with the seat before theirs, a vehicle's with the driver, because
 * its other seats are all alike. None for whoever drives, and none in a small
 * craft, where the trade decides the seat.
 */
export function seatSwap(
  unit: Parameters<typeof crewOf>[0],
  limits: SeatLimits,
  place: number,
): { readonly seat: string; readonly crew: string[] } | undefined {
  if (place === 0 || vesselCrewOf(limits)) return undefined;
  const other = mechCrewOf(limits) ? place - 1 : 0;
  const crew = crewOf(unit);
  const [mover, moved] = [crew[place], crew[other]];
  if (mover === undefined || moved === undefined) return undefined;
  crew[other] = mover;
  crew[place] = moved;
  return { seat: seatName(limits, other, []), crew };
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
 * unit whose seats are not known keeps its people.
 */
export function withoutSurplusCrew<
  U extends CrewedUnit & { readonly unitId: string },
  P extends CrewTrades & { readonly pilotId: string },
>(
  roster: ISeatRoster<U, P>,
  limits: Readonly<Record<string, IUnitMaxState>> | undefined,
): ISeatRoster<U, P> {
  return roster.units
    .flatMap((unit) => {
      const own = limits?.[unit.unitId];
      if (!own || lacksSeats(own)) return [];
      const vesselCrew = vesselCrewOf(own);
      if (!vesselCrew) return crewOf(unit).slice(crewSeats(own));
      const crew = seatedPeople(unit, roster.pilots);
      const { seats } = seatVessel(vesselCrew, crew);
      return crew.flatMap(({ pilotId }, place) =>
        seats[place] ? [] : [pilotId],
      );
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
 * `Unit.java:6700-6760`: the average piloting of a small craft's pilots and
 * the average gunnery of its gunners. Without a fit one, the pilot's own.
 */
function vesselCrewSkills<E extends CrewCondition & CrewTrades>(
  vesselCrew: IVesselCrew,
  crew: readonly E[],
  skillsOf: SkillsOf<E>,
): ICrewSkills | undefined {
  const own = crew[0] && skillsOf(crew[0]);
  if (!own) return undefined;
  const { seats } = seatVessel(vesselCrew, crew);
  const average = (trade: Role) =>
    averageSkills(
      crew.filter((_one, place) => seats[place] === trade),
      (entry) => skillsOf(entry, trade),
    ) ?? own;
  return {
    gunnery: average(Role.VESSEL_GUNNER).gunnery,
    piloting: average(Role.VESSEL_PILOT).piloting,
  };
}

const averageSkills = <E extends CrewCondition>(
  crew: readonly E[],
  skillsOf: (entry: E) => ICrewSkills | undefined,
): ICrewSkills | undefined =>
  compositeCrewSkills(
    crew.flatMap((entry) => {
      const skills = skillsOf(entry);
      return skills ? [{ skills, wounds: woundsOf(entry) }] : [];
    }),
  );

/** A person's skills in a trade; without one, in the trade of the unit. */
type SkillsOf<E> = (entry: E, trade?: Role) => ICrewSkills | undefined;

/**
 * What a unit's people fight with, each by the skills of the trade their seat
 * asks for, from those of them who are fit. `recordOf` reads a pilot record.
 * Undefined where the driver's record says it all.
 */
export function launchCrewSkills<E extends CrewCondition & CrewTrades>(
  unit: CrewedUnit | undefined,
  limits: SeatLimits,
  entries: readonly E[],
  recordOf: (entry: E) => ICrewSkills | undefined,
  rule: TradeSkillRule,
): ILaunchSkills | undefined {
  const driver = entries.find((entry) => entry.pilotId === unit?.pilotId);
  const skillsOf: SkillsOf<E> = (entry, trade = crewRoleOf(limits)) => {
    const record = recordOf(entry);
    return record && skillsInTrade(entry, trade, record, rule);
  };
  const crewed = crewedSkills(
    driver,
    fightingCrew(unit, entries),
    limits,
    skillsOf,
  );
  if (crewed) return crewed;
  const [record, own] = driver ? [recordOf(driver), skillsOf(driver)] : [];
  return record && own && !sameSkills(record, own) ? own : undefined;
}

/** The skills of a unit with fit people besides its driver. */
function crewedSkills<E extends CrewCondition & CrewTrades>(
  driver: E | undefined,
  others: readonly E[],
  limits: SeatLimits,
  skillsOf: SkillsOf<E>,
): ILaunchSkills | undefined {
  if (others.length === 0) return undefined;
  const mechCrew = mechCrewOf(limits);
  if (mechCrew) {
    const pilot = driver && skillsOf(driver);
    return (
      pilot &&
      mechCrewSkills(
        mechCrew,
        pilot,
        others.map((entry) => skillsOf(entry)),
      )
    );
  }
  const crew = [...(driver ? [driver] : []), ...others];
  const vesselCrew = vesselCrewOf(limits);
  if (vesselCrew) return driver && vesselCrewSkills(vesselCrew, crew, skillsOf);
  // A 'Mech refitted to one seat has no use for the others.
  if (limits?.crewRole === Role.PILOT || isVessel(limits) || mechCrew === null)
    return undefined;
  return averageSkills(crew, (entry) => skillsOf(entry));
}

/**
 * The pilot records a battle is built from, in which every driver carries the
 * gunnery and piloting their unit fights with: the crew's, in the trade of the
 * unit. The records themselves are not changed.
 */
export function withCrewSkills(
  pilots: readonly IPilot[],
  units: readonly (CrewedUnit & { readonly unitId: string })[],
  limits: Readonly<Record<string, IUnitMaxState>> | undefined,
  entries: readonly ICampaignRosterEntry[],
  rule: TradeSkillRule,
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
      rule,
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

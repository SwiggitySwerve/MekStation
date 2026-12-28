/**
 * Rank Service - Campaign rank management functions
 *
 * Rank names, officer status, rank changes and time in rank. A rank belongs to
 * the roster entry, so support staff without a vault pilot hold ranks too.
 *
 * @module campaign/ranks/rankService
 */

import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IRank } from '@/types/campaign/ranks/rankTypes';

import { isRosterPilotDeparted } from '@/lib/campaign/personnel/statusRules';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { Profession, type IRankSystem } from '@/types/campaign/ranks/rankTypes';

const ROLE_TO_PROFESSION: ReadonlyMap<CampaignPersonnelRole, Profession> =
  new Map([
    // MekWarrior
    [CampaignPersonnelRole.PILOT, Profession.MEKWARRIOR],
    [CampaignPersonnelRole.LAM_PILOT, Profession.MEKWARRIOR],
    [CampaignPersonnelRole.PROTOMEK_PILOT, Profession.MEKWARRIOR],

    // Aerospace
    [CampaignPersonnelRole.AEROSPACE_PILOT, Profession.AEROSPACE],
    [CampaignPersonnelRole.CONVENTIONAL_AIRCRAFT_PILOT, Profession.AEROSPACE],

    // Vehicle
    [CampaignPersonnelRole.VEHICLE_DRIVER, Profession.VEHICLE],
    [CampaignPersonnelRole.VEHICLE_CREW_VTOL, Profession.VEHICLE],

    // Naval
    [CampaignPersonnelRole.VEHICLE_CREW_NAVAL, Profession.NAVAL],
    [CampaignPersonnelRole.VESSEL_PILOT, Profession.NAVAL],
    [CampaignPersonnelRole.VESSEL_GUNNER, Profession.NAVAL],
    [CampaignPersonnelRole.VESSEL_CREW, Profession.NAVAL],
    [CampaignPersonnelRole.VESSEL_NAVIGATOR, Profession.NAVAL],

    // Infantry
    [CampaignPersonnelRole.BATTLE_ARMOUR, Profession.INFANTRY],
    [CampaignPersonnelRole.SOLDIER, Profession.INFANTRY],

    // Tech
    [CampaignPersonnelRole.TECH, Profession.TECH],
    [CampaignPersonnelRole.MEK_TECH, Profession.TECH],
    [CampaignPersonnelRole.MECHANIC, Profession.TECH],
    [CampaignPersonnelRole.AERO_TEK, Profession.TECH],
    [CampaignPersonnelRole.BA_TECH, Profession.TECH],
    [CampaignPersonnelRole.ASTECH, Profession.TECH],

    // Medical
    [CampaignPersonnelRole.DOCTOR, Profession.MEDICAL],
    [CampaignPersonnelRole.MEDIC, Profession.MEDICAL],

    // Administrator
    [CampaignPersonnelRole.ADMIN_COMMAND, Profession.ADMINISTRATOR],
    [CampaignPersonnelRole.ADMIN_LOGISTICS, Profession.ADMINISTRATOR],
    [CampaignPersonnelRole.ADMIN_TRANSPORT, Profession.ADMINISTRATOR],
    [CampaignPersonnelRole.ADMIN_HR, Profession.ADMINISTRATOR],
    [CampaignPersonnelRole.ADMIN, Profession.ADMINISTRATOR],
  ]);

/**
 * Used to determine which rank name column to use for a given person.
 * Unmapped roles (civilians, support staff, unassigned) default to CIVILIAN.
 */
export function mapRoleToProfession(role: CampaignPersonnelRole): Profession {
  return ROLE_TO_PROFESSION.get(role) ?? Profession.CIVILIAN;
}

/**
 * The name a profession uses for a rank, else its MekWarrior name; undefined
 * when the rank has neither.
 */
function resolveRankName(
  rank: IRank | undefined,
  profession: Profession,
): string | undefined {
  return rank?.names[profession] ?? rank?.names[Profession.MEKWARRIOR];
}

/**
 * @param rankIndex - The rank index (0-50)
 * @returns The display rank name, or 'None' when the rank has no name
 */
export function getRankNameByIndex(
  rankIndex: number,
  role: CampaignPersonnelRole,
  rankSystem: IRankSystem,
): string {
  const rank = rankSystem.ranks[rankIndex];
  return resolveRankName(rank, mapRoleToProfession(role)) ?? 'None';
}

/** The display rank name of a roster entry, 'None' when the rank has no name. */
export function getRankName(
  entry: ICampaignRosterEntry,
  rankSystem: IRankSystem,
): string {
  return getRankNameByIndex(entry.rankIndex, entry.primaryRole, rankSystem);
}

/** The rank indexes that have a name for this role's profession, lowest first. */
export function namedRankIndexes(
  role: CampaignPersonnelRole,
  rankSystem: IRankSystem,
): number[] {
  const profession = mapRoleToProfession(role);
  return rankSystem.ranks.flatMap((rank, index) =>
    resolveRankName(rank, profession) === undefined ? [] : [index],
  );
}

export function isOfficer(
  entry: ICampaignRosterEntry,
  rankSystem: IRankSystem,
): boolean {
  return isOfficerByIndex(entry.rankIndex, rankSystem);
}

/**
 * @returns true if the rank index is at or above the officer cut
 */
export function isOfficerByIndex(
  rankIndex: number,
  rankSystem: IRankSystem,
): boolean {
  return rankIndex >= rankSystem.officerCut;
}

/**
 * What giving someone another rank writes to their roster entry, or a sentence
 * that says why it cannot be done. Any named rank may be chosen directly. Only
 * a promotion sets the promotion date.
 */
export function rankChange(
  entry: ICampaignRosterEntry,
  rankIndex: number,
  date: Date,
  rankSystem: IRankSystem,
): Pick<ICampaignRosterEntry, 'rankIndex' | 'lastPromotionDate'> | string {
  if (
    entry.status === CampaignPilotStatus.KIA ||
    isRosterPilotDeparted(entry)
  ) {
    return 'The dead and departed keep the rank they had.';
  }
  if (rankIndex === entry.rankIndex) return 'They already hold that rank.';
  if (!namedRankIndexes(entry.primaryRole, rankSystem).includes(rankIndex)) {
    return 'That rank does not exist for their profession.';
  }
  return rankIndex > entry.rankIndex
    ? { rankIndex, lastPromotionDate: date }
    : { rankIndex };
}

export interface TimeInRankResult {
  readonly days: number;
  readonly months: number;
  readonly years: number;
  readonly display: string;
}

/**
 * Uses entry.lastPromotionDate if available, otherwise falls back to
 * entry.hireDate.
 *
 * @param entry - The roster entry to check
 * @param currentDate - ISO date string for the current date
 */
export function getTimeInRank(
  entry: ICampaignRosterEntry,
  currentDate: string,
): TimeInRankResult {
  return timeSince(entry.lastPromotionDate ?? entry.hireDate, currentDate);
}

/** How long someone has served in this campaign, from the day of hire. */
export function getTimeInService(
  entry: Pick<ICampaignRosterEntry, 'hireDate'>,
  currentDate: string,
): TimeInRankResult {
  return timeSince(entry.hireDate, currentDate);
}

function timeSince(startDate: Date, currentDate: string): TimeInRankResult {
  const endDate = new Date(currentDate);
  const start = new Date(startDate);

  const totalMs = endDate.getTime() - start.getTime();
  const totalDays = Math.floor(totalMs / (1000 * 60 * 60 * 24));

  // Use UTC methods to avoid timezone shifts with ISO date strings
  let years = endDate.getUTCFullYear() - start.getUTCFullYear();
  let months = endDate.getUTCMonth() - start.getUTCMonth();
  let days = endDate.getUTCDate() - start.getUTCDate();

  if (days < 0) {
    months -= 1;
    const prevMonth = new Date(
      Date.UTC(endDate.getUTCFullYear(), endDate.getUTCMonth(), 0),
    );
    // A start day that month does not have counts from its last day, as
    // java.time's Period does (MekHQ TimeInDisplayFormat), so never below 0.
    days =
      endDate.getUTCDate() +
      Math.max(0, prevMonth.getUTCDate() - start.getUTCDate());
  }

  if (months < 0) {
    years -= 1;
    months += 12;
  }

  let display: string;
  if (years > 0) {
    display = `${years} year${years !== 1 ? 's' : ''}, ${months} month${months !== 1 ? 's' : ''}`;
  } else if (months > 0) {
    display = `${months} month${months !== 1 ? 's' : ''}, ${days} day${days !== 1 ? 's' : ''}`;
  } else {
    display = `${totalDays} day${totalDays !== 1 ? 's' : ''}`;
  }

  return { days: totalDays, months, years, display };
}

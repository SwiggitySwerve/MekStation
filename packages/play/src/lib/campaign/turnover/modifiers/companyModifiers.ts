/**
 * Turnover reasons that come from the rest of the company, and who is away
 * from the check. MekHQ `RetirementDefectionTracker.java` (e7adc2c).
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IPilot } from '@/types/pilot/PilotInterfaces';

import { isUnitInBattle } from '@/lib/campaign/battleUnitManifest';
import {
  isRosterPilotDeployable,
  isRosterPilotRecovering,
} from '@/lib/campaign/personnel/statusRules';
import {
  EXPERIENCE_RANK,
  experienceRank,
} from '@/lib/campaign/personnel/supportSkills';
import { hasSPA } from '@/lib/spa';
import { CampaignPersonnelRole as Role } from '@/types/campaign/enums/CampaignPersonnelRole';
import { MarketExperienceLevel } from '@/types/campaign/markets/marketTypes';

type Pilots = ReadonlyMap<string, IPilot>;

/** `Profession.java:259-273`. Roles left out are civilians or have no job. */
const PROFESSIONS: Partial<Record<Role, string>> = {
  [Role.PILOT]: 'mekwarrior',
  [Role.LAM_PILOT]: 'mekwarrior',
  [Role.PROTOMEK_PILOT]: 'mekwarrior',
  [Role.AEROSPACE_PILOT]: 'aerospace',
  [Role.CONVENTIONAL_AIRCRAFT_PILOT]: 'aerospace',
  [Role.VEHICLE_DRIVER]: 'vehicle',
  [Role.VEHICLE_CREW_NAVAL]: 'vehicle',
  [Role.VEHICLE_CREW_VTOL]: 'vehicle',
  [Role.BATTLE_ARMOUR]: 'infantry',
  [Role.SOLDIER]: 'infantry',
  [Role.VESSEL_PILOT]: 'naval',
  [Role.VESSEL_GUNNER]: 'naval',
  [Role.VESSEL_CREW]: 'naval',
  [Role.VESSEL_NAVIGATOR]: 'naval',
  [Role.TECH]: 'tech',
  [Role.MEK_TECH]: 'tech',
  [Role.MECHANIC]: 'tech',
  [Role.AERO_TEK]: 'tech',
  [Role.BA_TECH]: 'tech',
  [Role.ASTECH]: 'tech',
  [Role.DOCTOR]: 'medical',
  [Role.MEDIC]: 'medical',
  [Role.ADMIN]: 'administration',
  [Role.ADMIN_COMMAND]: 'administration',
  [Role.ADMIN_LOGISTICS]: 'administration',
  [Role.ADMIN_TRANSPORT]: 'administration',
  [Role.ADMIN_HR]: 'administration',
  [Role.SUPPORT]: 'administration',
};

export const professionOf = (role: Role | undefined): string | undefined =>
  role && PROFESSIONS[role];

/** On the strength of the company: wounded people too, not the missing. */
export const isServing = (entry: ICampaignRosterEntry): boolean =>
  isRosterPilotDeployable(entry) || isRosterPilotRecovering(entry);

/**
 * The place of the company's average experience in MegaMek's `SkillLevel`:
 * None 0, Ultra-Green 1, Green 2, Regular 3, Veteran 4, Elite 5. Each job
 * counts once, a second job as Green, civilian jobs not at all
 * (`ChaosReputation.java:801-845`).
 */
export function averageExperience(
  roster: readonly ICampaignRosterEntry[],
  pilots: Pilots,
): number {
  const levels = roster
    .filter(isServing)
    .flatMap((entry) => [
      ...(professionOf(entry.primaryRole)
        ? [experienceRank(entry, pilots.get(entry.pilotId) ?? null)]
        : []),
      ...(professionOf(entry.secondaryRole)
        ? [EXPERIENCE_RANK[MarketExperienceLevel.GREEN]]
        : []),
    ]);
  return levels.length === 0
    ? 0
    : Math.round(levels.reduce((a, b) => a + b, 0) / levels.length) + 1;
}

/** `getUnitRatingModifier`, `RetirementDefectionTracker.java:727-738`. */
export function getUnitRatingModifier(
  roster: readonly ICampaignRosterEntry[],
  pilots: Pilots,
): number {
  const rating = averageExperience(roster, pilots);
  if (rating < 1) return 2;
  if (rating === 1) return 1;
  return rating > 3 ? -1 : 0;
}

/** The first value that differs decides; all equal, nobody outranks. */
function outranks(one: readonly number[], other: readonly number[]): boolean {
  const index = one.findIndex((value, at) => value !== other[at]);
  return index >= 0 && (one[index] ?? 0) > (other[index] ?? 0);
}

/**
 * The Leadership level of the highest ranking person of a profession; between
 * equal ranks the more experienced, in the first job and then the second
 * (`Person.java:5837-5855`).
 */
function commanderLeadership(
  profession: string,
  roster: readonly ICampaignRosterEntry[],
  pilots: Pilots,
): number {
  const standing = (entry: ICampaignRosterEntry) => [
    entry.rankIndex,
    experienceRank(entry, pilots.get(entry.pilotId) ?? null),
    entry.secondaryRole ? 1 : 0,
  ];
  let commander: ICampaignRosterEntry | undefined;
  for (const entry of roster) {
    if (!isServing(entry) || entry.isBondsman) continue;
    if (professionOf(entry.primaryRole) !== profession) continue;
    if (!commander || outranks(standing(entry), standing(commander)))
      commander = entry;
  }
  return commander?.leadership ?? 0;
}

/**
 * The commander of someone's profession takes their Leadership level off; with
 * two jobs, half of both, rounded down. MekHQ `getManagementSkillModifier`
 * with the penalty option at its default 0 (`:671-693`, `:749-757`).
 */
export function getManagementSkillModifier(
  entry: ICampaignRosterEntry,
  roster: readonly ICampaignRosterEntry[],
  pilots: Pilots,
): number {
  const first = professionOf(entry.primaryRole);
  if (!first) return 0;
  const lent = (profession: string) =>
    commanderLeadership(profession, roster, pilots);
  const second = professionOf(entry.secondaryRole);
  const level = second
    ? Math.floor((lent(first) + lent(second)) / 2)
    : lent(first);
  return level === 0 ? 0 : -level;
}

/**
 * Whether this person's unit, or the vehicle whose crew they launched with, is
 * in a battle that has been set up and not yet applied to the campaign. MekHQ checks nobody who is deployed (`:295`).
 */
export function isInUnfinishedBattle(
  {
    assignedUnitId,
    pilotId,
  }: Pick<ICampaignRosterEntry, 'assignedUnitId' | 'pilotId'>,
  campaign: ICampaign,
): boolean {
  return (
    isUnitInBattle(campaign, assignedUnitId) ||
    Object.values(campaign.battleUnitManifests ?? {}).some(({ units }) =>
      Object.values(units).some(
        (unit) => 'rosterUnitId' in unit && unit.crewIds?.includes(pilotId),
      ),
    )
  );
}

/**
 * +1 for Tactical Genius. MekHQ asks only those who are not officers, so the
 * caller passes what officer rank already gave (`:640-652`).
 */
export function getTacticalGeniusModifier(
  entry: ICampaignRosterEntry,
  pilot: IPilot | null,
  officerModifier: number,
): number {
  if (officerModifier !== 0) return 0;
  const abilities = [
    ...(pilot?.abilities.map(({ abilityId }) => abilityId) ?? []),
    ...(entry.veteranAbility ? [entry.veteranAbility] : []),
  ];
  return hasSPA(abilities, 'tactical_genius') ? 1 : 0;
}

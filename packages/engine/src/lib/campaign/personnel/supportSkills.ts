/**
 * What support staff can do. Every value is the target number of a check on
 * two dice, so lower is better.
 *
 * MekHQ at e7adc2c6f3b17ec8ad243d30843e22207fe935e4: a check needs the skill's
 * target minus the person's level (`Skill.java:333`). Surgery starts from 11,
 * Administration and Leadership from 8 (`SkillType.java:2222`, `:2309`); Green
 * is level 1, Regular 3, Veteran 4 and Elite 5 (`SkillType.java:521`).
 */
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IPilot } from '@/types/pilot/PilotInterfaces';

import { PILOT_TEMPLATES } from '@/constants/PilotConstants';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { MarketExperienceLevel } from '@/types/campaign/markets/marketTypes';
import { PilotExperienceLevel } from '@/types/pilot/PilotInterfaces';

/** Skill level of each experience level. */
export const SUPPORT_SKILL_LEVEL: Record<MarketExperienceLevel, number> = {
  [MarketExperienceLevel.GREEN]: 1,
  [MarketExperienceLevel.REGULAR]: 3,
  [MarketExperienceLevel.VETERAN]: 4,
  [MarketExperienceLevel.ELITE]: 5,
};

/** Experience as MekHQ counts it: Green 1, Regular 2, Veteran 3, Elite 4. */
export const EXPERIENCE_RANK: Record<MarketExperienceLevel, number> = {
  [MarketExperienceLevel.GREEN]: 1,
  [MarketExperienceLevel.REGULAR]: 2,
  [MarketExperienceLevel.VETERAN]: 3,
  [MarketExperienceLevel.ELITE]: 4,
};

/**
 * Green 1 to Elite 4. A pilot counts as the best template both skills reach,
 * so training moves them up; support staff count as their level. Regular when
 * nothing is known.
 */
export function experienceRank(
  entry: Pick<ICampaignRosterEntry, 'statblockData' | 'experienceLevel'>,
  pilot: IPilot | null,
): number {
  const skills = pilot?.skills ?? entry.statblockData;
  if (!skills)
    return EXPERIENCE_RANK[
      entry.experienceLevel ?? MarketExperienceLevel.REGULAR
    ];
  const reaches = (level: PilotExperienceLevel) =>
    skills.gunnery <= PILOT_TEMPLATES[level].skills.gunnery &&
    skills.piloting <= PILOT_TEMPLATES[level].skills.piloting;
  if (reaches(PilotExperienceLevel.Elite)) return 4;
  if (reaches(PilotExperienceLevel.Veteran)) return 3;
  return reaches(PilotExperienceLevel.Regular) ? 2 : 1;
}

const SURGERY_BASE = 11;

/** SkillType.java:1937, S_TECH_MEK. */
const TECHNICIAN_BASE = 9;

/** SkillType.java:2310-2312. */
const ADMINISTRATION_BASE = 8;

/** What a level 0 negotiator needs on two dice (SkillType.java:2343-2345). */
export const NEGOTIATION_BASE = 10;

/** What every technician needed before they had skills of their own. */
const OLD_TECHNICIAN = 7;

/** The Medicine every doctor had before doctors had skills of their own. */
const OLD_MEDICINE = 7;

const ADMIN_ROLES: ReadonlySet<CampaignPersonnelRole> = new Set([
  CampaignPersonnelRole.ADMIN,
  CampaignPersonnelRole.ADMIN_COMMAND,
  CampaignPersonnelRole.ADMIN_LOGISTICS,
  CampaignPersonnelRole.ADMIN_TRANSPORT,
  CampaignPersonnelRole.ADMIN_HR,
]);

const TECHNICIAN_ROLES: ReadonlySet<CampaignPersonnelRole> = new Set([
  CampaignPersonnelRole.TECH,
  CampaignPersonnelRole.MEK_TECH,
  CampaignPersonnelRole.MECHANIC,
  CampaignPersonnelRole.AERO_TEK,
  CampaignPersonnelRole.BA_TECH,
]);

/** The jobs offered as a second job: the ones whose work the campaign counts. */
const SECOND_JOBS: readonly CampaignPersonnelRole[] = [
  CampaignPersonnelRole.DOCTOR,
  CampaignPersonnelRole.ADMIN_HR,
];

type WithRoles = Pick<ICampaignRosterEntry, 'primaryRole' | 'secondaryRole'>;

/** Medics treat patients too; there are no separate medic teams here. */
const treatsPatients = (role: CampaignPersonnelRole | undefined) =>
  role === CampaignPersonnelRole.DOCTOR || role === CampaignPersonnelRole.MEDIC;

const doesOfficeWork = (role: CampaignPersonnelRole | undefined) =>
  role !== undefined && ADMIN_ROLES.has(role);

/**
 * The second jobs someone can take: the crew trades they learned, and support
 * jobs that are not like the job they have.
 */
export function secondJobsFor({
  primaryRole,
  trades = [],
}: Pick<
  ICampaignRosterEntry,
  'primaryRole' | 'trades'
>): readonly CampaignPersonnelRole[] {
  return [
    ...trades.filter((trade) => trade !== primaryRole),
    ...SECOND_JOBS.filter((job) =>
      treatsPatients(job)
        ? !treatsPatients(primaryRole)
        : !doesOfficeWork(primaryRole),
    ),
  ];
}

export function isTechnician({ primaryRole }: WithRoles): boolean {
  return TECHNICIAN_ROLES.has(primaryRole);
}

export function isDoctor(entry: WithRoles): boolean {
  return (
    treatsPatients(entry.primaryRole) || treatsPatients(entry.secondaryRole)
  );
}

export function isAdministrator(entry: WithRoles): boolean {
  return (
    doesOfficeWork(entry.primaryRole) || doesOfficeWork(entry.secondaryRole)
  );
}

/**
 * The level a doctor works at: their own, but Green when treating patients is
 * their second job. Undefined for doctors from before staff had levels.
 */
export function medicalLevel(
  entry: ICampaignRosterEntry,
): MarketExperienceLevel | undefined {
  return !treatsPatients(entry.primaryRole) &&
    treatsPatients(entry.secondaryRole)
    ? MarketExperienceLevel.GREEN
    : entry.experienceLevel;
}

/** Administration skill level: Green in a second job, Regular when unknown. */
export function administrationSkill(entry: ICampaignRosterEntry): number {
  const level = doesOfficeWork(entry.primaryRole)
    ? (entry.experienceLevel ?? MarketExperienceLevel.REGULAR)
    : MarketExperienceLevel.GREEN;
  return SUPPORT_SKILL_LEVEL[level];
}

/** What this technician needs on two dice to maintain a unit. */
export function technicianTarget({
  experienceLevel,
}: Pick<ICampaignRosterEntry, 'experienceLevel'>): number {
  return experienceLevel
    ? TECHNICIAN_BASE - SUPPORT_SKILL_LEVEL[experienceLevel]
    : OLD_TECHNICIAN;
}

/** What this administrator needs on two dice to find a part (SkillType.java:2310-2312). */
export function administrationTarget(entry: ICampaignRosterEntry): number {
  return ADMINISTRATION_BASE - administrationSkill(entry);
}

/**
 * The same for Negotiation (SkillType.java:2344-2346). Our administrators have
 * one level, used for both skills.
 */
export function negotiationTarget(entry: ICampaignRosterEntry): number {
  return NEGOTIATION_BASE - administrationSkill(entry);
}

/** What a hired applicant of a support job brings, for example "Medicine 8+". */
export function supportSkillText(
  recruit: ICampaignRosterEntry,
): string | undefined {
  if (treatsPatients(recruit.primaryRole))
    return `Medicine ${medicineTarget(recruit, null)}+`;
  if (doesOfficeWork(recruit.primaryRole))
    return `Administration ${administrationTarget(recruit)}+`;
  return isTechnician(recruit)
    ? `Technician ${technicianTarget(recruit)}+`
    : undefined;
}

/** What this doctor needs on two dice to heal an injury. */
export function medicineTarget(
  entry: ICampaignRosterEntry,
  pilot: IPilot | null,
): number {
  const own = (from: unknown) =>
    (from as { readonly medicine?: number } | undefined)?.medicine;
  const level = medicalLevel(entry);
  return (
    entry.medicineSkill ??
    own((entry.statblockData as { skills?: unknown } | undefined)?.skills) ??
    own(pilot?.skills) ??
    (level ? SURGERY_BASE - SUPPORT_SKILL_LEVEL[level] : OLD_MEDICINE)
  );
}

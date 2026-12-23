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
 * Green 1 to Elite 4: the level they were hired at, else the best pilot
 * template both their skills reach, else (no skills known) Regular.
 */
export function experienceRank(
  entry: ICampaignRosterEntry,
  pilot: IPilot | null,
): number {
  if (entry.experienceLevel) return EXPERIENCE_RANK[entry.experienceLevel];
  const skills = pilot?.skills ?? entry.statblockData;
  if (!skills) return EXPERIENCE_RANK[MarketExperienceLevel.REGULAR];
  const reaches = (level: PilotExperienceLevel) =>
    skills.gunnery <= PILOT_TEMPLATES[level].skills.gunnery &&
    skills.piloting <= PILOT_TEMPLATES[level].skills.piloting;
  if (reaches(PilotExperienceLevel.Elite)) return 4;
  if (reaches(PilotExperienceLevel.Veteran)) return 3;
  return reaches(PilotExperienceLevel.Regular) ? 2 : 1;
}

const SURGERY_BASE = 11;

/** The Medicine every doctor had before doctors had skills of their own. */
const OLD_MEDICINE = 7;

const ADMIN_ROLES: ReadonlySet<CampaignPersonnelRole> = new Set([
  CampaignPersonnelRole.ADMIN,
  CampaignPersonnelRole.ADMIN_COMMAND,
  CampaignPersonnelRole.ADMIN_LOGISTICS,
  CampaignPersonnelRole.ADMIN_TRANSPORT,
  CampaignPersonnelRole.ADMIN_HR,
]);

type WithRoles = Pick<ICampaignRosterEntry, 'primaryRole' | 'secondaryRole'>;

/** Medics treat patients too; there are no separate medic teams here. */
export function isDoctor(entry: WithRoles): boolean {
  return [entry.primaryRole, entry.secondaryRole].some(
    (role) =>
      role === CampaignPersonnelRole.DOCTOR ||
      role === CampaignPersonnelRole.MEDIC,
  );
}

export function isAdministrator(entry: WithRoles): boolean {
  return (
    ADMIN_ROLES.has(entry.primaryRole) ||
    (entry.secondaryRole !== undefined && ADMIN_ROLES.has(entry.secondaryRole))
  );
}

/** What this doctor needs on two dice to heal an injury. */
export function medicineTarget(
  entry: ICampaignRosterEntry,
  pilot: IPilot | null,
): number {
  const own = (from: unknown) =>
    (from as { readonly medicine?: number } | undefined)?.medicine;
  return (
    entry.medicineSkill ??
    own((entry.statblockData as { skills?: unknown } | undefined)?.skills) ??
    own(pilot?.skills) ??
    (entry.experienceLevel
      ? SURGERY_BASE - SUPPORT_SKILL_LEVEL[entry.experienceLevel]
      : OLD_MEDICINE)
  );
}

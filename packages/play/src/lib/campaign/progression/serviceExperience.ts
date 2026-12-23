/**
 * Experience for work, for running contracts and for training staff with it.
 *
 * MekHQ at e7adc2c6f3b17ec8ad243d30843e22207fe935e4: a doctor or technician
 * earns TASKS_XP for every N finished jobs, an administrator ADMIN_XP every
 * so many days, and everyone the contract's part when it ends
 * (`MissionCompletionManager.java:699`).
 */
import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IMission } from '@/types/campaign/Mission';

import {
  isAdministrator,
  isDoctor,
  isTechnician,
  SUPPORT_SKILL_LEVEL,
} from '@/lib/campaign/personnel/supportSkills';
import { isContractInert } from '@/types/campaign/ContractLifecycleRules';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { MarketExperienceLevel } from '@/types/campaign/markets/marketTypes';
import { isContract } from '@/types/campaign/Mission';

import { getSkillImprovementCostWithTraits } from './skillCostTraits';

type EntryPatch = Partial<ICampaignRosterEntry>;

/** Add experience to what can be spent and to the campaign's lifetime count. */
export function earnExperience(
  entry: ICampaignRosterEntry,
  amount: number,
): EntryPatch {
  return amount > 0
    ? {
        xp: entry.xp + amount,
        campaignXpEarned: entry.campaignXpEarned + amount,
      }
    : {};
}

/** Count finished jobs and pay the experience they complete. */
export function finishJobs(
  entry: ICampaignRosterEntry,
  jobs: number,
  options: Pick<ICampaignOptions, 'taskXP' | 'nTasksXP'>,
): EntryPatch {
  const award = options.taskXP ?? 0;
  if (jobs === 0 || award === 0) return {};
  const needed = Math.max(1, options.nTasksXP ?? 1);
  const total = (entry.tasksTowardXp ?? 0) + jobs;
  return {
    tasksTowardXp: total % needed,
    ...earnExperience(entry, Math.floor(total / needed) * award),
  };
}

/** What an administrator earns on `date`: once each full period of service. */
export function officeExperience(
  entry: ICampaignRosterEntry,
  date: Date,
  options: Pick<ICampaignOptions, 'adminXP' | 'adminXPPeriod'>,
): number {
  if (!isAdministrator(entry)) return 0;
  const days = Math.floor(
    (date.getTime() - new Date(entry.hireDate).getTime()) / 86_400_000,
  );
  const period = Math.max(1, options.adminXPPeriod ?? 1);
  return days > 0 && days % period === 0 ? (options.adminXP ?? 0) : 0;
}

/**
 * What everyone earns when this contract has ended. Three more victories than
 * defeats make it an outstanding one, as three victory points do in MekHQ.
 */
export function contractExperience(
  mission: IMission,
  options: Pick<
    ICampaignOptions,
    'missionFailXP' | 'missionSuccessXP' | 'missionOutstandingXP'
  >,
): number {
  if (isContract(mission) && isContractInert(mission)) return 0;
  switch (mission.status) {
    case MissionStatus.FAILED:
    case MissionStatus.BREACH:
      return options.missionFailXP ?? 0;
    case MissionStatus.SUCCESS:
    case MissionStatus.PARTIAL: {
      const results = isContract(mission)
        ? (mission.lifecycle?.results ?? [])
        : [];
      const count = (wanted: string) =>
        results.filter(({ result }) => result === wanted).length;
      return count('victory') - count('defeat') >= 3
        ? (options.missionOutstandingXP ?? 0)
        : (options.missionSuccessXP ?? 0);
    }
    default:
      return 0;
  }
}

const NEXT_LEVEL: Partial<
  Record<MarketExperienceLevel, MarketExperienceLevel>
> = {
  [MarketExperienceLevel.GREEN]: MarketExperienceLevel.REGULAR,
  [MarketExperienceLevel.REGULAR]: MarketExperienceLevel.VETERAN,
  [MarketExperienceLevel.VETERAN]: MarketExperienceLevel.ELITE,
};

/**
 * The next level support staff can train to and its price in experience: the
 * steps of their profession's skill in the skill catalog, with their traits
 * and the campaign's cost multiplier. Undefined when there is none.
 */
export function staffTraining(
  entry: ICampaignRosterEntry,
  options: ICampaignOptions,
): { level: MarketExperienceLevel; cost: number } | undefined {
  const { experienceLevel, primaryRole } = entry;
  const level = experienceLevel && NEXT_LEVEL[experienceLevel];
  const main = { primaryRole };
  const skill = isDoctor(main)
    ? 'medicine'
    : isAdministrator(main)
      ? 'administration'
      : isTechnician(main)
        ? 'tech-mech'
        : undefined;
  if (!experienceLevel || !level || !skill) return undefined;
  let cost = 0;
  for (
    let step = SUPPORT_SKILL_LEVEL[experienceLevel];
    step < SUPPORT_SKILL_LEVEL[level];
    step++
  )
    cost += getSkillImprovementCostWithTraits(
      skill,
      step,
      entry,
      null,
      options,
    );
  return {
    level,
    cost: Math.max(1, Math.round(cost * (options.xpCostMultiplier ?? 1))),
  };
}

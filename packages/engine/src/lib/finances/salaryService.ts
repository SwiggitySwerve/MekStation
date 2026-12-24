/**
 * Salary Service - Role-based salary calculation for campaign personnel
 *
 * Provides salary calculation:
 * - salaryRoles.ts: monthly base salary by role
 * - XP_SALARY_MULTIPLIER: Salary multiplier by earned experience points
 * - SPECIAL_MULTIPLIERS: Special case multipliers
 * - calculatePersonSalary: Calculate individual salary from roster entry + vault pilot
 * - calculateTotalMonthlySalary: Calculate total monthly salary for all campaign personnel
 *
 * Salary formula (a second job counts only with payForSecondaryRole):
 *   (baseSalary × experience + secondJobBaseSalary × 0.5 × experience)
 *   × rankMultiplier × salaryMultiplier
 *
 * NPC domain matrix (finance = PROCESS): NPC roster entries (pilot === null) still
 * incur salary costs — NPCs cost money regardless of vault pilot presence. Under
 * the 'earned' rule an NPC's points are those earned in this campaign.
 *
 * @module lib/finances/salaryService
 */

import type { ICampaignOptions } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IPilot } from '@/types/pilot/PilotInterfaces';

import { isRosterPilotPaid } from '@/lib/campaign/personnel/statusRules';
import { experienceRank } from '@/lib/campaign/personnel/supportSkills';
import {
  isCombatRole,
  isSupportRole,
} from '@/types/campaign/enums/CampaignPersonnelRole';
import { Money } from '@/types/campaign/Money';

import { getRankPayMultiplier } from '../campaign/ranks/rankPay';
import { campaignRankSystem } from '../campaign/ranks/rankSystems';
import { DEFAULT_DAILY_SALARY } from './FinanceService';
import { getBaseSalaryForRole, type RoleSalaries } from './salaryRoles';

export {
  BASE_MONTHLY_SALARY,
  getBaseSalaryForRole,
  PAY_ROLE_OF,
  ROLE_SALARY_MAPPING,
} from './salaryRoles';

// =============================================================================
// Experience Level Types
// =============================================================================

/**
 * Experience level categories for salary calculation.
 *
 * Local type alias for salary tier calculations with extended range beyond
 * the standard skill progression levels. Includes ultra_green (below green)
 * and legendary (above elite) for specialized salary calculations.
 *
 * @see SkillExperienceLevel for character progression in campaign skills
 * @see MarketExperienceLevel for personnel market hiring
 * @see PilotExperienceLevel for pilot templates
 */
export type ExperienceLevel =
  | 'ultra_green'
  | 'green'
  | 'regular'
  | 'veteran'
  | 'elite'
  | 'legendary';

// =============================================================================
// Salary Lookup Tables
// =============================================================================

/**
 * Salary multiplier by experience level.
 * Higher experience = higher pay.
 */
export const XP_SALARY_MULTIPLIER: Record<ExperienceLevel, number> = {
  ultra_green: 0.6,
  green: 0.8,
  regular: 1.0,
  veteran: 1.2,
  elite: 1.5,
  legendary: 2.0,
};

/**
 * Special multipliers for specific unit types or conditions.
 */
export const SPECIAL_MULTIPLIERS = {
  /** Anti-Mech infantry salary multiplier */
  antiMek: 1.5,
  /** Specialist infantry salary multiplier */
  specialistInfantry: 1.28,
  /** Secondary role pays 50% of its base salary */
  secondaryRoleRatio: 0.5,
} as const;

// =============================================================================
// Experience Level Helper
// =============================================================================

/**
 * XP thresholds for experience levels.
 * Based on total XP earned by the person.
 */
export const XP_LEVEL_THRESHOLDS: readonly {
  readonly level: ExperienceLevel;
  readonly minXp: number;
}[] = [
  { level: 'legendary', minXp: 8000 },
  { level: 'elite', minXp: 4000 },
  { level: 'veteran', minXp: 2000 },
  { level: 'regular', minXp: 500 },
  { level: 'green', minXp: 100 },
  { level: 'ultra_green', minXp: 0 },
];

/**
 * Determines the experience level based on total XP earned.
 *
 * PC case: prefers `pilot.career.totalXpEarned` (vault identity owns XP history).
 * NPC case (`pilot === null`): falls back to `entry.campaignXpEarned` so NPCs
 * with accumulated campaign XP are tiered correctly. If neither source has
 * XP, defaults to ultra_green tier (NPC domain matrix: salary/finance = PROCESS).
 *
 * @param entry - The roster entry (campaign-scoped XP source for NPCs).
 * @param pilot - The vault pilot, or null for NPC roster entries.
 * @returns The experience level string
 *
 * @example
 * getExperienceLevel(entry, pilotWith500TotalXp) // 'regular'
 * getExperienceLevel(entryWith500CampaignXp, null) // 'regular' (NPC fallback)
 */
export function getExperienceLevel(
  entry: ICampaignRosterEntry,
  pilot: IPilot | null,
): ExperienceLevel {
  const totalXp = pilot?.career?.totalXpEarned ?? entry.campaignXpEarned ?? 0;

  for (const threshold of XP_LEVEL_THRESHOLDS) {
    if (totalXp >= threshold.minXp) {
      return threshold.level;
    }
  }

  return 'ultra_green';
}

// =============================================================================
// Salary Options
// =============================================================================

/**
 * Options that affect salary calculation.
 * Extracted from ICampaignOptions plus salary-specific options.
 */
export interface SalaryOptions
  extends
    RoleSalaries,
    Pick<
      ICampaignOptions,
      | 'salaryExperienceRule'
      | 'salaryGreenMultiplier'
      | 'salaryRegularMultiplier'
      | 'salaryVeteranMultiplier'
      | 'salaryEliteMultiplier'
    > {
  /** Global salary multiplier (from ICampaignOptions.salaryMultiplier) */
  readonly salaryMultiplier: number;
  /** Whether to pay for secondary roles */
  readonly payForSecondaryRole: boolean;
  /** The campaign's rank system; an absent or unknown code uses the default. */
  readonly rankSystemCode?: string;
}

/** The options of a campaign that salaries depend on. */
export function createSalaryOptions(
  campaignOptions: ICampaignOptions,
): SalaryOptions {
  return {
    ...campaignOptions,
    salaryMultiplier: campaignOptions.salaryMultiplier,
    payForSecondaryRole: campaignOptions.payForSecondaryRole ?? true,
    rankSystemCode: campaignOptions.rankSystemCode,
  };
}

// =============================================================================
// Salary Calculation
// =============================================================================

/**
 * The multiplier of a skill level, Green 1 to Elite 4; MekHQ's numbers where
 * the campaign sets none (CampaignOptions.java:138-141, e7adc2c).
 */
function skillMultiplier(rank: number, options: SalaryOptions): number {
  if (rank >= 4) return options.salaryEliteMultiplier ?? 3.2;
  if (rank === 3) return options.salaryVeteranMultiplier ?? 1.6;
  if (rank === 2) return options.salaryRegularMultiplier ?? 1;
  return options.salaryGreenMultiplier ?? 0.6;
}

/**
 * Calculates the monthly salary for a single roster entry.
 *
 * Formula:
 *   (base + second job) × rankMultiplier × salaryMultiplier
 *   A second job adds half its base salary: MekHQ Person.getSalary (e7adc2c).
 *   With salaryExperienceRule 'skill' the base is multiplied by the level of
 *   the person's skills and the second job by Green, the level a second job is
 *   worked at here. Otherwise both take the multiplier of the points earned.
 *
 * NPC domain matrix (finance = PROCESS): NPC entries (pilot === null) still
 * incur salary costs.
 *
 * @param entry - The roster entry (provides primaryRole and employment context)
 * @param pilot - The vault pilot for XP lookup, or null for NPC entries
 * @param options - Salary calculation options
 * @returns Monthly salary as Money
 *
 * @example
 * // Pilot at regular experience, 1.0 multiplier
 * calculatePersonSalary(entry, pilot, { salaryMultiplier: 1.0, payForSecondaryRole: true })
 * // => Money(1500)
 *
 * // NPC entry (pilot === null), ultra_green (0 XP), 1.0 multiplier
 * calculatePersonSalary(npcEntry, null, { salaryMultiplier: 1.0, payForSecondaryRole: true })
 * // => Money(900) for PILOT role (1500 × 0.6)
 */
export function calculatePersonSalary(
  entry: ICampaignRosterEntry,
  pilot: IPilot | null,
  options: SalaryOptions,
): Money {
  const secondJob =
    entry.secondaryRole && options.payForSecondaryRole
      ? getBaseSalaryForRole(entry.secondaryRole, options) *
        SPECIAL_MULTIPLIERS.secondaryRoleRatio
      : 0;
  const baseSalary = getBaseSalaryForRole(entry.primaryRole, options);
  const experienced =
    options.salaryExperienceRule === 'skill'
      ? baseSalary * skillMultiplier(experienceRank(entry, pilot), options) +
        secondJob * skillMultiplier(1, options)
      : (baseSalary + secondJob) *
        XP_SALARY_MULTIPLIER[getExperienceLevel(entry, pilot)];
  const rankMult = getRankPayMultiplier(
    entry,
    campaignRankSystem(options.rankSystemCode),
  );

  const salary = experienced * rankMult * options.salaryMultiplier;

  return new Money(salary);
}

/**
 * What the campaign pays this person a month under its own pay rule: by role,
 * or the flat daily salary for thirty days.
 */
export function monthlySalary(
  entry: ICampaignRosterEntry,
  pilot: IPilot | null,
  options: ICampaignOptions,
): Money {
  if (entry.isBondsman) return Money.ZERO;
  return options.useRoleBasedSalaries
    ? calculatePersonSalary(entry, pilot, createSalaryOptions(options))
    : new Money(DEFAULT_DAILY_SALARY * 30 * options.salaryMultiplier);
}

// =============================================================================
// Salary Breakdown
// =============================================================================

/**
 * Breakdown of monthly salary costs for a campaign.
 */
export interface SalaryBreakdown {
  /** Total monthly salary for all eligible personnel */
  readonly total: Money;
  /** Salary subtotal for combat roles */
  readonly combatSalaries: Money;
  /** Salary subtotal for support roles */
  readonly supportSalaries: Money;
  /** Salary subtotal for civilian/other roles */
  readonly civilianSalaries: Money;
  /** Number of personnel included in calculation */
  readonly personnelCount: number;
  /** Individual salary entries (pilotId → salary) */
  readonly entries: ReadonlyMap<string, Money>;
}

/**
 * Checks if a roster entry is eligible for salary payment.
 * Excludes bondsmen, KIA and departed entries, including legacy departure
 * markers.
 *
 * @param entry - The roster entry to check
 * @returns True if eligible for salary
 */
export function isEligibleForSalary(entry: ICampaignRosterEntry): boolean {
  return isRosterPilotPaid(entry);
}

/**
 * Calculates the total monthly salary for all eligible campaign personnel.
 *
 * Sums individual salaries and provides a breakdown by role category
 * (combat, support, civilian). Pre-join pattern: callers build the pilot
 * lookup once per pipeline run via `buildPilotLookup(vault)` and pass here.
 *
 * NPC domain matrix (finance = PROCESS): NPC entries (pilotId absent from
 * pilots map) still contribute to the salary total at ultra_green rate.
 *
 * @param rosterEntries - The campaign roster entries to calculate salaries for
 * @param pilots - Pre-joined vault pilot map (pilotId → IPilot)
 * @param options - Campaign options controlling salary behaviour
 * @returns SalaryBreakdown with totals and per-entry salary amounts
 *
 * @example
 * const pilotMap = buildPilotLookup(usePilotStore.getState().pilots);
 * const breakdown = calculateTotalMonthlySalary(rosterEntries, pilotMap, campaign.options);
 * logger.debug(`Total: ${breakdown.total.format()}`);
 */
export function calculateTotalMonthlySalary(
  rosterEntries: readonly ICampaignRosterEntry[],
  pilots: ReadonlyMap<string, IPilot>,
  options: ICampaignOptions,
): SalaryBreakdown {
  const salaryOptions = createSalaryOptions(options);
  const salaryEntries = new Map<string, Money>();

  let total = Money.ZERO;
  let combatSalaries = Money.ZERO;
  let supportSalaries = Money.ZERO;
  let civilianSalaries = Money.ZERO;
  let personnelCount = 0;

  // Skip salary calculation entirely if salaries are disabled
  if (!options.payForSalaries) {
    return {
      total: Money.ZERO,
      combatSalaries: Money.ZERO,
      supportSalaries: Money.ZERO,
      civilianSalaries: Money.ZERO,
      personnelCount: 0,
      entries: salaryEntries,
    };
  }

  for (const entry of rosterEntries) {
    if (!isEligibleForSalary(entry)) {
      continue;
    }

    // NPC entries resolve to null (no vault counterpart); salary still applies.
    const pilot = pilots.get(entry.pilotId) ?? null;
    const salary = calculatePersonSalary(entry, pilot, salaryOptions);
    salaryEntries.set(entry.pilotId, salary);
    total = total.add(salary);
    personnelCount++;

    // Categorize by role
    if (isCombatRole(entry.primaryRole)) {
      combatSalaries = combatSalaries.add(salary);
    } else if (isSupportRole(entry.primaryRole)) {
      supportSalaries = supportSalaries.add(salary);
    } else {
      civilianSalaries = civilianSalaries.add(salary);
    }
  }

  return {
    total,
    combatSalaries,
    supportSalaries,
    civilianSalaries,
    personnelCount,
    entries: salaryEntries,
  };
}

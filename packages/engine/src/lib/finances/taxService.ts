/**
 * Tax Service - Tax calculation and monthly overhead costs
 *
 * Provides tax and overhead calculation functions:
 * - calculateTaxes: Calculate taxes on profits (0 if negative/zero profit or useTaxes=false)
 * - calculateProfits: Calculate profits = currentBalance - startingCapital - principal owed
 * - calculateMonthlyOverhead: Calculate overhead = 5% of total salary
 * - calculateFoodAndHousing: Calculate food/housing costs per roster entry (2 tiers: officer, enlisted)
 *
 * Tax formula:
 *   taxes = (profits + taxes paid) × (taxRate / 100) - taxes paid,
 *   never below 0, and 0 when useTaxes=false
 *
 * Overhead formula:
 *   overhead = totalSalary × (overheadPercent / 100)
 *
 * Food/Housing tiers:
 *   - Officer (ADMIN_COMMAND role): 1,260 C-bills/month
 *   - Enlisted: 552 C-bills/month
 *
 * Note: The prisoner tier (348 C-bills/month) is not active because
 * CampaignPilotStatus has no POW value (only Active/Wounded/Critical/MIA/KIA).
 * The constant is retained for when the status enum is extended.
 *
 * NPC domain matrix (finance = PROCESS): NPC roster entries (statblockData present)
 * still incur food/housing costs — all living entries consume resources.
 *
 * @module lib/finances/taxService
 */

import type { ICampaign, ICampaignOptions } from '@/types/campaign/Campaign';
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IPilot } from '@/types/pilot/PilotInterfaces';

import { isRosterPilotSalaryEligible } from '@/lib/campaign/personnel/statusRules';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { Money } from '@/types/campaign/Money';

import { calculateTotalMonthlySalary } from './salaryService';

// =============================================================================
// Food and Housing Costs
// =============================================================================

/**
 * Food and housing cost tiers per person per month
 */
export const FOOD_AND_HOUSING_COSTS = {
  /** Officer (ADMIN_COMMAND role): 1,260 C-bills/month */
  officer: 1260,
  /** Enlisted personnel: 552 C-bills/month */
  enlisted: 552,
  /**
   * Prisoner/Dependent (POW status): 348 C-bills/month.
   * Reserved for when CampaignPilotStatus gains a POW value.
   */
  prisoner: 348,
} as const;

// =============================================================================
// Officer Role Detection
// =============================================================================

/**
 * Roles that qualify as officers for food/housing cost purposes
 */
const OFFICER_ROLES = new Set<CampaignPersonnelRole>([
  CampaignPersonnelRole.ADMIN_COMMAND,
]);

/**
 * Checks if a roster entry is an officer for food/housing cost purposes.
 * Officers are those with ADMIN_COMMAND role (commander/second-in-command).
 *
 * @param entry - The roster entry to check
 * @returns True if entry is an officer
 */
function isOfficer(entry: ICampaignRosterEntry): boolean {
  return OFFICER_ROLES.has(entry.primaryRole);
}

// =============================================================================
// Tax Calculation
// =============================================================================

/**
 * Calculates the tax still due on the campaign's profits.
 *
 * The rate applies to all profit made since the start, before tax. Taxes
 * already in the ledger count as paid, so each profit is taxed once, a loss
 * offsets later profit, and an earlier overpayment lowers later tax.
 *
 * Returns Money.ZERO when taxes are disabled or nothing is due.
 *
 * @param campaign - The campaign to calculate taxes for
 * @returns Tax amount as Money
 *
 * @example
 * // Campaign with 10,000 profit at 10% tax rate
 * calculateTaxes(campaign) // => Money(1000)
 *
 * // Campaign with taxes disabled
 * calculateTaxes(campaignNoTax) // => Money.ZERO
 *
 * // Campaign with negative profit
 * calculateTaxes(campaignLoss) // => Money.ZERO
 */
export function calculateTaxes(campaign: ICampaign): Money {
  // Return zero if taxes are disabled
  if (!campaign.options.useTaxes) {
    return Money.ZERO;
  }

  const paid = campaign.finances.transactions
    .filter((tx) => tx.type === TransactionType.Tax)
    .reduce((sum, tx) => sum.add(tx.amount), Money.ZERO);
  const due = calculateProfits(campaign)
    .add(paid)
    .multiply(campaign.options.taxRate / 100)
    .subtract(paid);

  return due.isPositive() ? due : Money.ZERO;
}

/** Principal still owed on both kinds of loan, without future interest. */
function principalOwed(campaign: ICampaignWithCommand): Money {
  const ledgerLoans = campaign.finances.loans ?? [];
  // A command loan's balance holds principal and interest in a fixed ratio.
  const commandLoans = campaign.loans ?? [];
  return [
    ...ledgerLoans.map((loan) => loan.remainingPrincipal),
    ...commandLoans.map(
      (loan) => new Money(loan.remainingBalance / (1 + loan.interestRate)),
    ),
  ].reduce((sum, owed) => sum.add(owed), Money.ZERO);
}

/**
 * Calculates the profit a campaign has made since it started.
 *
 * Formula: currentBalance - startingCapital - principal still owed on loans.
 * Borrowed money is not profit and repaying it is not a loss; interest is.
 *
 * @param campaign - The campaign to calculate profits for
 * @returns Profit amount as Money (can be negative)
 *
 * @example
 * // Campaign with 50,000 balance and 40,000 starting funds
 * calculateProfits(campaign) // => Money(10000)
 *
 * // Campaign with 30,000 balance and 40,000 starting funds
 * calculateProfits(campaign) // => Money(-10000)
 */
export function calculateProfits(campaign: ICampaign): Money {
  const startingCapital = new Money(campaign.options.startingFunds);
  return campaign.finances.balance
    .subtract(startingCapital)
    .subtract(principalOwed(campaign));
}

/**
 * Calculates the monthly overhead costs for a campaign.
 *
 * Overhead is a percentage of total monthly salary. Pre-join pattern:
 * callers build the pilot lookup once via `buildPilotLookup(vault)` and
 * pass it here alongside roster entries.
 *
 * Formula: totalSalary × (overheadPercent / 100)
 *
 * @param rosterEntries - The campaign roster entries
 * @param pilots - Pre-joined vault pilot map (pilotId → IPilot)
 * @param options - Campaign options
 * @returns Overhead amount as Money
 *
 * @example
 * // Campaign with 100,000 total salary at 5% overhead
 * calculateMonthlyOverhead(entries, pilotsMap, options) // => Money(5000)
 */
export function calculateMonthlyOverhead(
  rosterEntries: readonly ICampaignRosterEntry[],
  pilots: ReadonlyMap<string, IPilot>,
  options: ICampaignOptions,
): Money {
  const salaryBreakdown = calculateTotalMonthlySalary(
    rosterEntries,
    pilots,
    options,
  );
  return salaryBreakdown.total.multiply(options.overheadPercent / 100);
}

/**
 * Calculates the monthly food and housing costs for all campaign roster entries.
 *
 * Costs are tiered by role/status:
 * - Officer (ADMIN_COMMAND role): 1,260 C-bills/month
 * - Enlisted (all other roles): 552 C-bills/month
 *
 * Charged for everyone who draws a salary: not the dead or departed.
 *
 * NPC domain matrix (finance = PROCESS): NPC entries (pilot === null) still
 * incur food/housing costs at the enlisted tier unless they hold ADMIN_COMMAND.
 *
 * @param rosterEntries - The campaign roster entries
 * @param standingMultiplier - What standing on the planet multiplies the bill
 *   by, food included (MekHQ e7adc2c6f Accountant.java:609)
 * @returns Total food and housing cost as Money
 *
 * @example
 * // 1 officer + 5 enlisted
 * calculateFoodAndHousing(entries) // => Money(1260 + 5*552) = Money(4020)
 */
export function calculateFoodAndHousing(
  rosterEntries: readonly ICampaignRosterEntry[],
  standingMultiplier = 1,
): Money {
  let total = 0;

  for (const entry of rosterEntries) {
    if (!isRosterPilotSalaryEligible(entry)) {
      continue;
    }

    // Determine cost tier: officer or enlisted (no prisoner tier — no POW status)
    total += FOOD_AND_HOUSING_COSTS[isOfficer(entry) ? 'officer' : 'enlisted'];
  }

  return new Money(total * standingMultiplier);
}

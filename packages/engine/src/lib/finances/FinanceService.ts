/**
 * FinanceService - Financial operations for campaign management
 *
 * Provides pure functions for managing campaign finances:
 * - recordTransaction: Add a transaction to finances
 * - getBalance: Calculate balance from all transactions
 * - calculateDailyCosts: Compute salary and maintenance totals
 * - processContractPayment: Record payment based on contract outcome
 *
 * All functions are immutable - they return new IFinances objects
 * rather than mutating the input.
 *
 * @module lib/finances/FinanceService
 */

import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IFinances } from '@/types/campaign/IFinances';
import type { IContract } from '@/types/campaign/Mission';
import type { Transaction } from '@/types/campaign/Transaction';

import { getMissionsByStatus } from '@/types/campaign/Campaign';
import { CampaignPilotStatus } from '@/types/campaign/CampaignInterfaces.types';
import { isContractInert } from '@/types/campaign/ContractLifecycleRules';
import { AtBContractType } from '@/types/campaign/contracts/contractTypes';
import {
  isTerminalMissionStatus,
  MissionStatus,
} from '@/types/campaign/enums/MissionStatus';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { getAllUnits } from '@/types/campaign/Force';
import { getTotalPayout, isContract } from '@/types/campaign/Mission';
import { Money } from '@/types/campaign/Money';

import { unitQuietDay } from './maintenanceCost';

// =============================================================================
// Constants
// =============================================================================

/** Default daily salary per person in C-bills */
export const DEFAULT_DAILY_SALARY = 50;

/** Daily maintenance per unit in C-bills where every unit costs the same */
export const DEFAULT_DAILY_MAINTENANCE = 100;

// =============================================================================
// maintenanceToday
// =============================================================================

/** How far a day without a combat contract moves the check cycle. */
const QUIET_PACE = 0.25;

export interface IMaintenanceDay {
  /** Whether units are maintained today at all. */
  readonly runs: boolean;
  /** How much of a day the maintenance check cycle moves on. */
  readonly pace: number;
  /** Whether maintenance is charged today. */
  readonly charged: boolean;
  /** What these units are charged today, in C-bills; 0 when not charged. */
  readonly costOf: (unitIds: readonly string[]) => number;
}

/**
 * The one rule for maintenance on `date`, asked by every charge, forecast and
 * check. MekHQ e7adc2c6f unit/Maintenance.java:301-322 (only Garrison Duty and
 * Retainer are quiet; quiet and idle days move the cycle a quarter), 374-383
 * (which switches apply) and 421-432 (the multipliers, both on the whole cost).
 *
 * We charge daily where MekHQ charges per finished cycle. `unitQuietDay` gives
 * each unit's rate, which is the quiet one, so a combat day, which moves the cycle four times
 * as far, costs four times the combat number: at MekHQ's 0.25 the same as a
 * quiet day. A campaign saved without the number pays the same every day, as
 * before. MekHQ spares large craft the transit number; the flat charge does not
 * know a unit's type and applies it to all.
 */
export function maintenanceToday(
  campaign: ICampaign,
  date: Date = campaign.currentDate,
): IMaintenanceDay {
  const { options, arrivesOn } = campaign;
  const contracts = getMissionsByStatus(campaign, MissionStatus.ACTIVE)
    .filter(isContract)
    .filter(
      (one) =>
        !isContractInert(one) && (!one.endDate || new Date(one.endDate) > date),
    );
  const combat = contracts.some(
    ({ atbContractType: type }) =>
      type !== AtBContractType.GARRISON_DUTY &&
      type !== AtBContractType.RETAINER,
  );
  const inTransit = arrivesOn !== undefined && date < new Date(arrivesOn);
  const onOrOff = contracts.length
    ? options.maintenanceOnContract
    : options.maintenanceOffContract;
  const runs =
    (onOrOff ?? true) && (!inTransit || (options.maintenanceInTransit ?? true));
  const pace = combat ? 1 : QUIET_PACE;
  const charged = runs && options.payForMaintenance;
  const combatNumber = options.combatMaintenanceCostMultiplier;
  const fighting =
    combat && combatNumber !== undefined ? combatNumber / QUIET_PACE : 1;
  const travelling = inTransit
    ? (options.transitMaintenanceCostMultiplier ?? 1)
    : 1;
  // A flat charge is rounded per unit, as it always was; shares of a week are
  // rounded once, on the sum, so small amounts do not drift.
  const flat = (options.maintenanceCostMethod ?? 'flat') === 'flat';
  const costOf = (unitIds: readonly string[]): number => {
    if (!charged) return 0;
    const sum = unitIds.reduce((total, unitId) => {
      const unit = unitQuietDay(campaign, unitId, DEFAULT_DAILY_MAINTENANCE);
      const cost =
        unit.cBills *
        options.maintenanceCostMultiplier *
        fighting *
        (unit.largeCraft ? 1 : travelling);
      return total + (flat ? new Money(cost).amount : cost);
    }, 0);
    return new Money(sum).amount;
  };
  return { runs, pace, charged, costOf };
}

// =============================================================================
// recordTransaction
// =============================================================================

/**
 * Records a transaction in the campaign finances.
 *
 * Adds the transaction to the transactions array and updates the balance.
 * Only Income, Salvage and BattleLossCompensation add money here. LoanDisbursement and ContractPayment
 * would be subtracted, so credit those to the balance directly. The full sign
 * table is TRANSACTION_TYPE_SIGN in fastForward/invariants/ledger.ts.
 *
 * @param finances - Current finances state
 * @param transaction - The transaction to record
 * @returns Updated IFinances with the new transaction and adjusted balance
 *
 * @example
 * const updated = recordTransaction(finances, {
 *   id: 'tx-001',
 *   type: TransactionType.Income,
 *   amount: new Money(50000),
 *   date: new Date(),
 *   description: 'Contract payment',
 * });
 */
export function recordTransaction(
  finances: IFinances,
  transaction: Transaction,
): IFinances {
  const updatedTransactions = [...finances.transactions, transaction];

  // Income adds to balance, all other types subtract
  const isIncome =
    transaction.type === TransactionType.Income ||
    transaction.type === TransactionType.Salvage ||
    transaction.type === TransactionType.BattleLossCompensation;

  const updatedBalance = isIncome
    ? finances.balance.add(transaction.amount)
    : finances.balance.subtract(transaction.amount);

  return {
    transactions: updatedTransactions,
    balance: updatedBalance,
  };
}

// =============================================================================
// getBalance
// =============================================================================

/**
 * Calculates the balance by summing all transactions.
 *
 * Income, Salvage and BattleLossCompensation are positive; all others negative,
 * LoanDisbursement and ContractPayment included (see recordTransaction).
 * This recomputes the balance from scratch rather than trusting the stored value.
 *
 * @param finances - The finances to compute balance for
 * @returns The computed balance as Money
 *
 * @example
 * const balance = getBalance(finances);
 * logger.debug(balance.format()); // "1,000,000 C-bills"
 */
export function getBalance(finances: IFinances): Money {
  return finances.transactions.reduce((balance, transaction) => {
    const isIncome =
      transaction.type === TransactionType.Income ||
      transaction.type === TransactionType.Salvage ||
      transaction.type === TransactionType.BattleLossCompensation;

    return isIncome
      ? balance.add(transaction.amount)
      : balance.subtract(transaction.amount);
  }, Money.ZERO);
}

// =============================================================================
// calculateDailyCosts
// =============================================================================

/**
 * Breakdown of daily costs for a campaign.
 */
export interface DailyCosts {
  /** Total salary costs for the day */
  readonly salaries: Money;
  /** Total maintenance costs for the day */
  readonly maintenance: Money;
  /** Combined total of salaries + maintenance */
  readonly total: Money;
  /** Number of personnel counted for salary */
  readonly personnelCount: number;
  /** Number of units counted for maintenance */
  readonly unitCount: number;
}

/**
 * Calculates the daily costs for a campaign.
 *
 * Computes:
 * - Salary: DEFAULT_DAILY_SALARY * salaryMultiplier per eligible person
 *   (excludes KIA; Active/Wounded/Critical/MIA all incur daily salary)
 * - Maintenance: what maintenanceToday charges for the force's units
 *
 * Respects campaign options:
 * - payForSalaries: if false, salary is zero
 * - payForMaintenance: if false, maintenance is zero
 *
 * Pre-join pattern: callers build the roster entry array once via
 * `useCampaignRosterStore.getState().pilots` and pass it here alongside
 * the campaign (used only for forces/options).
 *
 * @param campaign - The campaign (used for forces/options only)
 * @param rosterEntries - Pre-joined roster entries (replaces campaign.personnel)
 * @returns DailyCosts breakdown
 *
 * @example
 * const costs = calculateDailyCosts(campaign, entries);
 * logger.debug(`Salaries: ${costs.salaries.format()}`);
 * logger.debug(`Maintenance: ${costs.maintenance.format()}`);
 * logger.debug(`Total: ${costs.total.format()}`);
 */
export function calculateDailyCosts(
  campaign: ICampaign,
  rosterEntries: readonly ICampaignRosterEntry[],
): DailyCosts {
  const { options } = campaign;

  // Count eligible personnel (only exclude KIA — Active/Wounded/Critical/MIA all pay)
  const personnelCount = rosterEntries.filter(
    (e) => e.status !== CampaignPilotStatus.KIA,
  ).length;

  // Calculate salary costs
  let salaries = Money.ZERO;
  if (options.payForSalaries && personnelCount > 0) {
    const dailySalaryPerPerson = new Money(
      DEFAULT_DAILY_SALARY * options.salaryMultiplier,
    );
    salaries = dailySalaryPerPerson.multiply(personnelCount);
  }

  // Count units for maintenance
  const rootForce = campaign.forces.get(campaign.rootForceId);
  const unitIds = rootForce ? getAllUnits(rootForce, campaign.forces) : [];
  const unitCount = unitIds.length;

  // Calculate maintenance costs
  let maintenance = Money.ZERO;
  const today = maintenanceToday(campaign);
  if (today.charged && unitCount > 0) {
    maintenance = new Money(today.costOf(unitIds));
  }

  const total = salaries.add(maintenance);

  return {
    salaries,
    maintenance,
    total,
    personnelCount,
    unitCount,
  };
}

// =============================================================================
// processContractPayment
// =============================================================================

/**
 * Processes a contract payment and records it as a transaction.
 *
 * Uses the contract's payment terms and mission status to determine
 * the payout amount via getTotalPayout(). Records the payment as an
 * Income transaction in the finances.
 *
 * Only processes contracts in terminal states (SUCCESS, PARTIAL, FAILED,
 * BREACH). Active or pending contracts return
 * finances unchanged.
 *
 * @param campaign - The campaign (used for current date)
 * @param contract - The contract to process payment for
 * @returns Updated IFinances with the payment transaction
 *
 * @example
 * const updatedFinances = processContractPayment(campaign, completedContract);
 */
export function processContractPayment(
  campaign: ICampaign,
  contract: IContract,
): IFinances {
  // Only process terminal contracts
  if (!isTerminalMissionStatus(contract.status)) {
    return campaign.finances;
  }

  // Calculate payout based on contract outcome
  const payout = getTotalPayout(contract);

  // Don't record zero-amount transactions
  if (payout.isZero()) {
    return campaign.finances;
  }

  // Create payment transaction
  const transaction: Transaction = {
    id: `tx-contract-${contract.id}-${Date.now()}`,
    type: TransactionType.Income,
    amount: payout,
    date: campaign.currentDate,
    description: `Contract payment: ${contract.name} (${contract.status})`,
  };

  return recordTransaction(campaign.finances, transaction);
}

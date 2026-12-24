/**
 * FinanceService - Financial operations for campaign management
 *
 * recordTransaction adds a transaction to campaign finances. It returns a new
 * IFinances object and leaves the input unchanged.
 *
 * @module lib/finances/FinanceService
 */

import type { ICampaign } from '@/types/campaign/Campaign';
import type { IFinances } from '@/types/campaign/IFinances';
import type { Transaction } from '@/types/campaign/Transaction';

import { getMissionsByStatus } from '@/types/campaign/Campaign';
import { isContractInert } from '@/types/campaign/ContractLifecycleRules';
import { AtBContractType } from '@/types/campaign/contracts/contractTypes';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { isContract } from '@/types/campaign/Mission';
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
  /**
   * What these units are charged today, in C-bills; 0 when not charged.
   * `planetShare` is what a planet's cost reduction leaves to pay, which the
   * caller reads from the star map (play's planetaryCostShare); 1 is all.
   */
  readonly costOf: (unitIds: readonly string[], planetShare: number) => number;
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
  const costOf = (unitIds: readonly string[], planetShare: number): number => {
    if (!charged) return 0;
    const sum = unitIds.reduce((total, unitId) => {
      const unit = unitQuietDay(campaign, unitId, DEFAULT_DAILY_MAINTENANCE);
      const cost =
        unit.cBills *
        options.maintenanceCostMultiplier *
        planetShare *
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
 * The one way into the ledger. The amount is rounded to whole C-bills, the
 * smallest amount a player sees, so that the entries add up to the balance.
 * MekHQ keeps the fractions (e7adc2c6f finances/Finances.java:258-262). A
 * balance saved with a fraction loses it with its next entry.
 *
 * Money received adds to the balance, all other types subtract. The full sign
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
  const amount = transaction.amount.rounded();
  const { balance } = finances;
  return {
    ...finances,
    transactions: [...finances.transactions, { ...transaction, amount }],
    balance: (RECEIVED.has(transaction.type)
      ? balance.add(amount)
      : balance.subtract(amount)
    ).rounded(),
  };
}

const RECEIVED: ReadonlySet<TransactionType> = new Set([
  TransactionType.Income,
  TransactionType.Salvage,
  TransactionType.BattleLossCompensation,
  TransactionType.ContractPayment,
  TransactionType.LoanDisbursement,
]);

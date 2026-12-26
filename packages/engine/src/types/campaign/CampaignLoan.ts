/**
 * Campaign Loan
 *
 * The small loan record. Distinct from the amortisation-engine `ILoan`
 * (`./Loan.ts`): `ICampaignLoan` carries flat C-bill scalars and a
 * *daily* repayment so loan repayment can reuse the existing daily-cost
 * pipeline without any new amortisation math.
 *
 * The loan math is fixed at creation time:
 *   `dailyRepayment = principal * (1 + interestRate) / termDays`
 *
 * Loans live on the campaign as an optional `loans` field
 * (`ICampaignCommandExtensions`). Repayment is summed into the daily-cost
 * figure the existing `dailyCostsProcessor` already debits — there is no
 * new repayment engine.
 *
 * @module campaign/CampaignLoan
 */

/** Lifecycle status of a campaign loan. */
export type CampaignLoanStatus = 'active' | 'repaid' | 'defaulted';

/**
 * A campaign loan — a fixed-schedule debt repaid via the daily-cost
 * pipeline. All monetary fields are plain C-bill scalars (not `Money`)
 * so the record survives `JSON.stringify` / `JSON.parse` without a
 * custom reviver, matching the `SerializedFinances` scalar convention.
 */
export interface ICampaignLoan {
  /** Unique identifier. */
  readonly id: string;

  /** C-bills borrowed. */
  readonly principal: number;

  /** Fractional interest rate over the full term, e.g. `0.10` for 10%. */
  readonly interestRate: number;

  /** Loan term in days. */
  readonly termDays: number;

  /** ISO 8601 date the loan was taken. */
  readonly takenOnDate: string;

  /** C-bills still owed (principal + interest, decremented daily). */
  readonly remainingBalance: number;

  /** C-bills repaid per day — fixed at loan creation. */
  readonly dailyRepayment: number;

  /** Lifecycle status. */
  readonly status: CampaignLoanStatus;

  /** C-bills of the company's property pledged for it. Absent on a loan taken without limits. */
  readonly collateral?: number;

  /** The last instalment could not be paid. It is tried again every day. */
  readonly overdue?: boolean;

  /** ISO 8601 campaign date of the default. */
  readonly defaultedOn?: string;

  /** The company defaulted and handed nothing over. */
  readonly collateralRefused?: true;
}

// Loan Math (fixed at creation time)

/**
 * Compute the total amount repayable over the loan term:
 * `principal * (1 + interestRate)`, in whole C-bills.
 *
 * @param principal - C-bills borrowed
 * @param interestRate - fractional rate over the term
 */
export function computeTotalRepayable(
  principal: number,
  interestRate: number,
): number {
  return Math.round(principal * (1 + interestRate));
}

/**
 * Compute the fixed daily repayment for a loan:
 * `principal * (1 + interestRate) / termDays`, up to a whole C-bill, so the last
 * day repays a little less and the loan ends within its term.
 *
 * @param principal - C-bills borrowed
 * @param interestRate - fractional rate over the term
 * @param termDays - loan term in days (must be > 0)
 */
export function computeDailyRepayment(
  principal: number,
  interestRate: number,
  termDays: number,
): number {
  if (termDays <= 0) return 0;
  return Math.ceil(computeTotalRepayable(principal, interestRate) / termDays);
}

/** What an active loan costs today. Older loans were saved with fractions. */
export function loanInstalment(
  loan: Pick<ICampaignLoan, 'remainingBalance' | 'dailyRepayment'>,
): number {
  const due = Math.max(1, Math.round(loan.dailyRepayment));
  return loan.remainingBalance <= due + 0.01 ? loan.remainingBalance : due;
}

/** An instalment is paid in full or not at all. */
export const canPayInstalment = (
  loan: Parameters<typeof loanInstalment>[0],
  funds: number,
): boolean => funds >= loanInstalment(loan);

/**
 * Create a fresh `ICampaignLoan`. The total repayable and the daily
 * repayment are computed once here and never recomputed — repayment is
 * a pure decrement of `remainingBalance` by `dailyRepayment`.
 *
 * @param params - loan creation inputs
 */
export function createCampaignLoan(params: {
  /** Unique id. */
  readonly id: string;
  /** C-bills borrowed. */
  readonly principal: number;
  /** Fractional rate over the term. */
  readonly interestRate: number;
  /** Term in days. */
  readonly termDays: number;
  /** ISO 8601 date taken. */
  readonly takenOnDate: string;
  /** C-bills pledged, when lenders ask for it. */
  readonly collateral?: number;
}): ICampaignLoan {
  const total = computeTotalRepayable(params.principal, params.interestRate);
  const dailyRepayment = computeDailyRepayment(
    params.principal,
    params.interestRate,
    params.termDays,
  );

  return {
    id: params.id,
    principal: params.principal,
    interestRate: params.interestRate,
    termDays: params.termDays,
    takenOnDate: params.takenOnDate,
    remainingBalance: total,
    dailyRepayment,
    status: 'active',
    ...(params.collateral !== undefined && { collateral: params.collateral }),
  };
}

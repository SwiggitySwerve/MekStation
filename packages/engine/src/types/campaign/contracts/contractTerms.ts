/** The negotiable terms saved with a contract. Rules: play `contractTerms.ts`. */

export const CONTRACT_TERMS = [
  'pay',
  'support',
  'transport',
  'salvage',
  'command',
] as const;

export type ContractTerm = (typeof CONTRACT_TERMS)[number];

/** The shares of a contract that a campaign option can scale. */
export type ScaledContractShare =
  | 'support'
  | 'battleLoss'
  | 'transport'
  | 'salvage';

/** The step, 1 to 17, each term stands on. */
export type IContractTermSteps = Readonly<Record<ContractTerm, number>>;

export interface IContractTerms {
  /** Where the employer stands: its first offer, or what haggling made of it. */
  readonly offered: IContractTermSteps;
  /** What the company settled on; the same until it bargains. */
  readonly agreed: IContractTermSteps;
  /** Base pay in C-bills at full pay, which `agreed.pay` takes a share of. */
  readonly fullPay: number;
  /**
   * The terms the employer holds as non-negotiable: neither raised nor
   * lowered. Offers saved earlier have none.
   */
  readonly locked?: readonly ContractTerm[];
  /** The campaign's multipliers when the offer was made; one left out is 1. */
  readonly multipliers?: Readonly<Partial<Record<ScaledContractShare, number>>>;
  /**
   * Only on an offer made under the option Real Journey Costs: what the
   * employer pays for the journey at signing on the best transport terms, in
   * whole C-bills. Without it the travel price of before counts.
   */
  readonly journeyPay?: number;
  /** The one haggling attempt, once it is spent. */
  readonly haggle?: IContractHaggle;
}

export interface IContractHaggle {
  readonly negotiator: string;
  /** What was asked for: better terms when absent, else fewer locked ones. */
  readonly kind?: 'exception';
  /** Steps won, or lost when negative. */
  readonly margin: number;
  /** The terms that moved, one entry for each step, or were freed or locked. */
  readonly moved: readonly ContractTerm[];
}

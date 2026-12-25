/**
 * Money the employer offers for a wreck, until the player takes it or keeps
 * the wreck. Owner of the rule: contracts/battleLossCompensation.ts.
 */
export interface IBattleLossOffer {
  readonly matchId: string;
  readonly contractId: string;
  readonly unitId: string;
  readonly unitName: string;
  /** Whole C-bills. */
  readonly amount: number;
}

/** Take the employer's money, or keep the wreck. */
export type BattleLossChoice = 'money' | 'wreck';

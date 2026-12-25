/**
 * The campaign's five contract multipliers (MekHQ e7adc2c,
 * AbstractContract.java:1104-1162). A new offer multiplies pay into `fullPay`
 * and saves the other four with its terms. Pay and transport keep what the
 * offer had; support, battle loss and salvage are read from the campaign again
 * when used (`termsUnderOptions`). Bargaining stays on the steps, as in
 * NegotiationStepMath.java:75-78.
 */
import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';
import type {
  IContractTerms,
  ScaledContractShare,
} from '@/types/campaign/contracts/contractTerms';

import { Money } from '@/types/campaign/Money';

/** A new offer's terms under the campaign's options. An option left out is 1. */
export function withContractPayOptions(
  options: Partial<ICampaignOptions>,
  terms: IContractTerms,
): IContractTerms {
  const pay = options.contractBasePayMultiplier ?? 1;
  const multipliers = Object.fromEntries(
    Object.entries({
      support: options.contractSupportMultiplier,
      battleLoss: options.contractBattleLossMultiplier,
      transport: options.contractTransportMultiplier,
      salvage: options.contractSalvageMultiplier,
    }).filter(([, value]) => value !== undefined && value !== 1),
  );
  return {
    ...terms,
    // Whole C-bills; at 1 the amount is left exactly as it was.
    ...(pay !== 1 && {
      fullPay: new Money(Math.round(terms.fullPay * pay)).amount,
    }),
    ...(Object.keys(multipliers).length > 0 && { multipliers }),
  };
}

/**
 * A contract's terms with support, battle loss and salvage under the campaign's
 * options of today, so a change counts for running contracts. MekHQ reads the
 * current option each time it uses one (AbstractContract.java:1133-1143,
 * ContractSupportPayments.java:216, ResolveScenarioTracker.java:2202,
 * SalvageSettlement.java:110). Its pay
 * and transport pay are amounts saved when the contract is made
 * (AbstractContractDeterminationPay.java:100-110), so those keep the offer's.
 */
export const termsUnderOptions = (
  options: Partial<ICampaignOptions>,
  terms: IContractTerms,
): IContractTerms => ({
  ...terms,
  multipliers: {
    ...terms.multipliers,
    support: options.contractSupportMultiplier ?? 1,
    battleLoss: options.contractBattleLossMultiplier ?? 1,
    salvage: options.contractSalvageMultiplier ?? 1,
  },
});

/** A step's share under the terms' multiplier, never more than the whole. */
export const scaledShare = (
  terms: Pick<IContractTerms, 'multipliers'> | undefined,
  term: ScaledContractShare,
  share: number,
): number => Math.min(1, share * (terms?.multipliers?.[term] ?? 1));

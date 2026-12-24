/**
 * The campaign's five contract multipliers (MekHQ e7adc2c,
 * AbstractContract.java:1104-1162). An offer takes them once, when it is made,
 * and keeps them: MekHQ reads the current option for support, battle loss and
 * salvage, we do not. Pay is multiplied into `fullPay`; the other four are
 * saved with the terms and scale what a step is worth. Bargaining stays on the
 * steps, as in NegotiationStepMath.java:75-78.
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

/** A step's share under the offer's multiplier, never more than the whole. */
export const scaledShare = (
  terms: Pick<IContractTerms, 'multipliers'> | undefined,
  term: ScaledContractShare,
  share: number,
): number => Math.min(1, share * (terms?.multipliers?.[term] ?? 1));

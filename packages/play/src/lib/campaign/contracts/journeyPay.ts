/**
 * The employer's money for the journey, under the option Real Journey Costs:
 * a rate for each jump, paid once when the contract is signed, whatever the
 * journey costs. After MekHQ e7adc2c AbstractContractDeterminationPay.java
 * :190-216 (getTransportPay) and ContractAcceptance.java:116-124.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IContractTerms } from '@/types/campaign/contracts/contractTerms';
import type { IContract } from '@/types/campaign/Mission';

import { recordTransaction } from '@/lib/finances/FinanceService';
import { starMap } from '@/lib/starmap/starMap';
import { companyRoute } from '@/lib/starmap/systemAccess';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { Money } from '@/types/campaign/Money';
import { HiringHallLevel } from '@/types/starmap/StarSystem';

import { companyScale } from './companyScale';
import { scaledShare } from './contractPayOptions';
import { termShare } from './contractTerms';

/** A support point; MekHQ rounds this pay to whole ones. */
const POINT = 10_000;
/** 50 points a jump, times the company's scale. */
const A_JUMP = 50 * POINT;
/** From a hiring hall the employer pays for the way back too. */
const FROM_HIRING_HALL = 2;

/**
 * What `offer`'s employer pays for the journey on the best transport terms, in
 * whole C-bills, as things stand today; 0 without a jump. Needs the star map
 * (loadStarMap) and the Battle Values (loadCompanyBattleValues).
 */
export function fullJourneyPay(campaign: ICampaign, offer: IContract): number {
  const map = starMap();
  const target = map.resolveId(offer.systemId);
  if (target === undefined) return 0;
  // The way as it is once signed: a circuit lent, the system open.
  const missions = new Map(campaign.missions).set(offer.id, {
    ...offer,
    status: MissionStatus.ACTIVE,
  });
  const { route } = companyRoute({ ...campaign, missions }, target);
  const jumps = Math.max(0, (route?.length ?? 1) - 1);
  const here = campaign.currentSystemId ?? 'terra';
  return (
    A_JUMP *
    companyScale(campaign) *
    jumps *
    (map.hiringHallOn(here, campaign.currentDate) !== HiringHallLevel.NONE
      ? FROM_HIRING_HALL
      : 1)
  );
}

/** What the employer pays at signing on the terms agreed, in whole C-bills. */
export function journeyPayAtSigning(terms: IContractTerms | undefined): number {
  if (!terms?.journeyPay) return 0;
  const share = scaledShare(
    terms,
    'transport',
    termShare('transport', terms.agreed.transport),
  );
  return Math.round((terms.journeyPay * share) / POINT) * POINT;
}

/** The company's books once the employer of `contract` has paid at signing. */
export function withJourneyPay(
  { finances, currentDate }: Pick<ICampaign, 'finances' | 'currentDate'>,
  contract: IContract,
): ICampaign['finances'] {
  const pay = journeyPayAtSigning(contract.terms);
  const id = `tx-journey-pay-${contract.id}`;
  if (!pay || finances.transactions.some((entry) => entry.id === id))
    return finances;
  return recordTransaction(finances, {
    id,
    type: TransactionType.ContractPayment,
    amount: new Money(pay),
    date: currentDate,
    description: `Journey money at the signing of ${contract.name}`,
  });
}

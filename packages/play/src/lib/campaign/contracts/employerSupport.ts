/**
 * What the employer of a running contract pays towards the company's costs.
 * Costs belong to the whole company, so the most generous running contract
 * counts (MekHQ ContractSupportPayments.getStraightSupportContract, e7adc2c).
 * The employer's part is taken off the price: a cancelled order can only give
 * back what the company paid.
 */
import type { ICampaign } from '@/types/campaign/Campaign';

import { starMap } from '@/lib/starmap/starMap';

import {
  selectActiveContracts,
  selectSignedContracts,
} from '../campaignCommandSelectors';
import { partIdFor } from '../partIdentity';
import { partsNeeded } from '../repair/partsNeeded';
import {
  supplyKindOf,
  supplyPrice,
  unitPartOrder,
} from '../repair/supplyPrice';
import { scaledShare, termsUnderOptions } from './contractPayOptions';
import { termShare } from './contractTerms';

function bestShare(
  options: ICampaign['options'],
  contracts: ReturnType<typeof selectActiveContracts>,
  term: 'support' | 'transport',
): number {
  return Math.max(
    0,
    ...contracts.map(({ terms }) =>
      terms
        ? scaledShare(
            termsUnderOptions(options, terms),
            term,
            termShare(term, terms.agreed[term]),
          )
        : 0,
    ),
  );
}

/** The share of repair parts an employer pays, 0 to 1. */
export const repairSupportShare = (campaign: ICampaign): number =>
  bestShare(campaign.options, selectActiveContracts(campaign), 'support');

/**
 * What the company pays for `quantity` of a part. The employer shares the cost
 * of parts an open repair lacks, never of spares.
 */
export function companyPartPrice(
  campaign: ICampaign,
  part: string,
  quantity: number,
): number {
  const partId = partIdFor(part);
  const { unit, listed } = unitPartOrder(campaign, partId);
  const price = supplyPrice(
    campaign.options,
    supplyKindOf(partId),
    partId,
    quantity,
    unit,
    listed,
  );
  const share = repairSupportShare(campaign);
  if (!share || !(price > 0)) return price;
  const lacking =
    partsNeeded(
      campaign.repairQueue,
      campaign.partsInventory,
      campaign.shoppingList,
      [],
      campaign.options.compatibleAmmunition,
    ).find((need) => need.partId === partId)?.quantity ?? 0;
  const covered = Math.min(1, lacking / quantity);
  return Math.round(price * (1 - share * covered));
}

/**
 * The share of a journey to `systemId` paid by an employer there, 0 to 1.
 * Needs the star map (loadStarMap).
 */
export function transportShareTo(
  campaign: ICampaign,
  systemId: string,
): number {
  return bestShare(
    campaign.options,
    selectSignedContracts(campaign).filter(
      (contract) => starMap().resolveId(contract.systemId) === systemId,
    ),
    'transport',
  );
}

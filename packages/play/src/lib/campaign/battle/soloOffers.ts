import type { IContract } from '@/types/campaign/Mission';
/**
 * Use the contract market's own terms. Publishing the same selection twice
 * at one campaign head must show the same offers and the same identities.
 */
import type { SerializedCampaignBody } from '@/types/campaign/SerializedCampaign';
import type { ISoloOffer } from '@/types/campaign/SoloOperations';

import { calculateTotalPayout } from '@/types/campaign/PaymentTerms';
import { hashState } from '@/utils/events/hashUtils';

import { generateAtBContracts } from '../contractMarket';
import { deserializeRosterEntry } from '../persistence/rosterEntry';
import { deserializeCampaignBody } from '../persistence/serializeCampaign';
import { resolveSalvagePercent } from '../salvage/salvageEngine.allocation';
import { createDailyRandom } from '../utils/campaignRng';

export function soloContracts(
  body: SerializedCampaignBody,
): readonly IContract[] {
  const campaign = deserializeCampaignBody(body);
  const round = body.rosterProjection?.missionCount ?? 0;
  const stream = 'solo-contracts:' + round;
  const random = createDailyRandom(campaign, campaign.currentDate, stream);
  return generateAtBContracts(
    campaign,
    3,
    undefined,
    undefined,
    random,
    String,
    // The server has no pilot vault: each entry's own record sets its pay.
    {
      entries: (body.rosterProjection?.pilots ?? []).map(
        deserializeRosterEntry,
      ),
      pilots: new Map(),
    },
  ).map((contract) => ({
    ...contract,
    id:
      'contract-' +
      hashState([
        body.id,
        body.currentDate,
        stream,
        // The place in the list, then all the player is shown: a desk that
        // shows other terms names an offer that is not there any more.
        describeSoloOffer(contract),
      ]).slice(0, 32),
  }));
}
export function describeSoloOffer(contract: IContract): ISoloOffer {
  const terms = contract.paymentTerms;
  return {
    id: contract.id,
    name: contract.name,
    employer: contract.employerId,
    target: contract.targetId,
    system: contract.systemId,
    salvagePercent: resolveSalvagePercent(contract),
    victory: calculateTotalPayout(terms, 'success').amount,
    draw: calculateTotalPayout(terms, 'partial').amount,
    defeat: calculateTotalPayout(terms, 'failure').amount,
  };
}

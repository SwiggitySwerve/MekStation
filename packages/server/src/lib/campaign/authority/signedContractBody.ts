/**
 * A saved campaign body once one of its contract offers is signed. Both ways
 * a server signs go through here: the command route, and a live co-op host's
 * command, whose journal entry names the contract but does not hold it.
 */

import type { IContract } from '@/types/campaign/Mission';
import type { SerializedCampaignBody } from '@/types/campaign/SerializedCampaign';

import { signedContract } from '@/lib/campaign/contracts/contractArrival';
import { withJourneyPay } from '@/lib/campaign/contracts/journeyPay';
import { standingsAfterAccept } from '@/lib/campaign/factionStanding/contractStanding';
import {
  deserializeCampaignBody,
  serializeFinances,
} from '@/lib/campaign/persistence/serializeCampaign';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';

/** The saved standings once `offer` is signed; nothing without a clock. */
function standingsPatch(
  body: SerializedCampaignBody,
  offer: IContract,
): Pick<Partial<SerializedCampaignBody>, 'factionStandings'> {
  const { currentDate, factionStandings, options } =
    body as Partial<SerializedCampaignBody>;
  const date = new Date(currentDate ?? '');
  if (Number.isNaN(date.getTime()) || !options) return {};
  const next = standingsAfterAccept(
    { factionStandings: factionStandings ?? {}, options },
    offer,
    date,
  );
  return next === undefined ? {} : { factionStandings: next };
}

/**
 * `body` with `offer`, as the saved market holds it, moved to the missions:
 * the stored offer plus what signing adds, which is `status: ACTIVE`, the
 * contract rules, the dates from the company's arrival and the employer's money
 * for the journey, as the browser's
 * `acceptContractOffer` does. The market
 * keeps everything else, `declinedOfferIds` included. A mission already saved
 * under the id is replaced, because the missions are a Map's entries.
 */
export function bodyWithSignedContract(
  body: SerializedCampaignBody,
  offer: IContract,
): SerializedCampaignBody {
  const campaign = deserializeCampaignBody(body);
  const signed: IContract = {
    ...signedContract(campaign, offer),
    status: MissionStatus.ACTIVE,
  };
  const finances = withJourneyPay(campaign, signed);
  return {
    ...body,
    ...(finances !== campaign.finances && {
      finances: serializeFinances(finances),
    }),
    missions: [
      ...(body.missions ?? []).filter(([id]) => id !== offer.id),
      [offer.id, signed],
    ],
    ...(body.contractMarket && {
      contractMarket: {
        ...body.contractMarket,
        offers: body.contractMarket.offers.filter(({ id }) => id !== offer.id),
      },
    }),
    ...standingsPatch(body, offer),
  };
}

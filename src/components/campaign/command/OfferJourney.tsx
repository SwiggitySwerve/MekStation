/** What the journey to an offer costs, on its card and while bargaining. */
import React, { useEffect, useMemo } from 'react';

import type { ICampaign } from '@/types/campaign/Campaign';
import type { IContract } from '@/types/campaign/Mission';

import { CampaignFactList } from '@/components/campaign/CampaignFactList';
import { useStarMap } from '@/components/campaign/useStarMap';
import { Notice } from '@/components/ui';
import { offerJourney } from '@/lib/campaign/contracts/offerJourney';
import { loadPilotVaultForDays } from '@/lib/campaign/processors/pilotVaultReadiness';
import { campaignDayStores } from '@/stores/campaign/campaignDayStores';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { usePilotSelector } from '@/stores/usePilotStore';
import { Money } from '@/types/campaign/Money';

interface OfferJourneyProps {
  readonly campaign: ICampaign;
  readonly offer: IContract;
}

/** Only for an offer made under Real Journey Costs. */
export function OfferJourney(
  props: OfferJourneyProps,
): React.ReactElement | null {
  return props.offer.terms?.journeyPay === undefined ? null : (
    <Journey {...props} />
  );
}

function Journey({
  campaign,
  offer,
}: OfferJourneyProps): React.ReactElement | null {
  const { map } = useStarMap();
  const roster = useCampaignRosterStore();
  // The bills on the way rest on the pilots' records.
  const vault = usePilotSelector((state) => state);
  useEffect(() => {
    void loadPilotVaultForDays(campaign, campaignDayStores);
  }, [campaign]);
  const journey = useMemo(
    () =>
      typeof map === 'string'
        ? undefined
        : offerJourney(campaign, offer, {
            ...campaignDayStores,
            roster: { getState: () => roster },
            vault: { ...campaignDayStores.vault, getState: () => vault },
          }),
    [map, campaign, offer, roster, vault],
  );
  if (!journey) return null;
  const { price, pay, lowestFunds } = journey;
  return (
    <div className="mt-2" data-testid={`offer-journey-${offer.id}`}>
      <CampaignFactList
        className="max-w-md"
        facts={[
          { label: 'Journey There', value: price.format() },
          { label: 'Employer Pays at Signing', value: new Money(pay).format() },
          { label: 'Lowest Cash on the Way', value: lowestFunds.format() },
        ]}
      />
      <Notice tone="warning" className="mt-2">
        {lowestFunds.isNegative()
          ? 'Your cash does not cover the way there. You would arrive in debt.'
          : undefined}
      </Notice>
    </div>
  );
}

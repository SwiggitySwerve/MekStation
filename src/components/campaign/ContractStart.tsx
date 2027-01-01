/** How far a contract is and when it starts, on its offer and its card. */
import Link from 'next/link';
import React from 'react';

import type { ICampaign } from '@/types/campaign/Campaign';
import type { IContract } from '@/types/campaign/Mission';

import { useStarMap } from '@/components/campaign/useStarMap';
import {
  addCampaignDays,
  formatCampaignDate,
} from '@/lib/campaign/campaignCalendar';
import { wayToContract } from '@/lib/campaign/contracts/contractArrival';
import { isInTransit } from '@/lib/campaign/isInTransit';
import { systemNameOn } from '@/lib/starmap/starMap';
import { plural } from '@/utils/formatting/plural';

interface ContractStartProps {
  readonly campaign: ICampaign;
  readonly contract: IContract;
}

const TEXT = 'text-text-theme-secondary mt-1 text-xs';

/** On an offer: the journey, and the day the contract would start. */
export function OfferStart({
  campaign,
  contract,
}: ContractStartProps): React.ReactElement | null {
  const { map } = useStarMap();
  if (typeof map === 'string') return null;
  const { days, unreachable } = wayToContract(campaign, contract);
  const start = formatCampaignDate(addCampaignDays(campaign.currentDate, days));
  const world = systemNameOn(contract.systemId, campaign.currentDate);
  return (
    <p className={TEXT} data-testid={`offer-start-${contract.id}`}>
      {unreachable
        ? `No JumpShip can reach ${world} now. The contract starts only when the company gets there.`
        : days === 0
          ? 'No travel, starts the day you sign'
          : `${plural(days, 'day')} of travel, starts ${start}`}
    </p>
  );
}

/** On the card of a signed contract that has not started. */
export function WaitingContractStart({
  campaign,
  contract,
}: ContractStartProps): React.ReactElement {
  const { map } = useStarMap();
  const { currentDate, arrivesOn } = campaign;
  const start = formatCampaignDate(new Date(contract.startDate ?? currentDate));
  const way =
    typeof map === 'string' ? undefined : wayToContract(campaign, contract);
  const isTravelling = isInTransit(arrivesOn, currentDate);
  const world = systemNameOn(contract.systemId, currentDate);
  return (
    <div className="mb-2" data-testid={`contract-start-${contract.id}`}>
      <p className="text-text-theme-primary text-xs">
        Starts on {start}. Until then there are no battles and no pay.
      </p>
      {way && (
        <p className={TEXT}>
          {way.unreachable
            ? `No JumpShip can reach ${world} now, so the start will move.`
            : way.days === 0
              ? `Your company is at ${world}.`
              : `${world} is ${plural(way.days, 'day')} of travel away. Leave today and you arrive on ${formatCampaignDate(addCampaignDays(currentDate, way.days))}. If you leave too late, the start moves to the day you can be there.`}
        </p>
      )}
      {way && way.days > 0 && !way.unreachable && !isTravelling && (
        <Link
          prefetch={false}
          href={`/gameplay/campaigns/${encodeURIComponent(campaign.id)}/starmap`}
          className="inline-flex items-center text-xs text-sky-400 hover:text-sky-200 pointer-coarse:min-h-11"
        >
          Open the Star Map
        </Link>
      )}
    </div>
  );
}

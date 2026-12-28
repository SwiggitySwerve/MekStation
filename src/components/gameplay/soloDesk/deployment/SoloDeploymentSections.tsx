/**
 * Shared piece of the solo deployment panel: the offered contract terms, shown
 * exactly as the server supplied them.
 */
import type { ComponentProps, ReactElement } from 'react';

import type { ISoloOffer } from '@/types/campaign/SoloOperations';

import { CampaignFactList } from '@/components/campaign/CampaignFactList';
import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { formatCBills } from '@/types/campaign/Money';

/**
 * The offered pay. `chosen` drops the name, employer, target and system, which
 * the chosen contract already shows beside these terms.
 */
export function OfferTerms({
  offer,
  chosen = false,
}: {
  readonly offer: ISoloOffer;
  readonly chosen?: boolean;
}): ReactElement {
  const rows: ComponentProps<typeof CampaignFactList>['facts'] = [
    ...(chosen
      ? []
      : [
          { label: 'Employer', value: offer.employer },
          { label: 'Target', value: offer.target },
          { label: 'System', value: offer.system },
        ]),
    { label: 'Victory pays', value: formatCBills(offer.victory) },
    { label: 'Draw pays', value: formatCBills(offer.draw) },
    { label: 'Defeat pays', value: formatCBills(offer.defeat) },
    { label: 'Salvage share', value: `${offer.salvagePercent}%` },
    ...(offer.airSupport
      ? [{ label: 'Enemy Aircraft', value: 'Fighters seen nearby' }]
      : []),
  ];
  return (
    <CampaignPanel
      level={3}
      title="Offered Terms"
      note={chosen ? undefined : offer.name}
      // Beside the contracts on a wide screen: the column divides already.
      className={chosen ? 'md:border-t-0 md:pt-0' : ''}
    >
      <CampaignFactList facts={rows} />
    </CampaignPanel>
  );
}

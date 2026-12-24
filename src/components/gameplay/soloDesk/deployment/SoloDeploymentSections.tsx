/**
 * Shared pieces of the solo deployment panel: the box class and the offered
 * contract terms, shown exactly as the server supplied them.
 */
import type { ComponentProps, ReactElement } from 'react';

import type { ISoloOffer } from '@/types/campaign/SoloOperations';

import { CampaignFactList } from '@/components/campaign/CampaignFactList';
import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { formatCostFull } from '@/utils/formatting/gameValueFormatters';

export { panelClass } from '../../soloUnitDisplay';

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
    { label: 'Victory pays', value: formatCostFull(offer.victory) },
    { label: 'Draw pays', value: formatCostFull(offer.draw) },
    { label: 'Defeat pays', value: formatCostFull(offer.defeat) },
    { label: 'Salvage share', value: `${offer.salvagePercent}%` },
  ];
  return (
    <CampaignPanel
      level={3}
      title="Offered Terms"
      note={chosen ? undefined : offer.name}
    >
      <CampaignFactList facts={rows} />
    </CampaignPanel>
  );
}

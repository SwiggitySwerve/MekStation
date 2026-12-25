import { useStore } from 'zustand';

import { Notice } from '@/components/ui';
import { encounterAllies } from '@/lib/campaign/contracts/contractBattles';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';

/** Names the employer's units in the contract battle about to be fought. */
export function EncounterAllies({
  campaignId,
  encounterId,
}: {
  readonly campaignId: string | null | undefined;
  readonly encounterId: string;
}): React.ReactElement | null {
  const campaign = useStore(useCampaignStore(), (state) => state.campaign);
  const allies =
    campaign && campaign.id === campaignId
      ? encounterAllies(campaign, encounterId)
      : [];
  if (allies.length === 0) return null;
  return (
    <Notice tone="info" className="mb-6" data-testid="encounter-allies">
      {`Your employer sends ${allies.map(({ name }) => name).join(' and ')} to fight on your side, played by the computer. The strengths on this page do not count ${allies.length > 1 ? 'them' : 'it'}.`}
    </Notice>
  );
}

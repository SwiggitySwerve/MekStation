/** Brings the crews of an older campaign up to date after a load. */
import { withSeatTrades } from '@/lib/campaign/personnel/crewTrade';

import { getCampaignStoreForRoster } from './campaignStoreAccessor';
import { useCampaignRosterStore } from './useCampaignRosterStore';

/**
 * Gives seated people of the old default trade that of their unit, as named
 * by the limits the load has just checked. True when somebody changed. A
 * co-op guest holds a replica; its host changes it.
 */
export function updateSeatTrades(): boolean {
  const campaign = getCampaignStoreForRoster()?.getState().campaign;
  const { campaignId, units, pilots } = useCampaignRosterStore.getState();
  if (
    !campaign ||
    campaign.id !== campaignId ||
    campaign.coopSession?.mode === 'guest'
  )
    return false;
  const next = withSeatTrades(
    units,
    pilots,
    (unit) => campaign.unitMaxStates?.[unit.unitId]?.crewRole,
  );
  if (next === pilots) return false;
  useCampaignRosterStore.setState({ pilots: [...next] });
  return true;
}

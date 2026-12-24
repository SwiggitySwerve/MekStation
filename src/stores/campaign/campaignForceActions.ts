/** What the campaign's host changes about its forces. */
import type { ICampaign } from '@/types/campaign/Campaign';

import { withNewForce, withUnitInForce } from '@/lib/campaign/campaignForces';
import { generateUUID } from '@/utils/uuid';

import { useCampaignPersistenceStore } from './useCampaignPersistenceStore';
import { useCampaignStore as getCampaignStore } from './useCampaignStore';

/**
 * Saves a change to the forces. Resolves to null once it stands, or to the
 * reason it does not. A co-op save the server refuses puts the forces back.
 */
async function changeForces(
  change: (campaign: ICampaign) => ICampaign['forces'] | string,
): Promise<string | null> {
  const store = getCampaignStore();
  const { campaign, dayAdvanceInFlight, forcesStore } = store.getState();
  if (!campaign) return 'No campaign loaded.';
  if (campaign.coopSession?.mode === 'guest')
    return 'Only the host can change this.';
  if (dayAdvanceInFlight)
    return 'Wait for the campaign clock to finish advancing.';
  const forces = change(campaign);
  if (typeof forces === 'string') return forces;

  const show = (next: ICampaign['forces']): void => {
    if (store.getState().forcesStore !== forcesStore) return;
    forcesStore?.setState({ forces: new Map(next) });
  };
  // A save reads the forces from their own store, so that one changes first.
  show(forces);
  await store.getState().updateCampaign({ forces });
  const now = store.getState().campaign;
  if (now?.id !== campaign.id) return null;
  if (now === campaign) {
    show(campaign.forces);
    return 'The change was not saved. Try again.';
  }
  if (!campaign.coopSession) useCampaignPersistenceStore.getState().markDirty();
  return null;
}

export function addForce(name: string): Promise<string | null> {
  return changeForces((campaign) =>
    withNewForce(campaign, {
      id: `force-${generateUUID()}`,
      name,
      at: new Date().toISOString(),
    }),
  );
}

export function moveUnitToForce(
  unitId: string,
  forceId: string,
): Promise<string | null> {
  return changeForces((campaign) =>
    withUnitInForce(campaign, {
      unitId,
      forceId,
      at: new Date().toISOString(),
    }),
  );
}

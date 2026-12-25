/**
 * What the player's own changes to people do to a chosen force commander. Days
 * have their own step (`lapsedCommanderProcessor`), so nothing happens while
 * one is being advanced.
 */
import type { IPilot } from '@/types/pilot';

import {
  type ICommandRoster,
  withoutLapsedCommanders,
} from '@/lib/campaign/campaignForces';
import { usePilotStore } from '@/stores/usePilotStore';

import { getCampaignStoreForRoster } from './campaignStoreAccessor';

/** Forget a chosen commander who is no longer eligible on the roster `now`. */
export function forgetLapsedCommanders(
  now: Pick<ICommandRoster, 'units' | 'pilots'> & {
    readonly campaignId: string | null;
  },
): void {
  const store = getCampaignStoreForRoster()?.getState();
  const campaign = store?.campaign;
  if (
    !store ||
    !campaign ||
    campaign.id !== now.campaignId ||
    campaign.coopSession?.mode === 'guest' ||
    store.dayAdvanceInFlight
  )
    return;
  const forcesStore = store.getForcesStore?.();
  const held = forcesStore?.getState().forces ?? campaign.forces;
  const vaultPilot = (id: string): IPilot | null =>
    usePilotStore.getState().pilots.find((pilot) => pilot.id === id) ?? null;
  const forces = withoutLapsedCommanders(
    held,
    { units: now.units, pilots: now.pilots, vaultPilot },
    new Date().toISOString(),
  );
  if (forces === held) return;
  // A save reads the forces from their own store, so that one changes too.
  forcesStore?.setState({ forces: new Map(forces) });
  store.updateCampaign({ forces: new Map(forces) });
}

/**
 * How a co-op campaign page takes what the host's stream says, and how a
 * guest's page reads the host's saved record without losing any of it.
 */

import type { ICampaignAuthoritativeState } from '@/types/campaign/CampaignSync';

import { projectAuthoritativeStateOntoCampaign } from '@/lib/campaign/coop/campaignMirrorProjection';
import { useCampaignMirrorStore } from '@/lib/p2p/campaignMirrorStore';
import { oneAtATime } from '@/utils/oneAtATime';

import { installProjectedServerCampaign } from './campaignStoreAccessor';
import { useCampaignPersistenceStore } from './useCampaignPersistenceStore';
import { useCampaignStore as getCampaignStore } from './useCampaignStore';

/**
 * Projects authoritative state onto the campaign store through the pure
 * function every viewer uses (design D9): the host's view is a grant
 * property, not a hosting property, so it has no host-specific path.
 *
 * `serverState` installs the projection as server state rather than an
 * edit, so it does not mark the record dirty (2.3.45): a baseline or
 * checkpoint the server sent is not something the host has to save, and a
 * dirty flag here made the host's next day advance save first, publishing
 * a checkpoint the guests had not acknowledged when the advance arrived.
 */
export function projectStateOntoCampaignStore(
  store: ReturnType<typeof getCampaignStore>,
  campaignId: string,
  state: ICampaignAuthoritativeState | null,
  serverState = false,
): void {
  const projected = projectAuthoritativeStateOntoCampaign(
    store.getState().campaign,
    campaignId,
    state,
  );
  if (!projected) return;
  if (serverState) installProjectedServerCampaign(store, projected);
  else store.setState({ campaign: projected });
}

/**
 * One read of the host's saved record. A state that arrives during
 * the read is newer than the answer, which replaces the whole campaign, so it
 * is put back on top. A state from before the read is not: a guest from whom a
 * private act was withheld is sent no later one, and the record is newer.
 */
async function readOnce(
  campaignId: string,
  signal: AbortSignal,
): Promise<void> {
  const before = useCampaignMirrorStore.getState().campaign;
  await useCampaignPersistenceStore.getState().loadCampaign(campaignId, signal);
  const { campaign: after } = useCampaignMirrorStore.getState();
  if (after !== before)
    projectStateOntoCampaignStore(getCampaignStore(), campaignId, after);
}

/** One reader for each campaign, so that all of the page shares it. */
const readers = new Map<string, () => Promise<void>>();

/**
 * Read the host's saved record again for a guest, one read at a time: an older
 * answer that came last would put the older campaign back. No other read
 * follows it once the player has opened another campaign.
 */
export function readGuestCampaignAgain(campaignId: string): Promise<void> {
  const reader =
    readers.get(campaignId) ??
    oneAtATime(
      (signal) => readOnce(campaignId, signal),
      () => getCampaignStore().getState().campaign?.id === campaignId,
    );
  readers.set(campaignId, reader);
  return reader();
}

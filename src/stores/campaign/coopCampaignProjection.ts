/**
 * How a co-op campaign page takes what the host's stream says, and how a
 * guest's page reads the host's saved record without losing any of it.
 */

import type { ICampaignAuthoritativeState } from '@/types/campaign/CampaignSync';

import { projectAuthoritativeStateOntoCampaign } from '@/lib/campaign/coop/campaignMirrorProjection';
import { useCampaignMirrorStore } from '@/lib/p2p/campaignMirrorStore';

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

/** A read without an answer must not hold up the ones after it for good. */
const READ_TIMEOUT_MS = 15_000;

/** The guest reads under way, by campaign; `again` when one was asked for since. */
const reading = new Map<string, { again: boolean; done: Promise<void> }>();

/**
 * One read of the host's saved record. A state that arrives during
 * the read is newer than the answer, which replaces the whole campaign, so it
 * is put back on top. A state from before the read is not: a guest from whom a
 * private act was withheld is sent no later one, and the record is newer.
 */
async function readOnce(campaignId: string): Promise<void> {
  const before = useCampaignMirrorStore.getState().campaign;
  await useCampaignPersistenceStore
    .getState()
    .loadCampaign(campaignId, AbortSignal.timeout(READ_TIMEOUT_MS));
  const { campaign: after } = useCampaignMirrorStore.getState();
  if (after !== before)
    projectStateOntoCampaignStore(getCampaignStore(), campaignId, after);
}

/**
 * Read the host's saved record again for a guest, one read at a time: of two
 * at once the older answer could come last and put the older campaign back.
 * Asked for during a read, one more follows it, and the promise waits for that.
 * None follows once the player has opened another campaign.
 */
export function readGuestCampaignAgain(campaignId: string): Promise<void> {
  const current = reading.get(campaignId);
  if (current) {
    current.again = true;
    return current.done;
  }
  const entry = { again: false, done: Promise.resolve() };
  reading.set(campaignId, entry);
  const read = async (): Promise<void> => {
    try {
      do {
        entry.again = false;
        await readOnce(campaignId);
      } while (
        entry.again &&
        getCampaignStore().getState().campaign?.id === campaignId
      );
    } finally {
      reading.delete(campaignId);
    }
  };
  entry.done = read();
  return entry.done;
}

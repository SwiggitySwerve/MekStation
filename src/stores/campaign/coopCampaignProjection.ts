/**
 * How a co-op campaign page takes what the host's stream says, and how a
 * guest's page reads the host's saved record without losing any of it.
 */

import type { ICampaignAuthoritativeState } from '@/types/campaign/CampaignSync';

import { projectAuthoritativeStateOntoCampaign } from '@/lib/campaign/coop/campaignMirrorProjection';
import {
  hasCoopAccessEnded,
  hasCoopSessionEnded,
  subscribeCoopSessionEnded,
} from '@/lib/campaign/coop/coopSessionEnded';
import { useCampaignMirrorStore } from '@/lib/p2p/campaignMirrorStore';
import { getCoopMatchId } from '@/types/campaign/CoopSession';
import { oneAtATime } from '@/utils/oneAtATime';

import { installProjectedServerCampaign } from './campaignStoreAccessor';
import { isOpeningAnother } from './campaignVisit';
import { useCampaignPersistenceStore } from './useCampaignPersistenceStore';
import { useCampaignStore as getCampaignStore } from './useCampaignStore';

/**
 * Project authoritative state onto the campaign store through the pure function
 * every viewer uses. `serverState` marks it as the server's, so it is not dirty:
 * the server sent it, and a dirty flag would make the host save before its next
 * day advance.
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
 * Nothing is read while the page opens another campaign.
 */
async function readOnce(
  campaignId: string,
  signal: AbortSignal,
): Promise<boolean> {
  if (isOpeningAnother(campaignId)) return false;
  const store = getCampaignStore();
  const initial = store.getState().campaign;
  const matchId = getCoopMatchId(initial?.coopSession);
  const stillHere = () => {
    const campaign = store.getState().campaign;
    return (
      (!initial && !campaign) ||
      (campaign?.id === campaignId &&
        (!matchId ||
          (campaign.coopSession?.mode === 'guest' &&
            getCoopMatchId(campaign.coopSession) === matchId &&
            !hasCoopSessionEnded(matchId) &&
            !hasCoopAccessEnded(matchId))))
    );
  };
  if (!stillHere() || signal.aborted) return false;
  // Cancel before the persistence store can install an answer for a seat we left.
  const request = new AbortController();
  const cancel = () => request.abort(signal.reason);
  const onChange = () => {
    if (!stillHere()) cancel();
  };
  signal.addEventListener('abort', cancel);
  const offCampaign = store.subscribe(onChange);
  const offAccess = subscribeCoopSessionEnded(onChange);
  try {
    const before = useCampaignMirrorStore.getState().campaign;
    const loaded = await useCampaignPersistenceStore
      .getState()
      .loadCampaign(campaignId, request.signal);
    if (
      !loaded ||
      request.signal.aborted ||
      store.getState().campaign?.id !== campaignId
    )
      return false;
    const { campaign: after } = useCampaignMirrorStore.getState();
    if (after !== before && after?.campaignId === campaignId)
      projectStateOntoCampaignStore(store, campaignId, after);
    return true;
  } finally {
    signal.removeEventListener('abort', cancel);
    offCampaign();
    offAccess();
  }
}

/** One reader for each campaign, so that all of the page shares it. */
const readers = new Map<string, () => Promise<boolean>>();

/**
 * Read the host's saved record again for a guest, one read at a time: an older
 * answer that came last would put the older campaign back. No other read
 * follows it once the player has opened another campaign.
 */
export function readGuestCampaignAgain(campaignId: string): Promise<boolean> {
  let reader = readers.get(campaignId);
  if (!reader) {
    let installed = false;
    const current = () =>
      getCampaignStore().getState().campaign?.id === campaignId;
    const run = oneAtATime(async (signal) => {
      installed = await readOnce(campaignId, signal);
    }, current);
    reader = async () => {
      await run();
      return installed && current();
    };
    readers.set(campaignId, reader);
  }
  return reader();
}

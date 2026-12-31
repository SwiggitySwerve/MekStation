import { installCampaignPersistenceWiring } from './campaignPersistenceWiring';
import { whileLastAsked } from './campaignVisit';
import {
  hasUnsettledCampaignPersistence,
  useCampaignPersistenceStore,
} from './useCampaignPersistenceStore';
import { useCampaignRosterStore } from './useCampaignRosterStore';
import { useCampaignStore as getCampaignStore } from './useCampaignStore';

const openId = () => getCampaignStore().getState().campaign?.id;

/** The campaign and its roster are both the open ones. */
const isOpen = (campaignId: string): boolean =>
  openId() === campaignId &&
  useCampaignRosterStore.getState().campaignId === campaignId;

interface IOpening {
  readonly campaignId: string;
  readonly done: Promise<boolean>;
}

let opening: IOpening | null = null;

async function open(
  campaignId: string,
  isLastBattle: () => boolean,
): Promise<boolean> {
  if (hasUnsettledCampaignPersistence()) {
    // Saved without its roster, the campaign would lose it.
    if (openId() === campaignId) return false;
    // The other campaign's save must not end on this one. When it fails, the
    // load puts the unsaved copy aside, as on the campaign's own pages. A
    // conflict puts nothing aside: that campaign stays open for the player to
    // decide on its page.
    const isLastAsked = whileLastAsked();
    const saved = await useCampaignPersistenceStore.getState().saveCampaign();
    if (saved.status === 'conflict') return false;
    if (isOpen(campaignId)) return true;
    // The player went on to another campaign or battle during that save.
    if (!isLastBattle() || !isLastAsked()) return false;
  }
  installCampaignPersistenceWiring();
  return (
    (await useCampaignPersistenceStore.getState().loadCampaign(campaignId)) &&
    isOpen(campaignId)
  );
}

/**
 * Opens the campaign a battle belongs to, whichever is open now: a battle's
 * own address can be the first page of the browser, or follow another
 * campaign. False when it could not be opened with its roster, or when the
 * player asked for something else before its read began. Everybody who asks for
 * the same campaign meanwhile gets the same answer.
 */
export function openCampaignForBattle(campaignId: string): Promise<boolean> {
  if (isOpen(campaignId)) {
    opening = null;
    return Promise.resolve(true);
  }
  if (opening?.campaignId === campaignId) return opening.done;
  const mine: IOpening = {
    campaignId,
    done: open(campaignId, () => opening === mine).finally(() => {
      if (opening === mine) opening = null;
    }),
  };
  opening = mine;
  return mine.done;
}

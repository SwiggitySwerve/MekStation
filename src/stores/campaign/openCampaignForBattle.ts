import { installCampaignPersistenceWiring } from './campaignPersistenceWiring';
import {
  CAMPAIGN_LEFT,
  isOpeningAnother,
  whileAsked,
  whileOpen,
  whileWanted,
} from './campaignVisit';
import {
  hasUnsettledCampaignPersistence,
  stopOpeningAnother,
  useCampaignPersistenceStore,
} from './useCampaignPersistenceStore';
import { useCampaignRosterStore } from './useCampaignRosterStore';
import { useCampaignStore as getCampaignStore } from './useCampaignStore';

const openId = () => getCampaignStore().getState().campaign?.id;

/** The campaign and its roster are both the open ones. */
const isOpen = (campaignId: string): boolean =>
  openId() === campaignId &&
  useCampaignRosterStore.getState().campaignId === campaignId;

/** Keep the visit that supplies the battle roster. When the campaign still
 * needs opening, an earlier read may land first. The first roster check
 * then binds the launch to the visit that actually opened. */
export function guardBattleCampaign(campaignId: string): () => void {
  let here = isOpen(campaignId) ? whileOpen() : undefined;
  return () => {
    here ??= whileOpen();
    if (!here() || !isOpen(campaignId) || isOpeningAnother(campaignId))
      throw new Error(CAMPAIGN_LEFT);
  };
}

interface IOpening {
  readonly campaignId: string;
  /** Until the player asks for another campaign. */
  readonly isWanted: () => boolean;
  readonly done: Promise<boolean>;
}

let opening: IOpening | null = null;

async function open(
  campaignId: string,
  isWanted: () => boolean,
): Promise<boolean> {
  // The campaign can be open again after the player left for another one. That
  // is a new visit, which this battle was not asked for in.
  const isAsked = whileAsked(campaignId);
  if (hasUnsettledCampaignPersistence()) {
    // Saved without its roster, the campaign would lose it.
    if (openId() === campaignId) return false;
    // The other campaign's save must not end on this one. When it fails, the
    // load puts the unsaved copy aside, as on the campaign's own pages. A
    // conflict puts nothing aside: that campaign stays open for the player to
    // decide on its page.
    const saved = await useCampaignPersistenceStore.getState().saveCampaign();
    if (saved.status === 'conflict') return false;
    if (isOpen(campaignId)) return isAsked();
    // The player went on to another campaign or battle during that save.
    if (!isWanted()) return false;
  }
  installCampaignPersistenceWiring();
  return (
    (await useCampaignPersistenceStore.getState().loadCampaign(campaignId)) &&
    isOpen(campaignId) &&
    isAsked()
  );
}

/**
 * Opens the campaign a battle belongs to, whichever is open now: a battle's
 * own address can be the first page of the browser, or follow another
 * campaign. False when it could not be opened with its roster, or when the
 * player asked for another campaign meanwhile, even if they came back.
 * Everybody who asks for the same campaign meanwhile gets the same answer.
 */
export function openCampaignForBattle(campaignId: string): Promise<boolean> {
  if (isOpen(campaignId)) {
    stopOpeningAnother(campaignId);
    return Promise.resolve(true);
  }
  if (opening?.campaignId === campaignId && opening.isWanted())
    return opening.done;
  const isWanted = whileWanted(campaignId);
  const mine: IOpening = {
    campaignId,
    isWanted,
    done: open(campaignId, isWanted).finally(() => {
      if (opening === mine) opening = null;
    }),
  };
  opening = mine;
  return mine.done;
}

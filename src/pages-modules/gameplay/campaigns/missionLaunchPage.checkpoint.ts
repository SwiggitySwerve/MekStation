/** Saves the encounter a launch opened onto the campaign's mission. */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IMission } from '@/types/campaign/Mission';

import { dayAdvanceRefusal } from '@/lib/campaign/dayAdvanceRefusal';
import { CAMPAIGN_LEFT } from '@/stores/campaign/campaignVisit';
import {
  type CampaignPersistenceSaveResult,
  useCampaignPersistenceStore,
} from '@/stores/campaign/useCampaignPersistenceStore';
import { writeIfRoom } from '@/stores/utils/clientSafeStorage';

import type { CampaignPageStore } from './missionLaunchPage.launch';

import { requireVisit } from './missionLaunchPage.guards';

/** What a launch changes on its campaign. */
export interface ILaunchedMissionChange {
  readonly store: CampaignPageStore;
  /** The visit the player launched in: `whileStaying`, taken at the click. */
  readonly isHere: () => boolean;
  /**
   * The mission to save, made from the campaign as it is now: it may have
   * changed since the click. Throws when the launch no longer fits it.
   */
  readonly change: (open: ICampaign) => IMission;
  /** The part of the change that the roster keeps. */
  readonly changeRoster?: () => void;
  /** Takes back what was created for a launch that saves nothing. */
  readonly withdraw?: () => Promise<void>;
}

/**
 * Puts one changed mission on the open campaign and saves it, here and on the
 * server. Everything else on the campaign stays as it is now. Throws, before
 * any change, when the visit is over, a day is being advanced or `change`
 * refuses. Every write tells listeners, and the visit can end in a wait, so it
 * is asked again before each next write; nothing goes on once it is over.
 */
export async function syncLaunchedMission({
  store,
  isHere,
  change,
  changeRoster,
  withdraw,
}: ILaunchedMissionChange): Promise<void> {
  const openCampaign = () => {
    requireVisit(isHere);
    const { campaign } = store.getState();
    if (!campaign) throw new Error(CAMPAIGN_LEFT);
    return campaign;
  };
  let campaign: ICampaign;
  let mission: IMission;
  try {
    campaign = openCampaign();
    // The running day would put its own missions over this one.
    const refusal = dayAdvanceRefusal(store.getState().dayAdvanceInFlight);
    if (refusal) throw new Error(refusal);
    if (campaign.coopSession && campaign.coopSession.mode !== 'host')
      throw new Error('Only the host can checkpoint a mission.');
    mission = change(campaign);
  } catch (error) {
    await withdraw?.();
    throw error;
  }
  const { id } = mission;
  const missions = new Map(campaign.missions).set(id, mission);
  if (campaign.coopSession) {
    // updateCampaign auto-saves co-op. Install both child-store projections
    // through the store's public switch operation, then save exactly once.
    store.getState().switchCampaign({ ...campaign, missions });
  } else {
    // The save on the server below decides; a browser copy may not fit.
    writeIfRoom(() => {
      store.getState().updateCampaign({ missions });
    });
    const saved = openCampaign().missions.get(id) ?? mission;
    writeIfRoom(() =>
      store.getState().getMissionsStore()?.getState().addMission(saved),
    );
  }
  requireVisit(isHere);
  if (changeRoster) writeIfRoom(changeRoster);
  requireVisit(isHere);
  const localCommit = await store.getState().saveCampaign();
  if (!localCommit.committed) {
    throw new Error(localCommit.reason ?? 'Campaign checkpoint failed');
  }

  if (campaign.coopSession) return;

  requireVisit(isHere);
  const durableCommit = await useCampaignPersistenceStore
    .getState()
    .saveCampaign();
  if (durableCommit.status !== 'saved') {
    throw new Error(campaignPersistenceFailureMessage(durableCommit));
  }
  requireVisit(isHere);
}

function campaignPersistenceFailureMessage(
  result: Exclude<CampaignPersistenceSaveResult, { readonly status: 'saved' }>,
): string {
  if (result.status === 'error') return result.errorMessage;
  if (result.status === 'conflict') {
    return 'Campaign changed on another client. Resolve the save conflict before launching.';
  }
  return 'Campaign checkpoint was skipped. Retry mission launch.';
}

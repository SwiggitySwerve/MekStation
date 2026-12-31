/** Saves the encounter a launch opened onto the campaign's mission. */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IMission } from '@/types/campaign/Mission';

import { linkBattleEncounter } from '@/lib/campaign/contracts/contractBattles';
import {
  type CampaignPersistenceSaveResult,
  useCampaignPersistenceStore,
} from '@/stores/campaign/useCampaignPersistenceStore';
import { writeIfRoom } from '@/stores/utils/clientSafeStorage';

import type { CampaignPageStore } from './missionLaunchPage.launch';

import { requireVisit } from './missionLaunchPage.guards';
import { withMissionScenario } from './missionLaunchPage.helpers';

/**
 * Links the encounter to the mission of `campaign`, the copy the launch began
 * with. Throws before any change when that visit, `isHere`, is over: the open
 * campaign is then another one, or a later copy of this one.
 */
export function syncLaunchedMission(
  campaign: ICampaign,
  missionKey: string,
  encounterId: string,
  store: CampaignPageStore,
  isHere: () => boolean,
  battleId?: string,
): Promise<void> {
  const mission = campaign.missions.get(missionKey);
  if (!mission) {
    if (campaign.coopSession)
      throw new Error(
        'The mission is no longer available. Resync the campaign before retrying the checkpoint.',
      );
    return Promise.resolve();
  }

  const launched = withMissionScenario(mission, encounterId);
  const nextMission = battleId
    ? linkBattleEncounter(launched, battleId, encounterId)
    : launched;
  if (campaign.coopSession) {
    if (campaign.coopSession.mode !== 'host') {
      throw new Error('Only the host can checkpoint a mission.');
    }
    requireVisit(isHere);
    // updateCampaign auto-saves co-op. Install both child-store projections
    // through the store's public switch operation, then save exactly once.
    const missions = new Map(campaign.missions).set(missionKey, nextMission);
    store.getState().switchCampaign({ ...campaign, missions });
    return persistLaunchedMission(store, true, isHere);
  }
  return saveSoloMission(campaign, nextMission, store, isHere);
}

/**
 * Saves a changed mission of a solo campaign, here and on the server. Throws
 * once the visit `isHere` is over: before the change, before the save on the
 * server, which takes the open campaign, or after it, so nothing goes on.
 */
export function saveSoloMission(
  campaign: ICampaign,
  mission: IMission,
  store: CampaignPageStore,
  isHere: () => boolean,
): Promise<void> {
  requireVisit(isHere);
  const missions = new Map(campaign.missions).set(mission.id, mission);
  // The save on the server below decides; a browser copy may not fit.
  writeIfRoom(() => {
    store.getState().updateCampaign({ missions });
  });
  writeIfRoom(() =>
    store.getState().getMissionsStore()?.getState().addMission(mission),
  );
  return persistLaunchedMission(store, false, isHere);
}

async function persistLaunchedMission(
  store: CampaignPageStore,
  coop: boolean,
  isHere: () => boolean,
): Promise<void> {
  const localCommit = await store.getState().saveCampaign();
  if (!localCommit.committed) {
    throw new Error(localCommit.reason ?? 'Campaign checkpoint failed');
  }

  if (coop) return;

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

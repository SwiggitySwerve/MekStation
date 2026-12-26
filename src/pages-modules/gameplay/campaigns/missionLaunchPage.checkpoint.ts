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

import { withMissionScenario } from './missionLaunchPage.helpers';

export function syncLaunchedMission(
  campaign: ICampaign,
  missionKey: string,
  encounterId: string,
  store: CampaignPageStore,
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
  const missions = new Map(campaign.missions);
  missions.set(missionKey, nextMission);
  if (campaign.coopSession) {
    if (campaign.coopSession.mode !== 'host') {
      throw new Error('Only the host can checkpoint a mission.');
    }
    // updateCampaign auto-saves co-op. Install both child-store projections
    // through the store's public switch operation, then save exactly once.
    store.getState().switchCampaign({ ...campaign, missions });
    return persistLaunchedMission(store, true);
  }
  return saveSoloMission(campaign, nextMission, store);
}

/** Saves a changed mission of a solo campaign, here and on the server. */
export function saveSoloMission(
  campaign: ICampaign,
  mission: IMission,
  store: CampaignPageStore,
): Promise<void> {
  const missions = new Map(campaign.missions).set(mission.id, mission);
  // The save on the server below decides; a browser copy may not fit.
  writeIfRoom(() => {
    store.getState().updateCampaign({ missions });
  });
  writeIfRoom(() =>
    store.getState().getMissionsStore()?.getState().addMission(mission),
  );
  return persistLaunchedMission(store, false);
}

async function persistLaunchedMission(
  store: CampaignPageStore,
  coop: boolean,
): Promise<void> {
  const localCommit = await store.getState().saveCampaign();
  if (!localCommit.committed) {
    throw new Error(localCommit.reason ?? 'Campaign checkpoint failed');
  }

  if (coop) return;

  const durableCommit = await useCampaignPersistenceStore
    .getState()
    .saveCampaign();
  if (durableCommit.status !== 'saved') {
    throw new Error(campaignPersistenceFailureMessage(durableCommit));
  }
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

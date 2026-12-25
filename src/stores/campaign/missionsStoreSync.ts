import type { IMission } from '@/types/campaign/Mission';

import type { CampaignStore } from './useCampaignStore.types';

/** Puts a campaign's missions into the missions store, when there is one. */
export function addMissionsToStore(
  missionsStore: CampaignStore['missionsStore'] | undefined,
  missions: ReadonlyMap<string, IMission>,
): void {
  const state = missionsStore?.getState();
  if (state) missions.forEach((mission) => state.addMission(mission));
}

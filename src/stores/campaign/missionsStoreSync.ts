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

/**
 * After a refused save: the missions it wrote to the store go back to what the
 * campaign has now. A mission the campaign kept, or that changed since, stays.
 */
export function takeBackMissions(
  missionsStore: CampaignStore['missionsStore'] | undefined,
  refused: ReadonlyMap<string, IMission>,
  current: ReadonlyMap<string, IMission>,
): void {
  const stored = missionsStore?.getState().missions;
  if (!missionsStore || !stored) return;
  const missions = new Map(stored);
  refused.forEach((mission, id) => {
    const now = current.get(id);
    if (stored.get(id) !== mission || now === mission) return;
    if (now) missions.set(id, now);
    else missions.delete(id);
  });
  missionsStore.setState({ missions });
}

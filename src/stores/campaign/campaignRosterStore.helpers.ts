import type { SerializedCampaignRosterState } from '@/types/campaign/SerializedCampaign';

import { serializeRosterEntry } from '@/lib/campaign/persistence/rosterEntry';

import type { CampaignRosterState } from './campaignRosterStore.types';

/** The roster's fields with nothing in them, in fresh arrays. */
export const emptyRoster = () => ({
  units: [],
  pilots: [],
  missions: [],
  activeMissionId: null,
  missionCount: 0,
});

/** A save and a fast-forward pack must carry the same campaign's roster.
 */
export function snapshotCampaignRoster(
  campaignId: string,
  roster: CampaignRosterState,
): SerializedCampaignRosterState | undefined {
  if (roster.campaignId !== campaignId) return undefined;
  return {
    campaignId,
    units: roster.units.map((unit) => ({ ...unit })),
    pilots: roster.pilots.map(serializeRosterEntry),
    missions: roster.missions.map((mission) => ({
      ...mission,
      deployedUnitIds: [...mission.deployedUnitIds],
    })),
    activeMissionId: roster.activeMissionId,
    missionCount: roster.missionCount,
  };
}

/** A collision-resistant id, unique only within one client. */
export function generateId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

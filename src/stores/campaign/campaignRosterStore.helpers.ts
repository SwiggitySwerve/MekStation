/**
 * Campaign Roster Store — Pure Helper Functions
 *
 * Extracted from `useCampaignRosterStore.ts` as part of a behavior-preserving
 * decomposition: the store module was over the 600-LOC critical threshold.
 * Everything in this file is a pure function — no Zustand `set`/`get`, no
 * store coupling — so the store definition itself stays thin and these
 * derivations stay independently unit-testable.
 *
 * @see ./useCampaignRosterStore.ts
 */

import type { SerializedCampaignRosterState } from '@/types/campaign/SerializedCampaign';

import { serializeRosterEntry } from '@/lib/campaign/persistence/rosterEntry';

import type { CampaignRosterState } from './campaignRosterStore.types';

/** A save and a fast-forward pack must carry the same campaign's roster.
 * @spec openspec/specs/campaign-persistence/spec.md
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

/**
 * Generate a short, collision-resistant id.
 *
 * Combines the current epoch millis with a random base-36 suffix. Used to
 * mint mission ids — uniqueness only needs to hold within a single client
 * session, so a UUID dependency would be overkill.
 */
export function generateId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

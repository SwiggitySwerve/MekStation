/** The crews of several people in the battle under review. */
import { useEffect, useSyncExternalStore } from 'react';

import type { ICombatOutcome } from '@/types/combat/CombatOutcome';

import {
  seatsKnown,
  subscribeSeats,
} from '@/lib/campaign/personnel/knownSeats';
import {
  reviewedCrews,
  type IReviewedCrew,
} from '@/lib/campaign/processors/crewResults';
import { withDriversRolled } from '@/lib/campaign/processors/vehicleCrewFate';
import { isOutcomeApplied } from '@/stores/campaign/campaignBattleOutcomeState';
import { readSeats } from '@/stores/campaign/campaignUnitMaxStates';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';

export function useReviewedCrews(
  outcome: ICombatOutcome | null,
): Readonly<Record<string, IReviewedCrew>> | undefined {
  // The seats of an older save arrive once its designs are read.
  useSyncExternalStore(subscribeSeats, seatsKnown, seatsKnown);
  const state = useCampaignStore().getState();
  const { campaign } = state;
  const { pilots: roster, units } = useCampaignRosterStore.getState();
  const crews =
    outcome && campaign
      ? reviewedCrews({
          campaign,
          outcome: withDriversRolled(campaign, outcome),
          roster,
          units,
          applied: isOutcomeApplied(state, campaign, outcome.matchId),
        })
      : undefined;
  const crewed = Object.values(crews ?? {})
    .map(({ rosterUnitId }) => rosterUnitId)
    .join('\n');
  useEffect(() => {
    if (crewed) void readSeats(crewed.split('\n'));
  }, [crewed]);
  return crews;
}

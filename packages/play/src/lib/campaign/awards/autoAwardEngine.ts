import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { usePilotStore } from '@/stores/usePilotStore';
import {
  AutoAwardTrigger,
  IAwardGrantEvent,
} from '@/types/campaign/awards/autoAwardTypes';
import { ICampaign } from '@/types/campaign/Campaign';

import { evaluateAutoAwards } from './planAutoAwards';

export { getEligiblePersonnel } from './planAutoAwards';

/**
 * Process auto-awards for all eligible personnel.
 *
 * Reads entries from useCampaignRosterStore and vault from usePilotStore
 * (PR3 task 5.5) and evaluates them with the store-free
 * `evaluateAutoAwards` (planAutoAwards.ts), which owns the rules.
 *
 * NPC behavior: SKIP — each category checker short-circuits when pilot===null.
 *
 * `participantPilotIds` limits the run to those roster pilots: a battle's
 * awards go to the pilots who fought it (MekHQ's PostScenarioController
 * takes the scenario's personnel); a pilot who sat it out is picked up by
 * the next monthly run. Absent = the whole roster.
 */
export function processAutoAwards(
  campaign: ICampaign,
  trigger: AutoAwardTrigger,
  context?: {
    missionId?: string;
    scenarioId?: string;
    participantPilotIds?: readonly string[];
  },
): IAwardGrantEvent[] {
  // Per PR4 of `wire-iperson-hard-cutover`: roster store is the canonical
  // entry source — no personnel-Map fallback.
  return evaluateAutoAwards({
    campaign,
    trigger,
    roster: useCampaignRosterStore.getState().pilots,
    pilots: usePilotStore.getState().pilots,
    participantPilotIds: context?.participantPilotIds,
  });
}

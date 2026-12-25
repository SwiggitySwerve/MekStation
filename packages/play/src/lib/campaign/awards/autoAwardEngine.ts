import type {
  AutoAwardTrigger,
  IAwardGrantEvent,
} from '@/types/campaign/awards/autoAwardTypes';
import type { ICampaign } from '@/types/campaign/Campaign';

import type { ICampaignDayStores } from '../campaignDayStores';

import { evaluateAutoAwards } from './planAutoAwards';

/**
 * Process auto-awards for all eligible personnel.
 *
 * Reads the roster and the vault from `stores` and evaluates them with
 * the store-free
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
  stores: ICampaignDayStores,
  context?: {
    missionId?: string;
    scenarioId?: string;
    participantPilotIds?: readonly string[];
  },
): IAwardGrantEvent[] {
  // Roster store is the canonical
  // entry source — no personnel-Map fallback.
  return evaluateAutoAwards({
    campaign,
    trigger,
    roster: stores.roster.getState().pilots,
    pilots: stores.vault.getState().pilots,
    participantPilotIds: context?.participantPilotIds,
  });
}

import type { ICampaign } from '@/types/campaign/Campaign';

import {
  type IDayProcessor,
  type IDayProcessorResult,
  DayPhase,
  type IDayEvent,
  getDayPipeline,
  isFirstOfMonth,
} from '../dayPipeline';
import { processRegardDecay } from '../factionStanding/standingService';

/**
 * Regard moves toward zero on 1 January (MekHQ CampaignNewDayManager.java:387-400
 * at e7adc2c). On the first of a month a faction notes, once each, that it
 * approves (regard 10 or more) or disapproves (below 0). The notes are our own
 * rule and change nothing else.
 */
export const factionStandingProcessor: IDayProcessor = {
  id: 'faction-standing',
  phase: DayPhase.EVENTS,
  displayName: 'Faction Standing',

  process(campaign: ICampaign, date: Date): IDayProcessorResult {
    if (!campaign.options.trackFactionStanding) {
      return { events: [], campaign };
    }

    const events: IDayEvent[] = [];
    const standings = { ...(campaign.factionStandings ?? {}) };
    const newYear = date.getUTCMonth() === 0 && date.getUTCDate() === 1;

    for (const [factionId, saved] of Object.entries(standings)) {
      let standing = newYear
        ? processRegardDecay(
            saved,
            date,
            campaign.options.regardChangeMultiplier ?? 1,
          )
        : saved;
      if (isFirstOfMonth(date)) {
        if (standing.regard >= 10 && standing.accoladeLevel === 0) {
          standing = { ...standing, accoladeLevel: 1 };
          events.push({
            type: 'faction_accolade',
            description: `${factionId} takes notice of your company`,
            severity: 'info',
            data: { factionId, accoladeLevel: 1 },
          });
        }
        if (standing.regard < 0 && standing.censureLevel === 0) {
          standing = { ...standing, censureLevel: 1 };
          events.push({
            type: 'faction_censure',
            description: `${factionId} is displeased with your company`,
            severity: 'warning',
            data: { factionId, censureLevel: 1 },
          });
        }
      }
      standings[factionId] = standing;
    }

    return {
      events,
      campaign: { ...campaign, factionStandings: standings },
    };
  },
};

export function registerFactionStandingProcessor(): void {
  getDayPipeline().register(factionStandingProcessor);
}

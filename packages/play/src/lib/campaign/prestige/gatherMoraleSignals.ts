/**
 * Gathers the day's morale signals: victories and defeats from the applied
 * outcomes still within retention (`report.winner`), pay from `daily_costs`
 * events and desertions from `turnover_departure` events.
 *
 * @module lib/campaign/prestige/gatherMoraleSignals
 */

import type { ICampaign } from '@/types/campaign/Campaign';
import type { IMoraleSignals } from '@/types/campaign/Prestige';
import type { IAppliedCombatOutcome } from '@/types/combat/CombatOutcome';

import { isWithinOutcomeRetention } from '../appliedOutcomes';
import { type IDayEvent } from '../dayPipeline';

/**
 * The applied outcomes still within retention on `asOf`. The window is in
 * IN-GAME days from `appliedOn`; `capturedAt` is a wall-clock instant and is
 * never compared with the campaign date (see `appliedOutcomes.ts`).
 */
export function filterRecentMoraleOutcomes(
  campaign: ICampaign,
  asOf: Date = campaign.currentDate,
): readonly IAppliedCombatOutcome[] {
  return (campaign.recentlyAppliedOutcomes ?? []).filter((outcome) =>
    isWithinOutcomeRetention(outcome, asOf),
  );
}

export function gatherMoraleSignals(
  campaign: ICampaign,
  dayEvents: readonly IDayEvent[],
): IMoraleSignals {
  const outcomes = filterRecentMoraleOutcomes(campaign);

  // Victories / defeats — one per applied outcome by its winner.
  let recentVictories = 0;
  let recentDefeats = 0;
  for (const outcome of outcomes) {
    if (outcome.report.winner === 'player') {
      recentVictories += 1;
    } else if (outcome.report.winner !== 'draw') {
      recentDefeats += 1;
    }
  }

  // Pay — a `daily_costs` event with `warning`/`critical` severity means
  // the campaign ran a negative balance, i.e. pay was not comfortably met;
  // `info` means the costs were paid. A day with no daily-costs event carries
  // no pay information, so pay is null, not "met". Paid and null both score 0
  // in the state machine; only a missed payment (false) lowers morale.
  let payMet: boolean | null = null;
  for (const event of dayEvents) {
    if (event.type !== 'daily_costs') continue;
    payMet = payMet !== false && event.severity === 'info';
  }

  // Desertions — `turnover_departure` events whose `departureType` is a
  // desertion (as opposed to retirement / contract end).
  let desertions = 0;
  for (const event of dayEvents) {
    if (event.type !== 'turnover_departure') continue;
    if (event.data?.departureType === 'deserted') desertions += 1;
  }

  return { recentVictories, recentDefeats, payMet, desertions };
}

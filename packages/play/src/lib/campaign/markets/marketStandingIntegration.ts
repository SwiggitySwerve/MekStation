/**
 * What an employer's standing does to the contracts it offers. With standing
 * tracking off, or a faction not met, both values are neutral.
 *
 * MekHQ's unit market and recruit effects use the company's own faction. A
 * campaign here has none (its faction id is the campaign type), so they are
 * not applied.
 *
 * @module campaign/markets/marketStandingIntegration
 */

import type { ICampaign } from '@/types/campaign/Campaign';

import { getStandingLevel } from '@/types/campaign/factionStanding/IFactionStanding';

import {
  getContractPayMultiplier as payAtLevel,
  getNegotiationModifier,
} from '../factionStanding/standingEffects';

/** The level a faction counts the company at. */
function levelWith(campaign: ICampaign, factionId: string) {
  const regard = campaign.options.trackFactionStanding
    ? campaign.factionStandings?.[factionId]?.regard
    : undefined;
  return getStandingLevel(regard ?? 0);
}

/** Multiplier on the base pay of this employer's offers (1 when neutral). */
export function getContractPayMultiplier(
  campaign: ICampaign,
  factionId: string,
): number {
  return payAtLevel(levelWith(campaign, factionId));
}

/** Added to each clause roll on this employer's offers (0 when neutral). */
export function getContractNegotiationModifier(
  campaign: ICampaign,
  factionId: string,
): number {
  return getNegotiationModifier(levelWith(campaign, factionId));
}

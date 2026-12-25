/**
 * The Toughness score: -1, 0 or +1, rolled once for each person
 * (`backgrounds/Toughness.java` at MekHQ e7adc2c6f). It is worked out from the
 * campaign's seed and the person's id instead of being stored, so everyone in
 * an existing campaign has one as soon as it is switched on. This is not the
 * Toughness ability, which is a trait (`traits.toughness`).
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IGameUnit } from '@/types/gameplay';

import { roll2d6 } from '../utils/campaignDice';
import { createKeyedRandom } from '../utils/campaignRng';

/** Also what the stored campaign body has. */
export type WithToughness = Pick<ICampaign, 'id' | 'options'> & {
  readonly rngSeed?: number;
};

/** 0 for everybody while the campaign does not use Toughness. */
export function toughnessScore(
  campaign: WithToughness,
  pilotId: string,
): number {
  if (!campaign.options.useToughness) return 0;
  const roll = roll2d6(createKeyedRandom(campaign, `toughness:${pilotId}`));
  return roll === 2 ? -1 : roll === 12 ? 1 : 0;
}

/** The score as a battle unit carries it, for every consciousness roll. */
export function battleToughness(
  campaign: WithToughness,
  pilotId: string | undefined,
): Pick<IGameUnit, 'pilotToughness'> {
  const score = pilotId === undefined ? 0 : toughnessScore(campaign, pilotId);
  return score ? { pilotToughness: score } : {};
}
